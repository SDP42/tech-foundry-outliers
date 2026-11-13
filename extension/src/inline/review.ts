import * as vscode from 'vscode';
import * as path from 'node:path';
import { applyHunks, diffLines, hunkPositions, type Hunk, type HunkState } from '../changeset/diff';
import { recordApplied, replaceDocuments } from '../changeset/history';

export const PROPOSED_SCHEME = 'cartograph-proposed';

export type ReviewOutcome = { applied: number; rejected: number; total: number } | 'discarded';

/**
 * One file under review. The proposal lives in a read-only virtual document shown in VS Code's
 * diff editor; the real file is untouched until the user applies. Hunks are accepted or rejected
 * one by one; rejected hunks disappear from the proposed side immediately.
 */
export class FileReview {
  private static seq = 0;
  readonly id = String(++FileReview.seq);
  readonly proposedUri: vscode.Uri;
  hunks: Hunk[] = [];
  readonly state = new Map<number, HunkState>();
  streaming = true;
  /** Result of running related tests on the proposal in a shadow copy (shown above the diff). */
  verdict?: { state: 'running' | 'pass' | 'fail' | 'none'; text: string };
  private readonly lines: string[];
  /** Set when this file is part of an agent changeset; Apply/Discard then act on the whole group. */
  group?: ChangesetReview;
  /** File does not exist yet (agent create_file). */
  isNew = false;
  private resolveDone!: (o: ReviewOutcome) => void;
  readonly done = new Promise<ReviewOutcome>(r => (this.resolveDone = r));

  constructor(readonly uri: vscode.Uri, readonly original: string, readonly region: { start: number; end: number }, private readonly hub: ReviewHub) {
    this.lines = original.split('\n');
    this.proposedUri = vscode.Uri.from({ scheme: PROPOSED_SCHEME, path: uri.path, query: `review=${this.id}` });
  }

  get file(): string { return path.basename(this.uri.fsPath); }

  /** Replace the selected region (whole lines start..end-1) with `newRegion`; called repeatedly while streaming. */
  setRegion(newRegion: string): void {
    const replaced = [...this.lines.slice(0, this.region.start), ...newRegion.split('\n'), ...this.lines.slice(this.region.end)];
    this.setProposal(replaced.join('\n'));
  }

  setProposal(after: string): void {
    this.hunks = diffLines(this.lines, after.split('\n'));
    for (const h of this.hunks) if (!this.state.has(h.id)) this.state.set(h.id, 'pending');
    this.hub.changed(this);
  }

  proposedText(): string {
    return applyHunks(this.lines, this.hunks, h => this.state.get(h.id) !== 'rejected').join('\n');
  }

  positions(): number[] {
    return hunkPositions(this.hunks, h => this.state.get(h.id) !== 'rejected');
  }

  decide(hunkId: number, s: HunkState): void {
    this.state.set(hunkId, this.state.get(hunkId) === s ? 'pending' : s);
    this.hub.changed(this);
  }

  /** Text with every non-rejected hunk applied. */
  acceptedText(): string { return applyHunks(this.lines, this.hunks, h => this.state.get(h.id) !== 'rejected').join('\n'); }
  keptHunks(): number { return this.hunks.filter(h => this.state.get(h.id) !== 'rejected').length; }

  /** Writes accepted (and still-pending) hunks to the real file as one undoable step. */
  async apply(): Promise<void> {
    if (this.group) return this.group.apply();
    const take = (h: Hunk) => this.state.get(h.id) !== 'rejected';
    const applied = this.hunks.filter(take).length;
    if (applied === 0) return this.discard();
    const doc = await vscode.workspace.openTextDocument(this.uri);
    if (doc.getText() !== this.original) {
      void vscode.window.showWarningMessage(`${this.file} changed while the proposal was open. Nothing was applied.`);
      return this.discard();
    }
    const after = applyHunks(this.lines, this.hunks, take).join('\n');
    const undo = await replaceDocuments([{ uri: this.uri, before: this.original, after }]);
    recordApplied(`inline edit in ${this.file}`, undo);
    await this.close();
    this.resolveDone({ applied, rejected: this.hunks.length - applied, total: this.hunks.length });
  }

  async discard(): Promise<void> {
    if (this.group) return this.group.discard();
    await this.close();
    this.resolveDone('discarded');
  }

  /** Close without resolving (used by the group). */
  async closeTab(): Promise<void> { return this.close(); }

  private async close(): Promise<void> {
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        const input = tab.input;
        if (input instanceof vscode.TabInputTextDiff && input.modified.toString() === this.proposedUri.toString()) {
          await vscode.window.tabGroups.close(tab);
        }
      }
    }
    this.hub.remove(this);
  }
}

/** Serves proposed documents and the per-hunk CodeLens buttons on them. */
export class ReviewHub implements vscode.TextDocumentContentProvider, vscode.CodeLensProvider {
  private readonly reviews = new Map<string, FileReview>();
  private readonly docEmitter = new vscode.EventEmitter<vscode.Uri>();
  private readonly lensEmitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.docEmitter.event;
  readonly onDidChangeCodeLenses = this.lensEmitter.event;
  private pending = new Set<FileReview>();
  private timer?: NodeJS.Timeout;

  register(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
      vscode.workspace.registerTextDocumentContentProvider(PROPOSED_SCHEME, this),
      vscode.languages.registerCodeLensProvider({ scheme: PROPOSED_SCHEME }, this),
      vscode.commands.registerCommand('cartograph.acceptHunk', (rid: string, hid: number) => this.get(rid)?.decide(hid, 'accepted')),
      vscode.commands.registerCommand('cartograph.rejectHunk', (rid: string, hid: number) => this.get(rid)?.decide(hid, 'rejected')),
      vscode.commands.registerCommand('cartograph.applyReview', (rid?: string) => (this.get(rid) ?? this.latest())?.apply()),
      vscode.commands.registerCommand('cartograph.discardReview', (rid?: string) => (this.get(rid) ?? this.latest())?.discard()),
    );
  }

  open(uri: vscode.Uri, original: string, region: { start: number; end: number }): FileReview {
    const r = new FileReview(uri, original, region, this);
    this.reviews.set(r.id, r);
    return r;
  }

  async show(r: FileReview, title: string): Promise<void> {
    const left = r.isNew ? r.proposedUri.with({ query: `review=${r.id}&side=base` }) : r.uri;
    await vscode.commands.executeCommand('vscode.diff', left, r.proposedUri, title, { preview: false, preserveFocus: false });
    void vscode.commands.executeCommand('setContext', 'cartograph.reviewing', true);
  }

  /** Opens every changed file of an agent changeset as one reviewable group. */
  openChangeset(root: string, files: { path: string; before: string | null; after: string }[]): ChangesetReview {
    const reviews = files.map(f => {
      const r = this.open(vscode.Uri.file(root + '/' + f.path), f.before ?? '', { start: 0, end: 0 });
      r.isNew = f.before === null;
      r.streaming = false;
      r.setProposal(f.after);
      return r;
    });
    const group = new ChangesetReview(reviews, this);
    for (const r of reviews) r.group = group;
    return group;
  }

  get(id?: string): FileReview | undefined { return id ? this.reviews.get(id) : undefined; }
  latest(): FileReview | undefined { return [...this.reviews.values()].pop(); }

  /** Coalesce rapid streaming updates to ~12 fps so the diff editor stays smooth. */
  changed(r: FileReview): void {
    this.pending.add(r);
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      for (const p of this.pending) this.docEmitter.fire(p.proposedUri);
      this.pending.clear();
      this.lensEmitter.fire();
    }, 80);
  }

  remove(r: FileReview): void {
    this.reviews.delete(r.id);
    if (!this.reviews.size) void vscode.commands.executeCommand('setContext', 'cartograph.reviewing', false);
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    const q = new URLSearchParams(uri.query);
    const r = this.reviews.get(q.get('review') ?? '');
    if (q.get('side') === 'base') return r?.original ?? '';
    return r?.proposedText() ?? '';
  }

  provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
    const r = this.get(new URLSearchParams(doc.uri.query).get('review') ?? '');
    if (!r) return [];
    const at = (line: number) => new vscode.Range(Math.max(0, line), 0, Math.max(0, line), 0);
    const firstLine = r.hunks.length ? Math.max(0, r.positions()[0] - 1) : r.region.start;
    if (r.streaming) {
      return [new vscode.CodeLens(at(r.region.start), { title: '$(sync~spin) Cartograph is writing… press Esc to stop', command: 'cartograph.cancel' })];
    }
    if (!r.hunks.length) {
      return [new vscode.CodeLens(at(r.region.start), { title: 'No changes proposed · Close', command: 'cartograph.discardReview', arguments: [r.id] })];
    }
    const keep = r.keptHunks();
    const v = r.verdict;
    const verdictLens = v && v.state !== 'none' ? [new vscode.CodeLens(at(firstLine), {
      title: v.state === 'running' ? `$(sync~spin) ${v.text}` : v.state === 'pass' ? `$(pass) ${v.text}` : `$(error) ${v.text}`,
      command: 'cartograph.showShadowOutput', tooltip: 'Tests run on a throwaway copy with this proposal applied. Click for output.',
    })] : [];
    const lenses = [...verdictLens,
      r.group
        ? new vscode.CodeLens(at(firstLine), { title: `$(check-all) Apply changeset: ${r.group.summary()}`, command: 'cartograph.applyReview', arguments: [r.id] })
        : new vscode.CodeLens(at(firstLine), { title: `$(check-all) Apply ${keep} of ${r.hunks.length} hunk${r.hunks.length > 1 ? 's' : ''}`, command: 'cartograph.applyReview', arguments: [r.id] }),
      new vscode.CodeLens(at(firstLine), { title: r.group ? '$(close) Discard changeset' : '$(close) Discard all', command: 'cartograph.discardReview', arguments: [r.id] }),
    ];
    r.positions().forEach((line, i) => {
      const h = r.hunks[i];
      const s = r.state.get(h.id);
      const label = `Hunk ${i + 1}/${r.hunks.length}`;
      lenses.push(
        new vscode.CodeLens(at(line), { title: s === 'accepted' ? `$(pass-filled) ${label} accepted` : `$(check) Accept ${label}`, command: 'cartograph.acceptHunk', arguments: [r.id, h.id] }),
        new vscode.CodeLens(at(line), { title: s === 'rejected' ? `$(circle-slash) ${label} rejected · restore` : '$(x) Reject', command: 'cartograph.rejectHunk', arguments: [r.id, h.id] }),
      );
    });
    return lenses;
  }
}

export interface ChangesetOutcome { applied: number; total: number; files: { path: string; applied: number; total: number }[] }

/** All files of one agent changeset: reviewed hunk by hunk, applied together as one undoable step. */
export class ChangesetReview {
  private resolveDone!: (o: ChangesetOutcome | 'discarded') => void;
  readonly done = new Promise<ChangesetOutcome | 'discarded'>(r => (this.resolveDone = r));
  private finished = false;

  constructor(readonly reviews: FileReview[], private readonly hub: ReviewHub) {}

  summary(): string {
    const kept = this.reviews.reduce((n, r) => n + r.keptHunks(), 0);
    const total = this.reviews.reduce((n, r) => n + r.hunks.length, 0);
    return `${kept} of ${total} hunks in ${this.reviews.length} file${this.reviews.length > 1 ? 's' : ''}`;
  }

  byPath(rel: string): FileReview | undefined { return this.reviews.find(r => r.uri.fsPath.endsWith('/' + rel)); }

  async showAll(): Promise<void> {
    for (const r of this.reviews) await this.hub.show(r, `Cartograph changeset · ${path.basename(r.uri.fsPath)} (proposed)`);
    if (this.reviews[0]) await this.hub.show(this.reviews[0], `Cartograph changeset · ${path.basename(this.reviews[0].uri.fsPath)} (proposed)`);
  }

  async apply(): Promise<void> {
    if (this.finished) return;
    this.finished = true;
    const files = this.reviews.map(r => ({ path: r.uri.fsPath, applied: r.keptHunks(), total: r.hunks.length }));
    const changes = this.reviews.filter(r => r.keptHunks() > 0);
    if (changes.length) {
      // Refuse if any target changed on disk since the agent read it.
      for (const r of changes) {
        if (r.isNew) continue;
        const doc = await vscode.workspace.openTextDocument(r.uri);
        if (doc.getText() !== r.original) {
          void vscode.window.showWarningMessage(`${path.basename(r.uri.fsPath)} changed while the changeset was open. Nothing was applied.`);
          return this.discard(true);
        }
      }
      const edit = new vscode.WorkspaceEdit();
      for (const r of changes) {
        if (r.isNew) edit.createFile(r.uri, { overwrite: false, contents: Buffer.from(r.acceptedText(), 'utf8') });
        else {
          const doc = await vscode.workspace.openTextDocument(r.uri);
          edit.replace(r.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), r.acceptedText());
        }
      }
      if (!(await vscode.workspace.applyEdit(edit))) { void vscode.window.showErrorMessage('VS Code rejected the changeset; nothing was changed.'); return this.discard(true); }
      for (const r of changes) if (!r.isNew) await (await vscode.workspace.openTextDocument(r.uri)).save();
      const snapshot = changes.map(r => ({ uri: r.uri, before: r.original, after: r.acceptedText(), isNew: r.isNew }));
      recordApplied(`agent changeset (${changes.length} files)`, async () => {
        const undo = new vscode.WorkspaceEdit();
        for (const c of snapshot) {
          if (c.isNew) { undo.deleteFile(c.uri, { ignoreIfNotExists: true }); continue; }
          const doc = await vscode.workspace.openTextDocument(c.uri);
          if (doc.getText() !== c.after) return false;
          undo.replace(c.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), c.before);
        }
        const ok = await vscode.workspace.applyEdit(undo);
        if (ok) for (const c of snapshot) if (!c.isNew) await (await vscode.workspace.openTextDocument(c.uri)).save();
        return ok;
      });
    }
    for (const r of this.reviews) await r.closeTab();
    this.resolveDone({ applied: files.reduce((n, f) => n + f.applied, 0), total: files.reduce((n, f) => n + f.total, 0), files });
  }

  async discard(force = false): Promise<void> {
    if (this.finished && !force) return;
    this.finished = true;
    for (const r of this.reviews) await r.closeTab();
    this.resolveDone('discarded');
  }
}
