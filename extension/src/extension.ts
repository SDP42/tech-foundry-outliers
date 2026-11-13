import * as vscode from 'vscode';
import * as path from 'node:path';
import { loadConfig } from './config';
import { Overlay } from './changeset/overlay';
import { startMcpServer } from './mcp/server';
import { createEditorTools } from './mcp/tools';
import { bootstrap, createClient } from './trueforge/bootstrap';
import { ModelRelay } from './trueforge/relay';
import { TrueForgeRest } from './trueforge/rest';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) return;
  const root = folder.uri.fsPath;
  const settings = vscode.workspace.getConfiguration('cartograph');
  const cfg = await loadConfig(root, settings.get<string>('configPath', 'cartograph.config.json'));
  cfg.trueforge.baseUrl = settings.get<string>('trueforgeUrl', cfg.trueforge.baseUrl);

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.text = '$(map) Cartograph: starting…';
  status.show();
  context.subscriptions.push(status);

  const overlay = new Overlay(root);
  const mcp = await startMcpServer(createEditorTools(root, overlay, {
    onPlan: steps => console.log('[cartograph] plan', steps),
    onEdit: file => console.log('[cartograph] staged', file),
  }));
  context.subscriptions.push({ dispose: () => void mcp.close() });

  const client = createClient(cfg.trueforge.baseUrl);
  const relay = new ModelRelay(cfg.relay, () => cfg.chain);
  void relay; // used by inline + agent controllers (next commits)

  try {
    await bootstrap(new TrueForgeRest(cfg.trueforge.baseUrl), cfg, mcp, path.join(context.extensionPath, '..', 'agent'));
    status.text = `$(map) Cartograph · ${cfg.chain[0] ?? 'no model configured'}`;
  } catch (err) {
    status.text = '$(warning) Cartograph: TrueForge offline';
    status.tooltip = `Start TrueForge with scripts/start-trueforge.sh (${(err as Error).message})`;
  }

  for (const cmd of ['inlineEdit', 'cancel', 'acceptHunk', 'rejectHunk', 'undoChangeset', 'openSession', 'reindex']) {
    context.subscriptions.push(
      vscode.commands.registerCommand(`cartograph.${cmd}`, () =>
        vscode.window.showInformationMessage(`Cartograph: ${cmd} is coming in the next build.`)),
    );
  }
}

export function deactivate(): void {}
