import * as vscode from 'vscode';

/**
 * Click-only driving for live demos and recordings: preset inline instructions, a status-bar
 * entry point for inline edit, and one-click verification commands that run in a visible
 * integrated terminal (so the verification is shown on screen, not hidden in the extension).
 */

const TASK_A = "Treat the values 'off' and 'n' as false as well, case-insensitively, and update the docstring to list every value that is treated as false.";

const DEFAULT_VERIFY: { label: string; command: string }[] = [
  { label: 'Task A check: FLASK_DEBUG=off → get_debug_flag()', command: 'FLASK_DEBUG=off .venv/bin/python -c "from flask.helpers import get_debug_flag; print(get_debug_flag())"' },
  { label: 'Task B tests: pytest tests/test_cli.py -q', command: '.venv/bin/python -m pytest tests/test_cli.py -q' },
  { label: 'Task B: flask --help (new command listed)', command: '.venv/bin/flask --app examples/tutorial/flaskr --help' },
  { label: 'Task B: flask config (masked JSON)', command: '.venv/bin/flask --app examples/tutorial/flaskr config' },
  { label: 'git status (nothing half-applied)', command: 'git status --short && echo "--- clean check done ---"' },
  { label: 'git diff --stat (files changed)', command: 'git --no-pager diff --stat' },
];

/** Instruction for an inline edit: a clickable preset, or free text. */
export async function pickInstruction(title: string): Promise<string | undefined> {
  const presets = vscode.workspace.getConfiguration('cartograph').get<string[]>('presetInstructions', [TASK_A]);
  const typeOwn = '$(edit) Type my own instruction…';
  const pick = await vscode.window.showQuickPick([...presets, typeOwn], { title, placeHolder: 'Pick an instruction or type your own', ignoreFocusOut: false });
  if (!pick) return undefined;
  if (pick !== typeOwn) return pick;
  return vscode.window.showInputBox({ title, prompt: 'Describe the change. Only the selected lines can be modified.', ignoreFocusOut: true });
}

let terminal: vscode.Terminal | undefined;

export function registerDemo(context: vscode.ExtensionContext): void {
  const inlineItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 999);
  inlineItem.text = '$(sparkle) Inline edit';
  inlineItem.tooltip = 'Cartograph: inline edit at the cursor (⌘⇧I)';
  inlineItem.command = 'cartograph.inlineEdit';
  inlineItem.show();

  const verifyItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 998);
  verifyItem.text = '$(beaker) Verify';
  verifyItem.tooltip = 'Cartograph: run a verification command in the terminal';
  verifyItem.command = 'cartograph.verify';
  verifyItem.show();

  context.subscriptions.push(inlineItem, verifyItem, vscode.commands.registerCommand('cartograph.verify', async () => {
    const configured = vscode.workspace.getConfiguration('cartograph').get<{ label: string; command: string }[]>('verifyCommands');
    const items = configured?.length ? configured : DEFAULT_VERIFY;
    const pick = await vscode.window.showQuickPick(items.map(i => ({ label: i.label, description: i.command, command: i.command })), { title: 'Run in terminal', ignoreFocusOut: false });
    if (!pick) return;
    if (!terminal || terminal.exitStatus) terminal = vscode.window.createTerminal({ name: 'Cartograph verify', cwd: vscode.workspace.workspaceFolders?.[0]?.uri });
    terminal.show(true);
    terminal.sendText(pick.command, true);
  }), vscode.window.onDidCloseTerminal(t => { if (t === terminal) terminal = undefined; }));
}
