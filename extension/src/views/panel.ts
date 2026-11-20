import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import type { HostToPanel, PanelToHost } from './protocol';

export interface PanelHandlers {
  onSend(text: string): void;
  onCancel(): void;
  onApprove(id: string, allow: boolean, reason?: string): void;
  onOpenSession(): void;
  onOpenDiff(path: string): void;
  onListFiles(query: string): Promise<string[]>;
  initialState(): HostToPanel;
}

/** Sidebar webview hosting the agent chat. Messages are buffered until the webview is ready. */
export class AgentPanel implements vscode.WebviewViewProvider {
  static readonly viewId = 'cartograph.panel';
  private view?: vscode.WebviewView;
  private ready = false;
  private queue: HostToPanel[] = [];

  constructor(private readonly extensionUri: vscode.Uri, private readonly h: PanelHandlers) {}

  post(m: HostToPanel): void {
    if (this.view && this.ready) void this.view.webview.postMessage(m);
    else this.queue.push(m);
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    this.ready = false;
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    view.webview.options = { enableScripts: true, localResourceRoots: [media] };
    view.webview.html = this.html(view.webview, media);
    view.webview.onDidReceiveMessage(async (m: PanelToHost) => {
      switch (m.type) {
        case 'ready':
          this.ready = true;
          void view.webview.postMessage(this.h.initialState());
          for (const q of this.queue.splice(0)) void view.webview.postMessage(q);
          break;
        case 'send': this.h.onSend(m.text); break;
        case 'cancel': this.h.onCancel(); break;
        case 'approve': this.h.onApprove(m.id, m.allow, m.reason); break;
        case 'openSession': this.h.onOpenSession(); break;
        case 'openDiff': this.h.onOpenDiff(m.path); break;
        case 'listFiles': this.post({ type: 'files', files: await this.h.onListFiles(m.query) }); break;
      }
    });
    view.onDidDispose(() => { this.view = undefined; this.ready = false; });
  }

  private html(webview: vscode.Webview, media: vscode.Uri): string {
    const nonce = randomBytes(16).toString('base64');
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'panel.css'));
    const js = webview.asWebviewUri(vscode.Uri.joinPath(media, 'panel.js'));
    return /* html */ `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="${css}"></head>
<body>
  <div class="head"><span id="dot" class="dot" data-online="offline"></span><span id="model" class="model">connecting…</span><span id="atlas" class="atlas"></span><span class="spacer"></span><button class="link" data-act="session" title="Open the last run in TrueForge">Session ↗</button></div>
  <div id="feed">
    <div class="empty"><div class="mark">◈</div><h3>Cartograph</h3><p>Describe a change. The agent maps the repo, finds the files, stages every edit for your review, and never writes without you.</p>
      <button class="ex" data-act="example">Add a new built-in CLI command flask config that prints the loaded application's configuration as JSON, masking the values of any key containing SECRET, PASSWORD, TOKEN or KEY as "***". It must appear in flask --help, be covered by a test, and be documented alongside the other built-in commands.</button>
      <button class="ex" data-act="example">Explain how @src/flask/cli.py registers built-in commands.</button>
    </div>
  </div>
  <div class="composer"><div id="mentions" class="mentions"></div>
    <div class="box-wrap"><textarea id="input" rows="2" placeholder="Ask Cartograph to change something…"></textarea>
      <div class="row"><span id="hint" class="hint">@ to mention a file · Enter to send · Shift+Enter for a new line</span><button id="send" class="primary">Send</button></div></div>
  </div>
  <script nonce="${nonce}" src="${js}"></script>
</body></html>`;
  }
}
