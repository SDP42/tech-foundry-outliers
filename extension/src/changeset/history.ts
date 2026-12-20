import * as vscode from 'vscode';

/** Applied changesets, newest last. "Cartograph: Undo Last Applied Changeset" pops one. */
const stack: { label: string; undo: () => Promise<boolean> }[] = [];

export function recordApplied(label: string, undo: () => Promise<boolean>): void {
  stack.push({ label, undo });
  if (stack.length > 20) stack.shift();
}

export async function undoLastApplied(): Promise<void> {
  const last = stack.pop();
  if (!last) { void vscode.window.showInformationMessage('Cartograph: nothing to undo.'); return; }
  const ok = await last.undo();
  void vscode.window.showInformationMessage(ok ? `Cartograph: undid "${last.label}".` : `Cartograph: could not undo "${last.label}"; the files changed since.`);
}

/** "Applied" message with a working Undo button. */
export function showApplied(message: string): void {
  void vscode.window.showInformationMessage(message, 'Undo').then(choice => { if (choice === 'Undo') void undoLastApplied(); });
}

/** Replace whole documents in one WorkspaceEdit, save them, and return an undo that restores `before`. */
export async function replaceDocuments(changes: { uri: vscode.Uri; before: string; after: string }[]): Promise<() => Promise<boolean>> {
  const edit = new vscode.WorkspaceEdit();
  for (const c of changes) {
    const doc = await vscode.workspace.openTextDocument(c.uri);
    edit.replace(c.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), c.after);
  }
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error('VS Code rejected the edit; nothing was changed.');
  for (const c of changes) await (await vscode.workspace.openTextDocument(c.uri)).save();

  return async () => {
    const undo = new vscode.WorkspaceEdit();
    for (const c of changes) {
      const doc = await vscode.workspace.openTextDocument(c.uri);
      if (doc.getText() !== c.after) return false; // edited since: refuse rather than clobber
      undo.replace(c.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), c.before);
    }
    if (!(await vscode.workspace.applyEdit(undo))) return false;
    for (const c of changes) await (await vscode.workspace.openTextDocument(c.uri)).save();
    return true;
  };
}
