import * as vscode from 'vscode';
import * as fs from 'node:fs';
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
import { Atlas } from './atlas/atlas';
import { ReviewHub } from './inline/review';
import { InlineController, showShadowOutput } from './inline/controller';
import { undoLastApplied } from './changeset/history';
import { registerDemo } from './demo';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) return;
  const root = folder.uri.fsPath;
  const settings = vscode.workspace.getConfiguration('cartograph');
  const cfg = await loadConfig(root, settings.get<string>('configPath', 'cartograph.config.json'), [path.join(context.extensionPath, '..', 'cartograph.config.json')]);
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
    onSend: text => { mentions = [...text.matchAll(/(?:^|\s)@([\w./-]+)/g)].map(m => m[1]); void controller.send(text); },
    onCancel: () => controller.cancel(),
    onApprove: (id, allow, reason) => controller.answer(id, allow, reason),
    onOpenSession: () => void openSession(),
    onOpenDiff: rel => void controller.openDiff(rel),
    onListFiles: async q => {
      const uris = await vscode.workspace.findFiles(`**/*${q.replace(/[^\w./-]/g, '')}*`, '{**/node_modules/**,**/.git/**,**/.venv/**,**/dist/**}', 40);
      return uris.map(u => path.relative(root, u.fsPath)).sort((a, b) => a.length - b.length).slice(0, 12);
    },
    initialState: () => ({ type: 'state', model: cfg.chain[0] ?? '', chain: cfg.chain, trueforge: online, busy: controller?.busy ?? false }),
  });
  context.subscriptions.push(vscode.window.registerWebviewViewProvider(AgentPanel.viewId, panel, { webviewOptions: { retainContextWhenHidden: true } }));

  // Repo Atlas: reads through the overlay so retrieval sees the agent's pending edits.
  const atlas = new Atlas(root, rel => overlay.read(rel));
  let mentions: string[] = [];
  const mcp = await startMcpServer(createEditorTools(root, overlay, atlas, {
    onPlan: steps => { controller.setPlan(steps); panel.post({ type: 'plan', steps }); },
    onEdit: file => panel.post({ type: 'staged', file }),
    onLedger: pack => panel.post({ type: 'ledger', ledger: {
      query: pack.query, budget: pack.budget, used: pack.used, stats: pack.stats,
      items: pack.items.map(({ file, tier, tokens, reasons }) => ({ file, tier, tokens, reasons })),
      nearMisses: pack.nearMisses,
    } }),
    mentions: () => mentions,
    budget: () => vscode.workspace.getConfiguration('cartograph').get<number>('contextBudgetTokens', 4000),
    reviewOutcome: () => controller.reviewOutcome(),
  }));
  context.subscriptions.push({ dispose: () => void mcp.close() });

  const hub = new ReviewHub();
  hub.register(context);
  const inline = new InlineController(root, client, rest, cfg, relay, overlay, atlas, hub, () => agents?.get('cartograph-inline'));

  controller = new AgentController(root, client, rest, cfg, relay, overlay, () => agents?.get('cartograph-agent'), m => panel.post(m), hub, atlas);

  /** Re-read the model config into the shared cfg object (relay and controllers hold a reference). */
  async function reloadConfig(): Promise<void> {
    const fresh = await loadConfig(root, settings.get<string>('configPath', 'cartograph.config.json'), [path.join(context.extensionPath, '..', 'cartograph.config.json')]);
    const baseUrl = cfg.trueforge.baseUrl;
    Object.assign(cfg, fresh);
    cfg.trueforge.baseUrl = baseUrl;
  }

  // Editing the config (e.g. breaking the primary key for Task C) reconnects automatically: no typing in the editor needed.
  if (cfg.source) {
    let timer: NodeJS.Timeout | undefined;
    const watched = cfg.source;
    fs.watchFile(watched, { interval: 700 }, () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await reloadConfig();
        await connect();
        void vscode.window.showInformationMessage(`Cartograph: model config changed. Reconnected; chain: ${cfg.chain.map(m => m.split('/').pop()).join(' → ')}`);
      }, 400);
    });
    context.subscriptions.push({ dispose: () => fs.unwatchFile(watched) });
  }

  async function connect(): Promise<void> {
    try {
      agents = await bootstrap(rest, cfg, mcp, path.join(context.extensionPath, '..', 'agent'));
      online = 'online';
      status.text = `$(map) Cartograph · ${cfg.chain[0] ?? 'no model configured'}`;
      status.tooltip = `Relay chain: ${cfg.chain.join(' → ')}\nConfig: ${cfg.source ?? 'none found'}`;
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
    vscode.commands.registerCommand('cartograph.inlineEdit', () => inline.run()),
    vscode.commands.registerCommand('cartograph.cancel', () => { if (!inline.cancel()) controller.cancel(); }),
    vscode.commands.registerCommand('cartograph.undoChangeset', undoLastApplied),
    vscode.commands.registerCommand('cartograph.showShadowOutput', showShadowOutput),
    vscode.commands.registerCommand('cartograph.openSession', openSession),
    vscode.commands.registerCommand('cartograph.reconnect', async () => { await reloadConfig(); await connect(); }),
  );

  const indexAtlas = async () => {
    panel.post({ type: 'atlas', status: 'indexing' });
    const s = await atlas.build();
    panel.post({ type: 'atlas', status: 'ready', ...s });
  };
  context.subscriptions.push(
    vscode.commands.registerCommand('cartograph.reindex', indexAtlas),
    vscode.workspace.onDidSaveTextDocument(doc => {
      if (doc.uri.fsPath.startsWith(root)) void atlas.update(path.relative(root, doc.uri.fsPath));
    }),
    // Changes made outside the editor (git checkout, other tools) must refresh the map too.
    (() => {
      const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(root, '**/*.{py,pyi,rst,md,toml,cfg,ini,ts,tsx,js,jsx,go,rs,java,rb}'));
      const refresh = (u: vscode.Uri) => { if (!/[\\/](\.git|node_modules|\.venv)[\\/]/.test(u.fsPath)) void atlas.update(path.relative(root, u.fsPath)); };
      w.onDidChange(refresh); w.onDidCreate(refresh); w.onDidDelete(refresh);
      return w;
    })(),
  );
  registerDemo(context);
  void indexAtlas();
  await connect();
}

export function deactivate(): void {}
