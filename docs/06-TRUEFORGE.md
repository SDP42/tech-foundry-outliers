# 06 · How Cartograph uses TrueForge

TrueForge (github.com/truefoundry/trueforge, MIT, v0.185.0) is **mandatory**: the agent loop must run on it. This page explains what it is, exactly which parts we use, and the gotchas we hit running it live on 13 Nov 2026.

## What TrueForge is, in one paragraph

An **agent harness**: a server that runs the "think → call a tool → read the result → think again" loop for you. You give it a model (any provider or a local OpenAI-compatible endpoint), some tools (MCP servers), and instructions (an *agent definition*). Clients start **sessions**, send **turns** (user messages), and receive a live stream of **events** (model text, tool calls, approvals, completion). It also provides subagents, deferred tool loading, context compaction, tool approvals, and a web UI to inspect every session.

```
VS Code extension ──(HTTP API + TS SDK)──▶ TrueForge (localhost:8790) ──▶ model (Ollama / OpenAI / Groq …)
        ▲                                         │
        └──────────(MCP over HTTP)────────────────┘  TrueForge calls *our* editor tools
```

## The pieces we use

| TrueForge concept | Endpoint / SDK call | Where in our code | Why |
| --- | --- | --- | --- |
| Local mode | `npx @truefoundry/trueforge@latest` | `scripts/start-trueforge.sh` | Required; one process, SQLite, no deploy |
| Model providers | `PUT /api/v1/settings/model-providers` | `bootstrap.ts` | Push the model chain from `cartograph.config.json`; keys live in TrueForge, never in the extension |
| Remote MCP server | `PUT /api/v1/settings/mcp-servers` (`type: remote`, header auth) | `bootstrap.ts`, `mcp/server.ts` | Editor capabilities exposed as MCP tools (eligibility rule) |
| Agent definitions | `POST/PUT /api/v1/agents` | `agent/*.json`, `bootstrap.ts` | Saved agents judges can inspect; repo must contain them |
| Sessions | `POST /api/v1/sessions` (`{agent:{name}}` or `{agent:{spec}}`) | `rest.ts` | One per request; inline `spec` lets the relay swap the model |
| Turn streaming | SDK `sessions.createTurnStream` (SSE) | `turnRunner.ts` | Token-by-token streaming (`model.message.delta`) |
| Tool approval | `require_approval_for_tools` → `tool.approval_required` → `createTurnEvents(user.tool_approval)` | agent defs, `turnRunner.ts` | The pause that opens our hunk review (B4 anchor) |
| Resume after pause | SDK `sessions.subscribeToTurn(afterEventId)` | `turnRunner.ts` | Subscribe before answering, so no event is lost |
| Cancel | SDK `sessions.cancel` | `turnRunner.ts` | Immediate stop; stream ends with `turn.done{cancelled}` |
| Metrics | `turn.done.state.metrics` | Flight Recorder (planned) | Tokens and cost for the write-up |
| Subagents | `config.dynamic_sub_agents` → `thread.created/done` | `cartograph-agent.json` | Parallel scouts (context engineering, B4) |
| Deferred tool loading | `preload_tools` per MCP server | `cartograph-agent.json` | Only core tools in context; rest on demand |
| Compaction | `config.context_management.compaction.trigger` | `cartograph-agent.json` | Long runs stay inside the window |
| Sessions UI | `http://localhost:8790` → Sessions | demo video, Task B | Judges must see turns + tool calls |

## What TrueForge does **not** do (so we build it)

- **Model fallback**: one model per agent. → our Model Relay re-runs the turn on the next link via an inline `spec` session.
- **Retrieval / repo indexing**: → Repo Atlas behind the `context_pack` tool.
- **Diff UX, overlay, undo**: → changeset engine in the extension.

## Gotchas found (and fixed) while running it live

| Symptom | Cause | Fix |
| --- | --- | --- |
| MCP server unreachable | SSRF guard blocks `127.0.0.0/8` and `localhost` by default | `OUTBOUND_URL_ALLOWED_HOSTS='["127.0.0.1","localhost"]'` in launcher |
| `Cannot connect to API: Headers Timeout Error` with Ollama | Outbound header timeout defaults to 5 s; a local model loading or prefilling takes longer | `OUTBOUND_HTTP_HEADERS_TIMEOUT_MS=120000`, `OUTBOUND_HTTP_BODY_TIMEOUT_MS=300000` |
| `Missing required key "modelId"` from the SDK | TS SDK wants camelCase input; our manifests are in the snake_case wire format | Config calls go through `rest.ts` (plain HTTP, wire format); SDK only for streaming |
| Client hangs after `turn.done` | TrueForge keeps MCP HTTP connections alive; `server.close()` waited forever | `closeAllConnections()` on shutdown |
| Long SSE turns cut off | SDK default timeout is 60 s | `timeoutInSeconds: 900` |
| `llama3.1:8b` writes the tool call as JSON *text* instead of calling the tool | Small local models often skip native tool calling | Cartograph recovers the proposal from text-form tool calls or code blocks and still shows a reviewable diff |
| `Headers Timeout Error` with Gemini | *Model* calls have their own timeout, `MODEL_HTTP_HEADERS_TIMEOUT_MS` (default 20 s), separate from the outbound one; thinking models can exceed it | Launcher sets it to 120 s |
| `503 This model is currently experiencing high demand` | Google throttles `gemini-flash-latest` at peak times | Chain starts with `gemini-2.5-flash`; the relay moves to the next link automatically |
| `Content too big (33237 characters; this exceeds the 24000-character tool call response limit)` | TrueForge caps a tool result at 24,000 characters when no sandbox is available for offloading | `context_pack` is capped at ~5,500 tokens and shrinks itself until it fits |
| Groq `gpt-oss-120b`: `property 'reasoning_content' is unsupported` (400) | TrueForge echoes the model's `reasoning_content` back in assistant messages; Groq's OpenAI-compatible API rejects that field | Relay skips to the next model. Groq's `include_reasoning:false` / `reasoning_format:hidden` would fix it, but TrueForge only forwards an allow-list of extra fields for OpenAI-compatible providers (`COMPATIBLE_BODY_FIELDS` in `VercelAILLM`), and these are not on it. **Round 2 PR**: add them to the allow-list |
| Gemini 2.5 Flash `429 quota exceeded` with a second key | Free-tier quotas are per Google Cloud project, not per key | Chain has several models with separate quotas; relay moves on automatically |
| Tests "pass" but ignore our edit | Anaconda ships its own `flask`; `pytest` from the repo root imports that, not `src/` | Shadow runs put the copy's `src/` first on `PYTHONPATH`; for the demo use a venv with `pip install -e .` |

## Verified live (13 Nov 2026)

`node extension/dist/smoke.js .` with `ollama/llama3.1:8b` (local, free):
`turn.created → mcp.initialize → read_file(README.md) via our MCP server → streamed answer → turn.done`, 4,030 input / 57 output tokens, ~54 s on a laptop.

## Running it yourself

1. Start TrueForge:

   ```bash
   ./scripts/start-trueforge.sh
   ```

2. Copy the example config, then set your model chain in it:

   ```bash
   cp cartograph.config.example.json cartograph.config.json
   ```

3. Build:

   ```bash
   npm run build
   ```

4. Run the smoke test:

   ```bash
   node extension/dist/smoke.js "$PWD"
   ```

5. Open `http://localhost:8790` → Sessions to see the turn and its tool calls.
