import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { isSecretFile } from './secrets';

/**
 * In-memory overlay of proposed file contents. Agent writes land here, never on disk.
 * Agent reads go through `read()`, so a multi-step edit sees its own earlier edits.
 * Dropping the overlay (cancel / relay) leaves the workspace exactly as it was.
 */
export class Overlay {
  private readonly files = new Map<string, string>(); // abs path -> proposed content
  private readonly originals = new Map<string, string | null>(); // null = file did not exist

  constructor(private readonly root: string) {}

  resolve(p: string): string {
    const abs = path.resolve(this.root, p);
    if (abs !== this.root && !abs.startsWith(this.root + path.sep)) {
      throw new Error(`Path escapes the workspace: ${p}`);
    }
    if (path.relative(this.root, abs).split(path.sep).some(s => s.toLowerCase() === '.git')) {
      throw new Error(`Git's internal files are off limits: ${p}`);
    }
    return abs;
  }

  /** `resolve` plus symlinks: a link inside the workspace must not lead out of it. */
  async resolveReal(p: string): Promise<string> {
    const abs = this.resolve(p);
    const root = await fs.realpath(this.root);
    // A new file does not exist yet, so check its nearest existing ancestor.
    for (let probe = abs; ; probe = path.dirname(probe)) {
      const entry = await fs.lstat(probe).catch(() => null);
      if (!entry) { if (probe === this.root) break; continue; }
      const real = await fs.realpath(probe).catch(() => null); // null: dangling link
      if (real === null || (real !== root && !real.startsWith(root + path.sep))) throw new Error(`Path escapes the workspace: ${p}`);
      break;
    }
    if (await isSecretFile(this.root, path.relative(this.root, abs))) throw new Error(`${p} may hold API keys, so the agent cannot open it.`);
    return abs;
  }

  async read(p: string): Promise<string> {
    const abs = await this.resolveReal(p);
    const staged = this.files.get(abs);
    if (staged !== undefined) return staged;
    return fs.readFile(abs, 'utf8');
  }

  async write(p: string, content: string): Promise<void> {
    const abs = await this.resolveReal(p);
    if (!this.originals.has(abs)) {
      this.originals.set(abs, await fs.readFile(abs, 'utf8').catch(() => null));
    }
    this.files.set(abs, content);
  }

  /**
   * Anchored replace: `oldText` must occur exactly once in the current (overlay) content.
   * On a miss, the error lists the closest real lines so the model can self-correct
   * instead of editing something that does not exist.
   */
  async replace(p: string, oldText: string, newText: string): Promise<void> {
    const current = await this.read(p);
    const first = current.indexOf(oldText);
    if (first === -1) throw new Error(`Anchor text not found in ${p}. ${nearestHint(current, oldText)}`);
    if (current.indexOf(oldText, first + 1) !== -1) {
      throw new Error(`Anchor text is ambiguous in ${p}: include more surrounding lines.`);
    }
    await this.write(p, current.slice(0, first) + newText + current.slice(first + oldText.length));
  }

  changedFiles(): { path: string; before: string | null; after: string }[] {
    return [...this.files].map(([abs, after]) => ({
      path: path.relative(this.root, abs),
      before: this.originals.get(abs) ?? null,
      after,
    }));
  }

  get isEmpty(): boolean {
    return this.files.size === 0;
  }

  clear(): void {
    this.files.clear();
    this.originals.clear();
  }
}

function nearestHint(content: string, needle: string): string {
  const probe = needle.split('\n').find(l => l.trim().length > 0)?.trim() ?? '';
  if (!probe) return '';
  const words = new Set(probe.split(/\W+/).filter(Boolean));
  const scored = content
    .split('\n')
    .map((line, i) => ({ i, line, s: line.split(/\W+/).filter(w => words.has(w)).length }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 3);
  if (scored.length === 0) return 'Re-read the file before retrying.';
  return 'Closest lines: ' + scored.map(x => `L${x.i + 1}: ${x.line.trim()}`).join(' | ');
}
