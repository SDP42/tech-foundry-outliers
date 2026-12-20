<div align="center">

# Cartograph

**The coding agent that shows its map.**

It finds the files a change needs, tells you why it picked each one, tests its edits on a copy, and saves nothing until you approve.

[![CI](https://github.com/SDP42/tech-foundry-outliers/actions/workflows/ci.yml/badge.svg)](https://github.com/SDP42/tech-foundry-outliers/actions)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-ff8a4c)](LICENSE)
![Node 22.14+](https://img.shields.io/badge/node-22.14%2B-3d5357)
![VS Code 1.95+](https://img.shields.io/badge/VS%20Code-1.95%2B-3d5357)

[Report (PDF)](https://drive.google.com/file/d/1hGaHAM65gwsl8x4cW_yAWdzN2iZc_Yhf/view?usp=sharing) · [Set up](#setup-from-a-clean-clone) · [Results](#results) · [Architecture](#architecture)

<img src="docs/images/map.gif" width="820" alt="3D map of the Flask project. Three files light up for one request: the code, its test and its documentation.">

<sub>One request, no files named. Cartograph finds the code, its test and its documentation among 173 files.</sub>

</div>

Cartograph is a VS Code extension. Its agent loop runs on [TrueForge](https://github.com/truefoundry/trueforge), TrueFoundry's open source agent engine. **Team Outliers** built it for the TrueFoundry Forge-a-thon (Techfest 2026-27, IIT Bombay).

## Contents

[The problem](#the-problem) · [What it does](#what-it-does) · [See it work](#see-it-work) · [Results](#results) · [Architecture](#architecture) · [Setup](#setup-from-a-clean-clone) · [Using it](#using-it) · [Models](#models) · [Security](#security-model) · [Limits](#known-limits) · [Team](#team)

## The problem

| Coding agents often… | Cartograph… |
| --- | --- |
| **Miss files.** The code changes, but its test and docs are forgotten. | Learns from git history which files change together, and brings them along. |
| **Hide what they read.** You cannot check what an answer is based on. | Shows every chosen file, the reason, and what was left out. |
| **Write first, ask later.** Half-finished edits land in your project. | Keeps edits in memory and tests them on a copy until you accept. |
| **Stop when the model stops.** One bad key or used-up quota ends the work. | Retries, then moves to the next model in your list. |

## What it does

| Feature | How it works |
| --- | --- |
| **Inline edit** | Select code, press `⌘⇧I` / `Ctrl+Shift+I` and describe the change. The proposal streams into VS Code's diff editor, and each part (a "hunk") has its own **Accept / Reject**. Related tests run on a shadow copy, and the result shows above the diff. |
| **Agent mode** | Type one request in the side panel. The agent searches, plans, edits and runs tests, then submits one set of changes for review. You do not need to name any files. |
| **Repo Atlas** | Ranks files using text search (BM25), symbol names, **git co-change** and test/doc pairing, then fits the best ones into a token budget. `@file` mentions always count. |
| **Context Ledger** | Lists every chosen file, the reason, its token cost, and the near misses. |
| **Review and undo** | Nothing is written until you apply. Accepted hunks are saved as one step, and **Undo** takes them all back. |
| **Streaming and stop** | Output streams live. **Esc** cancels the run and leaves nothing half-applied. |
| **Model Relay** | Retries with backoff, waits out per-minute limits, then falls back through your model list. |

## See it work

### Review in the editor

Each change has its own Accept and Reject, with the test result above them.

<img src="docs/images/editor-review.jpg" alt="Cartograph's proposed edit to Flask's helpers.py in the diff editor, old code on the left and new code on the right">

<img src="docs/images/review-buttons.jpg" width="760" alt="Close-up: Shadow tests 5 passed, Apply 2 of 2 hunks, Discard all, and Accept or Reject for each hunk">

### The Context Ledger

The orange tags are the useful part: `tests/test_cli.py` is included because it changed in 29% of the commits that changed `cli.py`.

<img src="docs/report/img/ledger.jpg" width="460" alt="Context Ledger listing five files with their reasons and token counts">

<sub>From the panel preview page, which replays a scripted run.</sub>

### From the command line

The same agent and tools also run without the editor. This is real output, shortened:

```console
$ node extension/dist/inline-smoke.js ../flask src/flask/helpers.py get_debug_flag "Treat the values 'off' and 'n' as false…"
[inline] selection src/flask/helpers.py:28-33 (get_debug_flag)
[inline] model google-gemini/gemini-2-5-flash
[inline] proposal in 5.6s (first streamed token at 3.1s), 2 hunk(s):
@@ line 33
-     return bool(val and val.lower() not in {"0", "false", "no"})
+     return bool(val and val.lower() not in {"0", "false", "no", "off", "n"})
```

### The website

[`site/`](site) has four pages, with a 3D digital twin of Flask built from the real Repo Atlas.

<img src="docs/images/landing.jpg" alt="Landing page: the headline The coding agent that shows its map, beside a 3D map">

| How it works | Results |
| --- | --- |
| <img src="docs/images/how-it-works.jpg" alt="How it works page with four stacked layers"> | <img src="docs/images/results.jpg" alt="Results page with times for the three tasks"> |

```bash
cd site && npm install && npm run dev -- --port 5180
```

## Results

The three Forge-a-thon tasks, recorded live on Flask 3.1.3 on 20 December 2026 with free Gemini models:

| Task | Request | Result | Time |
| --- | --- | --- | --- |
| **A: inline edit** | Treat "off" and "n" as false in one function | `FLASK_DEBUG=off` changed from `True` to `False` | 2.4 s to a proposal |
| **B: agent mode** | Add a `flask config` command, with no files named | Code, test and docs changed; 56 tests passed, 3 skipped; secret values hidden | 5 min 43 s |
| **C: broken model** | Repeat Task A with an invalid key on the main model | Moved to the backup model by itself; no files changed | 5.2 s to a proposal |

Most of Task B's time went on waiting for free-tier limits. The recorded runs accept changes automatically. We also clicked through Tasks A and B by hand in the editor on the same day, and Accept, Reject, Apply, Discard and Undo all worked.

The project has 54 unit tests of its own, which run on every push.

## Architecture

```mermaid
flowchart LR
  You([You]) -->|request| Ext
  subgraph VSCode["VS Code extension"]
    Ext["Panel and diff review"]
    Atlas["Repo Atlas<br/>files, symbols, git history"]
    Overlay["Overlay<br/>edits in memory"]
    Shadow["Shadow copy<br/>tests run here"]
    MCP["Editor MCP server<br/>11 tools on 127.0.0.1"]
  end
  Ext -->|session and turns| TF["TrueForge<br/>agent loop"]
  TF -->|tool calls| MCP
  MCP --> Atlas
  MCP --> Overlay
  MCP --> Shadow
  TF -->|model calls| Models["Your model list"]
  Overlay -->|only what you accept| Disk[("Your files")]
```

1. **Map.** On startup, the Repo Atlas indexes the files and up to 4,000 commits. Flask takes under half a second.
2. **Find.** `context_pack` returns the most relevant code within a token budget, with a reason for each item.
3. **Edit.** Edits go to an in-memory overlay, never straight to disk.
4. **Test.** Tests run on a shadow copy that includes the pending edits. If they fail, the output goes back to the agent.
5. **Review.** TrueForge pauses for approval, and you accept or reject each hunk.

<details>
<summary><b>The 11 tools the agent can use</b></summary>

| Tool | What it does |
| --- | --- |
| `context_pack` | Finds the most relevant code for a task |
| `read_file` | Reads a file, including pending edits |
| `search_code` | Searches by text, pattern or symbol |
| `find_symbol` | Finds where a symbol is defined and used |
| `co_changed_files` | Lists files that usually change with a given file |
| `list_dir` | Lists a folder |
| `declare_plan` | Shows you which files it will change, before editing |
| `propose_edit` | Stages an edit for review |
| `create_file` | Stages a new file for review |
| `run_command` | Runs a command in the shadow copy |
| `submit_changeset` | Sends all pending edits to you for review |

</details>

<details>
<summary><b>Project layout</b></summary>

```text
agent/               The two agent definitions loaded into TrueForge
extension/src/
  agent/             Agent mode: controller, command policy, checks
  atlas/             Repo Atlas: search, symbols, git history
  changeset/         Overlay, diffs, shadow copy, undo, secret rules
  inline/            Inline edit and its review
  mcp/               Editor MCP server and its 11 tools
  trueforge/         TrueForge client, setup and Model Relay
  views/             Side panel
site/                Website
video/               Scripts that build the demo video
docs/                Design notes, report and write-up
```

</details>

More detail: [problem](docs/01-PROBLEM.md) · [idea](docs/02-IDEA.md) · [architecture](docs/03-ARCHITECTURE.md) · [roadmap](docs/04-ROADMAP.md) · [feature map](docs/05-FEATURES.md) · [how we use TrueForge](docs/06-TRUEFORGE.md) · [challenge answers](docs/07-CHALLENGE-ANSWERS.md) · [write-up](docs/writeup/Cartograph-writeup.pdf)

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

### The basics

- **Inline edit:** select code, press `⌘⇧I`, describe the change, then Accept/Reject hunks in the diff (`⌘⇧↵` applies, `⌘⇧⌫` discards).
- **Agent mode:** open the Cartograph view in the activity bar and describe the change. Watch the Context Ledger, plan and tool calls stream in; when the agent submits, review each file's hunks and click **Apply accepted hunks**.
- **Stop:** `Esc` (or the Stop button). **Undo:** the Undo button in the "applied" message (also under the bell icon), or "Cartograph: Undo Last Applied Changeset".
- **TrueForge session:** the panel's "Session ↗" link opens the run in TrueForge's UI (turns, tool calls, tokens).

### Shortcuts

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Inline edit | `⌘⇧I` | `Ctrl+Shift+I` |
| Apply reviewed hunks | `⌘⇧↵` | `Ctrl+Shift+Enter` |
| Discard the proposal | `⌘⇧⌫` | `Ctrl+Shift+Backspace` |
| Stop the run | `Esc` | `Esc` |

### Settings

| Setting | Default | Use |
| --- | --- | --- |
| `cartograph.trueforgeUrl` | `http://localhost:8790` | Where TrueForge is running |
| `cartograph.configPath` | `cartograph.config.json` | Model settings file, relative to your project |
| `cartograph.contextBudgetTokens` | `4000` | Token budget for automatic context |
| `cartograph.pythonCommand` | `python3` | Python used for shadow tests, such as `.venv/bin/python` |

### If something goes wrong

| What you see | What to do |
| --- | --- |
| The panel cannot connect | Check that `./scripts/start-trueforge.sh` is still running, then run "Cartograph: Reconnect to TrueForge" |
| `429 quota exceeded` | Wait, or add another model to `chain`. Google's free limits are per Cloud project, so a second key in the same project does not help |
| Tests fail to load in Flask | Install `'pytest<9'` in Flask's `.venv` |
| Edits to Flask seem to have no effect | Install Flask with `pip install -e .`, as in step 4 |

## Agent definitions (loaded into TrueForge)

- [`agent/cartograph-agent.json`](agent/cartograph-agent.json): agent mode. Subagents on, deferred tool loading (7 core tools preloaded), compaction at 40k input tokens, approval-gated `submit_changeset` and `run_command`.
- [`agent/cartograph-inline.json`](agent/cartograph-inline.json): inline edit. Lean, no subagents, approval-gated `propose_edit`.

## Models

Any model TrueForge supports works, including a local one. Order them in `chain`: the first is the main model, and the rest are backups. [`cartograph.config.example.json`](cartograph.config.example.json) has examples for Gemini, Groq and Ollama.

| Problem | What the Model Relay does |
| --- | --- |
| Wrong key, server error, or no answer within 20 s | Retries once after about a second, then moves to the next model |
| Per-minute limit reached | Waits about 35 s and continues with the same model, up to twice |
| Limit reached in the middle of a task | Waits, then continues the same session with the edits made so far |
| A model has just failed | Skips it for 5 minutes |

Our recorded runs used Gemini 2.5 Flash, then Gemini 3.1 Flash-Lite. When we checked on 20 December 2026, Google answered `gemini-2.5-flash` requests with `gemini-3.5-flash-lite`. Earlier runs also used Groq models and a local `llama3.1:8b`. Everything ran on free tiers, so the cost was $0.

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

## Known limits

- Free models have per-minute limits, so long tasks can pause for several minutes.
- Python gets the most detailed map. Other languages get a simpler outline, and the automatic test check covers Python tests only.
- The project is copied for test runs, which is slow for very large projects.
- Search uses words, names and history. It does not yet match by meaning.

## Team

**Team Outliers** · TM-99579091C59 · Dwarkadas J. Sanghvi College of Engineering, Mumbai

| Member | Role | GitHub |
| --- | --- | --- |
| Jeevesh Bodhani | Team leader | [vizsh](https://github.com/vizsh) |
| Swayam Devendra Panchal | Member | [SDP42](https://github.com/SDP42) |
| Shreyas Kale | Member | [shreyascoder2006](https://github.com/shreyascoder2006) |
| Rishit Lahoti | Member | [Rishit1105](https://github.com/Rishit1105) |

## Starting point

Built from scratch (no fork). No upstream agent loop is used; the agent loop is TrueForge. Third-party code is used only as npm dependencies.

## License

MIT. See [LICENSE](LICENSE).
