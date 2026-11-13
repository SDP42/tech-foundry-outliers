import * as vscode from 'vscode';
import * as path from 'node:path';
import type { Overlay } from './overlay';

export interface FileSummary { path: string; added: number; removed: number; isNew: boolean }

/** Cheap line-level summary: trims the common prefix/suffix and counts what is left. */
export function summarize(overlay: Overlay): FileSummary[] {
  return overlay.changedFiles().map(f => {
    const a = f.before === null ? [] : f.before.split('\n');
    const b = f.after.split('\n');
    let s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    let e = 0;
    while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    return { path: f.path, added: b.length - s - e, removed: a.length - s - e, isNew: f.before === null };
  });
}

/**
 * Applies every staged file as ONE WorkspaceEdit: all-or-nothing, and a single undo step.
 * Returns a checkpoint that restores the previous contents (used by "Undo changeset").
 */
export async function applyOverlay(root: string, overlay: Overlay): Promise<() => Promise<boolean>> {
  const files = overlay.changedFiles();
  const edit = new vscode.WorkspaceEdit();
  for (const f of files) {
    const uri = vscode.Uri.file(path.join(root, f.path));
    if (f.before === null) {
      edit.createFile(uri, { overwrite: false, ignoreIfExists: false, contents: Buffer.from(f.after, 'utf8') });
    } else {
      const doc = await vscode.workspace.openTextDocument(uri);
      edit.replace(uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), f.after);
    }
  }
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error('VS Code rejected the edit; nothing was changed.');
  await vscode.workspace.saveAll(false);
  overlay.clear();

  return async () => {
    const undo = new vscode.WorkspaceEdit();
    for (const f of files) {
      const uri = vscode.Uri.file(path.join(root, f.path));
      if (f.before === null) undo.deleteFile(uri, { ignoreIfNotExists: true });
      else {
        const doc = await vscode.workspace.openTextDocument(uri);
        undo.replace(uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), f.before);
      }
    }
    const ok = await vscode.workspace.applyEdit(undo);
    if (ok) await vscode.workspace.saveAll(false);
    return ok;
  };
}
