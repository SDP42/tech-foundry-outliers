import * as vscode from 'vscode';
import * as path from 'node:path';
import type { EditorTools } from './server';
import type { Overlay } from '../changeset/overlay';

export interface ToolEvents {
  onPlan(steps: { file: string; why: string }[]): void;
  onEdit(file: string): void;
}

/**
 * Base implementation of the editor tools. Reads/writes go through the overlay.
 * Atlas-backed tools (context_pack, find_symbol, co_changed_files), the shadow worktree
 * (run_command) and review (submit_changeset) are wired in follow-up commits.
 */
export function createEditorTools(root: string, overlay: Overlay, events: ToolEvents): EditorTools {
  const notYet = (what: string) => async () => `${what} is not available yet in this build.`;

  return {
    async readFile({ path: p, start_line, end_line }) {
      const lines = (await overlay.read(p)).split('\n');
      const from = Math.max(1, start_line ?? 1);
      const to = Math.min(lines.length, end_line ?? lines.length);
      return lines.slice(from - 1, to).map((l, i) => `${from + i}\t${l}`).join('\n');
    },

    async searchCode({ query, mode = 'lexical' }) {
      const re = mode === 'regex' ? new RegExp(query) : null;
      const needle = query.toLowerCase();
      const files = await vscode.workspace.findFiles('**/*', '{**/node_modules/**,**/.git/**,**/dist/**,**/.venv/**}', 4000);
      const hits: string[] = [];
      for (const uri of files) {
        const rel = path.relative(root, uri.fsPath);
        let text: string;
        try { text = await overlay.read(rel); } catch { continue; }
        text.split('\n').forEach((line, i) => {
          const match = re ? re.test(line) : mode === 'symbol'
            ? new RegExp(`^\\s*(def|class|async def)\\s+${escape(query)}\\b`).test(line)
            : line.toLowerCase().includes(needle);
          if (match && hits.length < 60) hits.push(`${rel}:${i + 1}: ${line.trim()}`);
        });
        if (hits.length >= 60) break;
      }
      return hits.length ? hits.join('\n') : 'No matches.';
    },

    async declarePlan({ steps }) {
      events.onPlan(steps);
      return `Plan recorded (${steps.length} steps).`;
    },

    async proposeEdit({ path: p, old_text, new_text }) {
      await overlay.replace(p, old_text, new_text);
      events.onEdit(p);
      return `Staged edit to ${p} for review.`;
    },

    async createFile({ path: p, content }) {
      await overlay.write(p, content);
      events.onEdit(p);
      return `Staged new file ${p} for review.`;
    },

    async listDir({ path: p }) {
      const entries = await vscode.workspace.fs.readDirectory(vscode.Uri.file(overlay.resolve(p)));
      return entries.map(([name, type]) => (type === vscode.FileType.Directory ? `${name}/` : name)).join('\n');
    },

    contextPack: notYet('context_pack (Repo Atlas)'),
    findSymbol: notYet('find_symbol'),
    coChangedFiles: notYet('co_changed_files'),
    runCommand: notYet('run_command (shadow worktree)'),
    submitChangeset: notYet('submit_changeset'),
  };
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
