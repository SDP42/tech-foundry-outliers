import * as vscode from 'vscode';
import * as path from 'node:path';
import { loadConfig } from './config';
import { Overlay } from './changeset/overlay';
import { startMcpServer } from './mcp/server';
import { createEditorTools } from './mcp/tools';
import { bootstrap, createClient, type AgentFile } from './trueforge/bootstrap';
import { ModelRelay } from './trueforge/relay';
import { TrueForgeRest } from './trueforge/rest';
import { AgentController } from './agent/controller';
import { AgentPanel } from './views/panel';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) return;
  const root = folder.uri.fsPath;
  const settings = vscode.workspace.getConfiguration('cartograph');
  const cfg = await loadConfig(root, settings.get<string>('configPath', 'cartograph.config.json'));
  cfg.trueforge.baseUrl = settings.get<string>('trueforgeUrl', cfg.trueforge.baseUrl);

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.text = '$(map) Cartograph: starting…';
  status.command = 'cartograph.panel.focus';
  status.show();
  context.subscriptions.push(status);

  const overlay = new Overlay(root);
  const client = createClient(cfg.trueforge.baseUrl);
  const rest = new TrueForgeRest(cfg.trueforge.baseUrl);
  const relay = new ModelRelay(cfg.relay, () => cfg.chain);
  let agents: Map<string, AgentFile> | undefined;
  let online: 'online' | 'offline' = 'offline';

  // The panel and controller reference each other through these late-bound closures.
  let controller!: AgentController;
  const panel = new AgentPanel(context.extensionUri, {
    onSend: text => void controller.send(text),
    onCancel: () => controller.cancel(),
    onApprove: (id, allow, reason) => controller.answer(id, allow, reason),
    onOpenSession: () => void openSession(),
    onListFiles: async q => {
      const uris = await vscode.workspace.findFiles(`**/*${q.replace(/[^\w./-]/g, '')}*`, '{**/node_modules/**,**/.git/**,**/.venv/**,**/dist/**}', 40);
      return uris.map(u => path.relative(root, u.fsPath)).sort((a, b) => a.length - b.length).slice(0, 12);
    },
    initialState: () => ({ type: 'state', model: cfg.chain[0] ?? '', chain: cfg.chain, trueforge: online, busy: controller?.busy ?? false }),
  });
  context.subscriptions.push(vscode.window.registerWebviewViewProvider(AgentPanel.viewId, panel, { webviewOptions: { retainContextWhenHidden: true } }));

  const mcp = await startMcpServer(createEditorTools(root, overlay, {
    onPlan: steps => panel.post({ type: 'plan', steps }),
    onEdit: file => panel.post({ type: 'staged', file }),
  }));
  context.subscriptions.push({ dispose: () => void mcp.close() });

  controller = new AgentController(root, client, rest, cfg, relay, overlay, () => agents?.get('cartograph-agent'), m => panel.post(m));

  async function connect(): Promise<void> {
    try {
      agents = await bootstrap(rest, cfg, mcp, path.join(context.extensionPath, '..', 'agent'));
      online = 'online';
      status.text = `$(map) Cartograph · ${cfg.chain[0] ?? 'no model configured'}`;
      status.tooltip = `Relay chain: ${cfg.chain.join(' → ')}`;
    } catch (err) {
      online = 'offline';
      status.text = '$(warning) Cartograph: TrueForge offline';
      status.tooltip = `Start TrueForge with scripts/start-trueforge.sh, then run "Cartograph: Reconnect". (${(err as Error).message})`;
    }
    panel.post({ type: 'state', model: cfg.chain[0] ?? '', chain: cfg.chain, trueforge: online, busy: controller.busy });
  }

  async function openSession(): Promise<void> {
    const url = controller.sessionUrl ?? `${cfg.trueforge.baseUrl}/sessions`;
    await vscode.env.openExternal(vscode.Uri.parse(url));
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('cartograph.cancel', () => controller.cancel()),
    vscode.commands.registerCommand('cartograph.undoChangeset', () => controller.undo()),
    vscode.commands.registerCommand('cartograph.openSession', openSession),
    vscode.commands.registerCommand('cartograph.reconnect', connect),
  );
  for (const cmd of ['inlineEdit', 'acceptHunk', 'rejectHunk', 'reindex']) {
    context.subscriptions.push(vscode.commands.registerCommand(`cartograph.${cmd}`, () =>
      vscode.window.showInformationMessage(`Cartograph: ${cmd} arrives in the next build.`)));
  }

  await connect();
}

export function deactivate(): void {}
