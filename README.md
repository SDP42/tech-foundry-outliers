# Cartograph

> An editor-native coding agent that **maps your repo before it touches it**, shows you **exactly what it read and why**, and **never writes to disk without you**.
> A VS Code extension whose agent loop runs on [TrueForge](https://github.com/truefoundry/trueforge). Built for the TrueFoundry Forge-a-thon (Techfest 2026-27, IIT Bombay) by **Team Outliers**.

| PDF capability | How Cartograph does it |
| --- | --- |
| **Inline edit** | Select code → `⌘⇧I` / `Ctrl+Shift+I` → instruction. The proposal streams into VS Code's diff editor; **Accept / Reject on every hunk**; apply is one undoable step. Paired tests run on a shadow copy and show a pass/fail badge above the diff. |
| **Agent mode** | Sidebar panel. One request drives a TrueForge tool loop (read, search, propose edit, run command in a shadow copy) until the agent submits a changeset. Finds the files itself. |
| **Context assembly** | `@file` mentions + the **Repo Atlas** (BM25 over symbols, symbol names, **git co-change**, test/doc pairing) packed into a token budget. The **Context Ledger** shows every file chosen, why, and what was left out. |
| **Diff review** | Nothing is written until you apply. Every changed file opens as a diff with per-hunk Accept/Reject; **Undo Last Applied Changeset** reverts it. |
| **Streaming & cancel** | Tokens stream from TrueForge events; **Esc** cancels via `sessions.cancel`; edits live in an in-memory overlay, so a cancelled run leaves nothing half-applied. |
| **Resilience** | **Model Relay**: retry with backoff, then automatic fallback through the configured model chain. Empty replies and early stops are handled too. |

Design docs: [problem](docs/01-PROBLEM.md) · [idea](docs/02-IDEA.md) · [architecture](docs/03-ARCHITECTURE.md) · [roadmap](docs/04-ROADMAP.md) · [feature map](docs/05-FEATURES.md) · [how we use TrueForge](docs/06-TRUEFORGE.md) · [challenge answers](docs/07-CHALLENGE-ANSWERS.md)

## Setup from a clean clone

Prerequisites: **Node ≥ 22.14**, **VS Code ≥ 1.95**, **git**, and **Python 3** (for the Flask tasks). An API key for at least one model, or a local model in Ollama.

### 1. Install and build

```bash
git clone https://github.com/SDP42/tech-foundry-outliers.git
```

```bash
cd tech-foundry-outliers && npm install && npm run build
```

### 2. Start TrueForge (local mode)

```bash
./scripts/start-trueforge.sh
```

This runs `npx @truefoundry/trueforge@latest` on `http://localhost:8790` with three settings Cartograph needs:

- `OUTBOUND_URL_ALLOWED_HOSTS='["127.0.0.1","localhost"]'`: TrueForge blocks loopback by default, and Cartograph's editor MCP server listens on `127.0.0.1`.
- `MODEL_HTTP_HEADERS_TIMEOUT_MS=120000`: thinking models and local models can take longer than the 20 s default to start streaming.
- `OUTBOUND_HTTP_*_TIMEOUT_MS`: same reason, for local models.

### 3. Configure models (keys stay out of git)

```bash
mkdir -p ~/.cartograph && cp cartograph.config.example.json ~/.cartograph/config.json
```

Edit `~/.cartograph/config.json`: put your keys in `providers[].auth.api_key` and order `chain` (first = primary, the rest are automatic fallbacks). Cartograph pushes these providers into TrueForge's model settings on startup; **the extension never calls a model provider itself**. Lookup order: `<workspace>/cartograph.config.json`, then `~/.cartograph/config.json`, then this repo's `cartograph.config.json`. The status bar tooltip shows which file was used.

### 4. Get the pinned Flask repository

```bash
git clone https://github.com/pallets/flask.git ~/flask && git -C ~/flask checkout 3.1.3
```

```bash
cd ~/flask && python3 -m venv .venv && .venv/bin/pip install -e . 'pytest<9'
```

The editable install matters: without it, `python` may import some other installed Flask and ignore your edits. Keep `pytest<9`: newer releases (seen with 9.2) removed an internal that Flask 3.1.3's `tests/test_cli.py` imports, so the suite fails to load.

### 5. Launch the extension

Open the `extension/` folder in VS Code and press **F5** ("Run Cartograph (choose folder in the new window)"), then open `~/flask` in the new window. Or from a terminal:

```bash
code --extensionDevelopmentPath="$PWD/extension" ~/flask
```

On activation Cartograph starts its MCP server, registers it with TrueForge as `cartograph-editor`, upserts the two agents below, and indexes the repo (Flask: ~170 files, 4,000 commits, about 0.3 s).

## Using it

- **Inline edit:** select code, press `⌘⇧I`, describe the change, then Accept/Reject hunks in the diff (`⌘⇧↵` applies, `⌘⇧⌫` discards).
- **Agent mode:** open the Cartograph view in the activity bar and describe the change. Watch the Context Ledger, plan and tool calls stream in; when the agent submits, review each file's hunks and click **Apply accepted hunks**.
- **Stop:** `Esc` (or the Stop button). **Undo:** the Undo button in the "applied" message (also under the bell icon), or "Cartograph: Undo Last Applied Changeset".
- **TrueForge session:** the panel's "Session ↗" link opens the run in TrueForge's UI (turns, tool calls, tokens).

## Agent definitions (loaded into TrueForge)

- [`agent/cartograph-agent.json`](agent/cartograph-agent.json): agent mode. Subagents on, deferred tool loading (7 core tools preloaded), compaction at 40k input tokens, approval-gated `submit_changeset` and `run_command`.
- [`agent/cartograph-inline.json`](agent/cartograph-inline.json): inline edit. Lean, no subagents, approval-gated `propose_edit`.

## Models

See [`cartograph.config.example.json`](cartograph.config.example.json). The chain in our recorded runs: Gemini 2.5 Flash → Gemini 3.1 Flash-Lite (checked on 20 December 2026, Google answered `gemini-2.5-flash` requests with `gemini-3.5-flash-lite`). Earlier runs also used Groq models and a local `llama3.1:8b` (Ollama). Free tiers only, so the cost so far is $0. The write-up lists exact usage.

## Website

[`site/`](site) holds the website, with a 3D digital twin of Flask built from the real Repo Atlas. Run it with:

```bash
cd site && npm install && npm run dev -- --port 5180
```

## Developer tools

```bash
npm test --workspace extension
```

```bash
node extension/dist/atlas-cli.js ~/flask "flask config command"
```

```bash
node extension/dist/inline-smoke.js ~/flask src/flask/helpers.py get_debug_flag "<instruction>"
```

```bash
node extension/dist/agent-smoke.js ~/flask "<request>"
```

`extension/dev/panel-preview.html` previews the panel in a browser with a scripted run.

## Security model

- **Writes:** nothing reaches disk until you apply it. Paths and symlinks that leave the workspace, and anything in `.git`, are refused.
- **Commands:** only single, simple test and read commands (`pytest`, `flask`, `ls`, `cat`, `git status/diff/log`) run without asking, and only in the shadow copy. Chained commands, substitutions and outside paths need your approval.
- **Keys:** the agent cannot open `cartograph.config.json` or uncommitted `.env` files, and shadow commands do not inherit credential variables from your environment.
- **Local server:** the editor MCP server listens on `127.0.0.1` with a random per-launch token.
- **Limit:** the shadow copy is not a sandbox. Tests the agent writes run with your user's permissions before you review them, so use Cartograph only on folders you trust.

## Starting point

Built from scratch (no fork). No upstream agent loop is used; the agent loop is TrueForge. Third-party code is used only as npm dependencies.

## License

MIT. See [LICENSE](LICENSE).
