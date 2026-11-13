# 01 · Problem, decoded

TrueFoundry Forge-a-thon · Techfest 2026-27 · Round 1 deadline **20 Nov 2026, 23:59 IST**.

## The ask in one line

Ship a **VS Code extension** whose coding agent runs its loop on **TrueForge** (TrueFoundry's open-source agent harness). Given a real repo it must read code, plan, edit several files, and present every edit for review *inside the editor*.

## The challenge question (our north star)

> Build an editor-native agent on TrueForge that
> 1. **finds the right code** in a repo bigger than any context window,
> 2. makes a **multi-file change the user never spelled out** file by file,
> 3. **shows every change for review before it touches disk**, and
> 4. **keeps working when the model behind it fails**.

Each of these four maps 1:1 to a pillar of our design (see `02-IDEA.md`).

## What TrueForge gives us (so we don't rebuild it)

| TrueForge feature | What it means for us |
| --- | --- |
| Agent → Session → Turn → Event → Delta | Extension creates sessions/turns via `@truefoundry/trueforge-sdk`; renders SSE events |
| `model.message.delta` | Token streaming into the panel and inline editor |
| `sessions.cancel()` | Immediate cancel; stream closes with `turn.done{status:cancelled}` |
| Remote MCP servers | **The editor exposes its capabilities as an MCP server** (read, search, propose edit, run command) |
| `require_approval_for_tools` → `tool.approval_required` → `user.tool_approval` | **Approval pause drives our diff review UI** |
| Subagents (`thread.created/done`) | Parallel "scout" agents that explore the repo and return only conclusions |
| Deferred tool loading / `preload_tools` | Keep only core tools hot; rest discovered on demand |
| Compaction, large-tool-response offloading | Long agent runs stay inside the window |
| Model catalog + `custom` OpenAI-compatible providers | Bring-your-own-model; we never call a provider directly |
| Sessions UI (`localhost:8790`) | Judges see turns + tool calls for Task B |

**Not** provided by TrueForge (we must build): automatic model **fallback**, repo **indexing/retrieval**, the **diff/hunk UX**, the **inline edit** UX, and **workspace transactionality**.

### Gotchas found while reading the TrueForge source

- **SSRF guard blocks loopback by default** (`ssrfGuard.ts` denies `127.0.0.0/8`, `.localhost`). Our editor MCP server listens on localhost, so TrueForge must be started with
  `OUTBOUND_URL_ALLOWED_HOSTS='["127.0.0.1","localhost"]'` (same for a local Ollama/vLLM model).
- MCP servers are referenced **by name**; they must be registered first (`POST /api/v1/settings/mcp-servers`, manifest `type: remote`). The extension does this itself on activation.
- `require_approval_for_tools` defaults to `@write/@destructive` labels — we gate our write tools **by name** to be explicit.
- Only one active turn per session: a new message cancels the running one.
- Default SDK timeout is 60 s — must raise for long SSE turns.

## Five mandatory capabilities

| # | Capability | Minimum bar | Our target |
| --- | --- | --- | --- |
| 1 | Inline edit | select → keybinding → instruction → diff in editor, accept/reject | Per-hunk accept/reject via CodeLens + inline ghost diff, streaming |
| 2 | Agent mode | tool loop until done; ≥3 files edited, **none named** | Scout subagents discover files; edits staged as a changeset |
| 3 | Context assembly | `@file`, `@symbol` + automatic retrieval | Repo Atlas: symbol graph + BM25 + test/doc pairing, **budgeted context packs with reasons** |
| 4 | Diff review | hunk-by-hunk with preview, no silent writes, undo | Changeset review tree, per-hunk, atomic apply, one-click undo of the whole changeset |
| 5 | Streaming & cancel | tokens stream, interruptible, no half-applied edits | Overlay = nothing hits disk until accept ⇒ cancel is trivially consistent |

**Out of scope** (time sink, zero points): tab completion/FIM, training/hosting models, hosted backend/DB beyond TrueForge local mode, auth, Marketplace publishing.

## The three fixed tasks (pallets/flask @ 3.1.3, commit 22d92470, ~17k LOC)

| Task | Instruction (verbatim, do not change) | On-screen proof |
| --- | --- | --- |
| **A. Inline edit** | Open `src/flask/helpers.py`, select `get_debug_flag`, instruct: *"Treat the values 'off' and 'n' as false as well, case-insensitively, and update the docstring to list every value that is treated as false."* Review & accept. | `FLASK_DEBUG=off python -c "from flask.helpers import get_debug_flag; print(get_debug_flag())"` → `False` |
| **B. Agent mode** | No files mentioned: *"Add a new built-in CLI command flask config that prints the loaded application's configuration as JSON, masking the values of any key containing SECRET, PASSWORD, TOKEN or KEY as "\*\*\*". It must appear in flask --help, be covered by a test, and be documented alongside the other built-in commands."* Review hunks, accept, **show the TrueForge session**. | `pytest tests/test_cli.py -q` passes; run `flask config` on an app → masked JSON; diff touches ≥3 files |
| **C. Resilience** | Configure TrueForge with an unreachable endpoint or invalid key, repeat Task A. | Editor responsive, clear message **or a second model takes over automatically**, `git status` clean |

Expected files for Task B: `src/flask/cli.py` (command + registration), `tests/test_cli.py` (test), `docs/cli.rst` (docs) — possibly `CHANGES.rst`.

## Scoring (100) and where each point comes from

| Criterion | Pts | Anchor we must hit for full marks | How we hit it |
| --- | --- | --- | --- |
| A1 Inline edit | 10 | diff rendered, **per-hunk** accept/reject | CodeLens per hunk + decorations |
| A2 Agent mode | 10 | discovers & edits **≥3 files unprompted** | Scouts + Atlas |
| A3 Streaming & cancel | 10 | cancel immediate, workspace consistent | Overlay + `sessions.cancel` |
| B1 Context assembly | **15** | retrieval **with size budget**, strategy stated, **visibly at work in Task B (shows which files and why)** | Context Ledger panel |
| B2 Diff safety | 10 | per-hunk review + **working undo shown on screen** | Changeset undo |
| B3 Resilience | 10 | **automatic fallback to a 2nd configured model**, workspace unchanged | Model Relay |
| B4 TrueForge depth | 10 | MCP tools + **approval drives diff review** + a context-engineering feature (subagents / deferred tools / Code Mode / compaction) or skills, **explained & visible in session** | Subagent scouts + deferred tools + compaction + approval-gated `submit_changeset` |
| C1 Video | 10 | all 3 tasks complete, legible, verified on screen, ≤4 min, in order A→B→C | Scripted rehearsal |
| C2 Write-up | 15 | architecture, context strategy, model setup, trade-offs **+ accurate timestamped scorecard + honest limitations** | `docs/WRITEUP.md` → PDF |

Judges score **behaviour, not model cleverness** — a free/local model that shows every behaviour scores the same. Organisers may re-run **Task A live with a model of their choice** → we must be model-agnostic (no provider-specific tricks, robust tool-call parsing, small-model friendly prompts).

## Eligibility gate (pass/fail)

- Extension is a **client of a TrueForge agent** (HTTP API / TS SDK) — never calls a model provider directly.
- Editor capabilities exposed as **MCP tools**, so the *agent* decides what to read/change.
- TrueForge in **local mode** (`npx @truefoundry/trueforge@latest`).
- Repo contains the **agent definition** we used.
- No upstream agent loop kept; fork point declared if forked; upstream licence preserved.

## Deliverables

1. **Demo video** ≤ 4 min (A, B, C in order, each verified; TrueForge session shown in B; no cut between instruction and diff appearing).
2. **Write-up PDF** 1–3 pages, eight headings in order: Team · Starting point · Architecture on TrueForge · How context is selected · Model setup · Scorecard · Tools used · Known limitations.
3. **Public GitHub repo** — README with clean-clone setup, how to start TrueForge & load the agent, example model config, licence, no secrets.

> ⚠️ The repo is currently **private** — it must be made public before the deadline or it is not scored.
