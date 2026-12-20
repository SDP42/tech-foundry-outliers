# 03 · Architecture

```mermaid
flowchart LR
  subgraph VSCode["VS Code (extension host)"]
    UI["Webview panel<br/>Chat · Ledger · Review · Flight Recorder"]
    INL["Inline controller<br/>ghost diff + hunk CodeLens"]
    SM["Session Manager<br/>+ Model Relay"]
    ATL["Repo Atlas<br/>symbols · BM25 · co-change · pairing"]
    CS["Shadow Changeset<br/>overlay · shadow worktree · checkpoints"]
    MCP["MCP server 'cartograph-editor'<br/>127.0.0.1:random /mcp"]
  end
  subgraph TF["TrueForge (local mode, :8790)"]
    LOOP["Agent loop<br/>subagents · deferred tools · compaction"]
  end
  LLM[("Model chain<br/>any provider / OpenAI-compatible")]

  UI <--> SM
  INL <--> SM
  SM -- "SDK: sessions / turns / SSE events / approvals / cancel" --> LOOP
  LOOP -- "MCP tool calls (streamable HTTP)" --> MCP
  MCP --> ATL
  MCP --> CS
  CS --> UI
  LOOP --> LLM
```

The extension is a **pure client** of TrueForge: it never calls a model provider. The agent decides what to read and change by calling the editor's MCP tools.

## Bootstrap (on activation)

1. Start the MCP server on `127.0.0.1:<random>` with a per-launch bearer token.
2. `PUT /api/v1/settings/mcp-servers` → register `cartograph-editor` (`type: remote`, header auth with that token). Idempotent; updates the port each launch.
3. `PUT /api/v1/agents` → upsert `cartograph-agent` and `cartograph-inline` from `agent/*.json` (model overridden from the active relay link).
4. Build / refresh the Repo Atlas in a worker; watch file changes incrementally.

TrueForge must allow loopback outbound: `OUTBOUND_URL_ALLOWED_HOSTS='["127.0.0.1","localhost"]'` (handled by `scripts/start-trueforge.sh`).

## MCP tool surface (`cartograph-editor`)

| Tool | Kind | Preloaded | Approval | Notes |
| --- | --- | --- | --- | --- |
| `context_pack(query, budget_tokens)` | read | ✓ | – | Atlas retrieval; logs to Context Ledger |
| `read_file(path, start_line?, end_line?)` | read | ✓ | – | Reads through overlay |
| `search_code(query, mode: lexical\|regex\|symbol)` | read | ✓ | – | |
| `declare_plan(steps[])` | read | ✓ | – | Drives the plan checklist UI |
| `propose_edit(path, anchor, old_text, new_text)` | write→overlay | ✓ | – | Anchored; validated; nearest-match errors |
| `create_file(path, content)` | write→overlay | | – | |
| `find_symbol(name)` / `symbol_neighbors(name)` | read | deferred | – | Graph |
| `co_changed_files(path)` | read | deferred | – | Git history signal |
| `list_dir(path)` / `get_diagnostics(path)` | read | deferred | – | |
| `run_command(cmd)` | exec in shadow | deferred | by name | Allow-listed commands auto-approved by the extension |
| `submit_changeset(summary)` | gate | ✓ | **by name** | Pause opens review UI; result = per-hunk decisions |

## Turn lifecycle (agent mode)

```mermaid
sequenceDiagram
  participant U as User
  participant X as Extension
  participant T as TrueForge
  participant M as MCP (editor)
  U->>X: request in panel
  X->>T: sessions.create(cartograph-agent) + createTurnStream
  T-->>X: model.message.delta … (streamed to panel)
  T->>M: declare_plan / context_pack / read_file (scouts in parallel threads)
  M-->>X: ledger + plan updates
  T->>M: propose_edit ×N (overlay only)
  T->>M: run_command("pytest tests/test_cli.py -q") in shadow worktree
  T-->>X: tool.approval_required(submit_changeset) + turn.update paused
  X->>U: hunk review (accept / reject each)
  U->>X: decisions
  X->>X: atomic WorkspaceEdit for accepted hunks + checkpoint
  X->>T: subscribeToTurn + user.tool_approval(allow, decisions)
  T-->>X: tool.response → model.message → turn.done(metrics)
```

**Cancel at any moment** → `sessions.cancel(id)`; overlay discarded; disk untouched. If cancel arrives during apply, the apply is a single `WorkspaceEdit`, so it is all-or-nothing.

## Model Relay state machine

```mermaid
stateDiagram-v2
  [*] --> Trying: link i
  Trying --> Streaming: first event < watchdog
  Trying --> Backoff: error / timeout (attempt 1)
  Backoff --> Trying: retry same link
  Backoff --> Relay: error again
  Streaming --> Done: turn.done(done)
  Streaming --> Relay: turn.done(error) before any accepted write
  Relay --> Trying: i+1 (mark link i open-circuit)
  Relay --> Exhausted: no links left
  Exhausted --> [*]: clear message, workspace unchanged
  Done --> [*]
```

## Repository layout

```
agent/                 TrueForge agent definitions (judges require these in repo)
extension/             VS Code extension (TypeScript, esbuild)
  src/trueforge/       SDK client, bootstrap, session manager, model relay
  src/mcp/             local MCP server + tool handlers
  src/atlas/           indexer, signals, RRF fusion, context packer
  src/changeset/       overlay, shadow worktree, hunks, checkpoints
  src/inline/          inline edit controller (decorations, CodeLens)
  src/views/           webview provider
  webview/             panel UI (chat, ledger, review, recorder)
site/                  website (React + Vite, three.js); `npm install && npm run dev` inside it
scripts/               start-trueforge.sh, setup helpers
docs/                  problem, idea, architecture, write-up
cartograph.config.example.json   model chain example (no keys)
```
