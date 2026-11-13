import * as vscode from 'vscode';
import * as path from 'node:path';
import type { EditorTools } from './server';
import type { Overlay } from '../changeset/overlay';
import { renderPack, type Atlas, type ContextPack } from '../atlas/atlas';
import { takeReviewed } from '../inline/reviewed';
import { runInShadow } from '../changeset/shadow';

export interface ToolEvents {
  onPlan(steps: { file: string; why: string }[]): void;
  onEdit(file: string): void;
  onLedger(pack: ContextPack): void;
  /** @mentions from the user's current request, passed into retrieval. */
  mentions(): string[];
  budget(): number;
  onShadowRun?(command: string, exitCode: number | null, output: string): void;
}

/**
 * Editor capabilities exposed to the TrueForge agent. Reads/writes go through the overlay,
 * retrieval through the Repo Atlas. run_command / submit_changeset land in follow-up commits.
 */
export function createEditorTools(root: string, overlay: Overlay, atlas: Atlas, events: ToolEvents): EditorTools {
  const notYet = (what: string) => async () => `${what} is not available yet in this build.`;
  const ensureAtlas = () => { if (!atlas.ready) throw new Error('The Repo Atlas is still indexing; try search_code or read_file for now.'); };

  return {
    async contextPack({ query, budget_tokens }) {
      ensureAtlas();
      const pack = atlas.pack(query, Math.min(budget_tokens ?? events.budget(), 32000), events.mentions());
      events.onLedger(pack);
      return renderPack(pack);
    },

    async readFile({ path: p, start_line, end_line }) {
      const lines = (await overlay.read(p)).split('\n');
      const from = Math.max(1, start_line ?? 1);
      const to = Math.min(lines.length, end_line ?? Math.min(lines.length, from + 399));
      const body = lines.slice(from - 1, to).map((l, i) => `${String(from + i).padStart(5)}  ${l}`).join('\n');
      return to < lines.length ? `${body}\n… ${lines.length - to} more lines (use start_line=${to + 1})` : body;
    },

    async searchCode({ query, mode = 'lexical' }) {
      if (mode === 'symbol' && atlas.ready) {
        const hits = atlas.symbolSearch(query);
        return hits.length ? hits.join('\n') : `No definitions matching "${query}".`;
      }
      let re: RegExp | null = null;
      if (mode === 'regex') { try { re = new RegExp(query); } catch (e) { return `Invalid regex: ${(e as Error).message}`; } }
      const needle = query.toLowerCase();
      const files = await vscode.workspace.findFiles('**/*', '{**/node_modules/**,**/.git/**,**/dist/**,**/.venv/**,**/__pycache__/**}', 4000);
      const hits: string[] = [];
      for (const uri of files) {
        const rel = path.relative(root, uri.fsPath);
        let text: string;
        try { text = await overlay.read(rel); } catch { continue; }
        if (text.includes('\u0000')) continue;
        text.split('\n').forEach((line, i) => {
          if (hits.length < 60 && (re ? re.test(line) : line.toLowerCase().includes(needle))) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 200)}`);
        });
        if (hits.length >= 60) break;
      }
      return hits.length ? hits.join('\n') + (hits.length === 60 ? '\n… (truncated at 60 matches)' : '') : 'No matches.';
    },

    async declarePlan({ steps }) {
      events.onPlan(steps);
      return `Plan recorded (${steps.length} steps). Edit only these files unless you update the plan.`;
    },

    async proposeEdit({ path: p, old_text, new_text }) {
      const reviewed = takeReviewed(p, old_text); // inline mode: the user already decided in the editor
      if (reviewed) return reviewed;
      await overlay.replace(p, old_text, new_text);
      void atlas.update(p);
      events.onEdit(p);
      return `Staged edit to ${p} for review (not written to disk).`;
    },

    async createFile({ path: p, content }) {
      await overlay.write(p, content);
      void atlas.update(p);
      events.onEdit(p);
      return `Staged new file ${p} for review (not written to disk).`;
    },

    async findSymbol({ name }) { ensureAtlas(); return atlas.findSymbol(name); },
    async coChangedFiles({ path: p }) { ensureAtlas(); return atlas.coChanged(p); },

    async listDir({ path: p }) {
      const entries = await vscode.workspace.fs.readDirectory(vscode.Uri.file(overlay.resolve(p)));
      return entries.map(([name, type]) => (type === vscode.FileType.Directory ? `${name}/` : name)).sort().join('\n');
    },

    async runCommand({ command }) {
      // Runs on a throwaway copy with every staged edit applied; the user's files are never touched.
      const edits = overlay.changedFiles().map(f => ({ path: f.path, content: f.after }));
      const r = await runInShadow(root, edits, command, { timeoutMs: 180_000 });
      events.onShadowRun?.(command, r.exitCode, r.output);
      return [
        `$ ${command}   (shadow copy with ${edits.length} staged file(s); real files untouched)`,
        `exit code: ${r.timedOut ? 'timed out after 180s' : r.exitCode}  ·  ${(r.ms / 1000).toFixed(1)}s`,
        r.output,
      ].join('\n');
    },
    submitChangeset: notYet('submit_changeset'),
  };
}
