# 02 · The idea: **Cartograph**

> *Maps your repo before it touches it. Shows its work. Never writes without you.*

## Why another coding agent?

The problem statement opens with three complaints every engineer has about AI coding tools. Cartograph is designed as a direct answer to each — and the judging criteria reward exactly these answers.

| The complaint | Root cause | Cartograph's answer |
| --- | --- | --- |
| "It loses track of the file you care about" | Context is assembled blindly; the agent can't say what it saw | **Context Ledger** — every byte in the model's view is listed with *why* it is there and what it cost |
| "It rewrites a function you did not ask it to touch" | Edits are whole-file rewrites with no scope | **Anchored edits** — edits are bound to a symbol or exact text; inline edits are *scope-locked* to the selection |
| "It confidently edits a symbol that does not exist" | Writes aren't validated against the real code | Every edit is validated against the **live overlay**; a miss returns the nearest real symbols so the model self-corrects |

## The five pillars

### 1 · Repo Atlas — *find the right code in a repo bigger than the window*

A local, incremental index built when the workspace opens (flask: ~17k LOC, indexes in seconds). No hosted service, no embeddings API — works fully offline and with any model.

Signals, fused with **Reciprocal Rank Fusion**:

| Signal | What it catches | Example for Task B |
| --- | --- | --- |
| Symbol table (defs, signatures, docstrings) | "where is X defined" | `FlaskGroup`, `routes_command`, `shell_command` |
| Reference / import graph | callers & callees of a hit | `cli.py` ↔ `app.py` |
| BM25 over symbol-level chunks | lexical intent ("CLI command", "config") | `cli.py`, `config.py` |
| **Git co-change** (files committed together) | the *hidden* edit set | `cli.py` ⇄ `tests/test_cli.py` ⇄ `docs/cli.rst` |
| Test ↔ source pairing | where the test goes | `tests/test_cli.py` |
| Docs ↔ code pairing (symbol names in `.rst/.md`) | where docs go | `docs/cli.rst` |

Git co-change is the secret weapon: the files a human always edits *together* are exactly the files the user "never had to name".

**Context Packs.** The agent calls `context_pack(query, budget_tokens)`. The packer solves a greedy knapsack over a **granularity ladder** — full symbol body → signature + docstring → one-line path stub — so a 6k-token budget can still *mention* 40 files while showing the 5 that matter in full. Every item carries reason chips and a token cost.

### 2 · Context Ledger — *make the retrieval visible* (B1: 15 pts)

A live panel showing what the model is looking at: items, reason chips (`@mention` · `co-change 0.82` · `test-pair` · `symbol-graph` · `bm25`), token cost vs. a budget bar, and — uniquely — **what was left out** (near misses). This is what turns "automatic retrieval" (10 pts) into "visibly at work in Task B, shows which files it chose and why" (15 pts).

### 3 · Shadow Changeset — *every change reviewed before it touches disk*

- All agent writes (`propose_edit`, `create_file`) go into an **in-memory overlay**, never to disk. Agent reads see the overlay, so multi-step edits stay coherent.
- `run_command` executes in a **shadow worktree** — a temp copy of the repo with the overlay applied — so the agent can run `pytest` against its own change **without touching your files**. Review cards show a "✓ verified in shadow" badge.
- When done, the agent calls `submit_changeset`, which is **gated by TrueForge tool approval**. The approval pause opens our review UI: file tree → hunks → per-hunk accept/reject with live preview. Decisions go back to the agent as the tool result, so it can react to a rejection.
- Accepting applies **one atomic `WorkspaceEdit`** (one undo step) and records a checkpoint → **"Undo changeset"** works even after save.
- **Cancel** = `sessions.cancel()` + drop the overlay. Nothing was on disk, so there is nothing half-applied. (A3, B2, B3 all fall out of this one design decision.)

### 4 · Model Relay — *keep working when the model fails* (B3: 10 pts)

TrueForge has no model fallback, so we build it on top: an ordered chain of models from `cartograph.config.json` (e.g. `openai/gpt-…` → `groq/llama-…` → `ollama/qwen…`).

- Failure detection: `turn.done{status:error}`, HTTP/connect errors, and a **first-token watchdog** (no event within N s).
- Retry with jittered backoff once, then **relay**: re-run the same instruction + same context pack on the next model in a fresh session. The overlay of the failed attempt is discarded — workspace untouched.
- A **circuit breaker** marks dead models for a few minutes so the next request goes straight to a healthy one.
- UI: status-bar chip and a toast — *"primary unreachable → relayed to fallback in 1.4 s"*. Chain exhausted → one clear, actionable message. Never a stack trace.

### 5 · Flight Recorder — *show the harness at work* (B4 + C1)

Timeline of the turn's events in swim-lanes (main thread + each scout subagent): tool calls, approvals, compaction, tokens & cost from TrueForge `metrics`, plus an **"Open in TrueForge"** link to the session for the video.

## Two modes

**Inline (Task A)** — `Cmd/Ctrl+I` on a selection → instruction box → the extension pre-assembles a tight pack (selection, enclosing symbol, its callers, related tests) → a lean `cartograph-inline` agent (no subagents, read tools + scope-locked `propose_edit`) → the new code **streams in as a ghost diff** from tool-call argument deltas → per-hunk ✓/✗ CodeLens. Built to finish in one model call so it is fast with any model, including whatever the organisers pick live.

**Agent (Task B)** — sidebar panel. `cartograph-agent` declares a plan (`declare_plan` → live checklist), sends **scout subagents** in parallel (impl / tests / docs), builds a changeset in the overlay, verifies it in the shadow worktree, then submits it for review.

## TrueForge depth (B4: 10 pts)

| Feature | How we use it | Visible where |
| --- | --- | --- |
| MCP tools | Editor capabilities as a local streamable-HTTP MCP server `cartograph-editor` | Session tool calls |
| Tool approval | `submit_changeset` gated by name → drives the hunk review | `tool.approval_required` in session |
| **Subagents** | Parallel scouts explore impl / tests / docs; only conclusions return to main | `thread.created` lanes |
| **Deferred tool loading** | Only 5 core tools preloaded; graph/git/diagnostics tools discovered on demand | Lean `tool_definitions` token breakdown |
| **Compaction** | Explicit trigger tuned to the model's window for long runs | Session events |

## What makes us different from Cline / Continue / Roo

| | Typical agent | Cartograph |
| --- | --- | --- |
| Context | Opaque | Ledger with reasons, costs, near-misses |
| Retrieval | Embeddings or grep | Symbol graph + BM25 + **git co-change** + test/doc pairing, budgeted ladder |
| Writes | Straight to disk, approve-per-file | Overlay; tests run in shadow; one atomic, undoable apply |
| Model failure | Error toast | Automatic relay to next model, circuit breaker |
| Edit targeting | Whole-file or fuzzy diff | Anchored to symbol / exact text, scope-locked inline |
