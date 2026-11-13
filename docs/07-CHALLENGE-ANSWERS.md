# 07 · Our answer to the challenge question

> *"How would you build an editor-native coding agent on TrueForge that finds the right code in a repository larger than any model's context window, makes a multi-file change the user never had to spell out file by file, shows every change for review before it touches disk, and keeps working when the model behind it fails?"*

The question has four parts. Each has one design decision at its centre.

---

## 1 · "Finds the right code in a repository larger than any model's context window"

**Decision: retrieval is a tool the agent calls with a budget, and every choice is explained.**

Flask 3.1.3 is 17,019 lines of Python (measured), roughly 170k tokens; most models get 32k–128k, and small local models far less. So the agent never sees "the repo"; it sees a **context pack**.

- **Repo Atlas** (built in-editor, offline, any model): a symbol table (every `def`/`class` with signature and docstring), an import graph, BM25 over symbol-sized chunks, **git co-change** (which files are committed together), and test↔source and doc↔code pairing.
- The signals are fused with Reciprocal Rank Fusion. Each candidate keeps the reasons it was picked.
- `context_pack(query, budget_tokens)` fills the budget with a **granularity ladder**: the top hits get full symbol bodies, the next get signature + docstring, the rest a one-line path stub. Awareness of 40 files costs the tokens of 5.
- The **Context Ledger** shows the user every item, its reason, its token cost, and the near misses left out.
- TrueForge's **compaction** and **large-tool-response offloading** keep long runs inside the window; **deferred tool loading** keeps rarely used tool schemas out of it.

## 2 · "Makes a multi-file change the user never had to spell out file by file"

**Decision: the files a human edits together are the files the agent should find.**

- Git co-change answers "what else changes when `cli.py` changes?" with data instead of guesses: across 179 commits of Flask history (renames followed), `tests/test_cli.py` co-changes with `cli.py` 27% of the time (rank 2) and `docs/cli.rst` 11% (rank 4).
- The agent must `declare_plan` (file + reason) before editing; the plan is a live checklist in the panel.
- **Scout subagents** (TrueForge dynamic subagents) explore in parallel ("where are built-in commands registered?", "where are they tested?", "where are they documented?") and return only paths and line ranges, keeping the main context clean.
- Edits are **anchored** (exact existing text must match once). A miss returns the nearest real lines, so the model corrects itself instead of inventing code.

## 3 · "Shows every change for review before it touches disk"

**Decision: the agent never has a write path to disk.**

- `propose_edit` / `create_file` write into an in-memory **overlay**. Agent reads go through it, so multi-step edits stay coherent.
- `run_command` runs in a **shadow copy** of the workspace with the overlay applied, so tests run against the proposed change without touching real files.
- `submit_changeset` is gated by **TrueForge tool approval**. The approval pause opens the review: per file, per hunk, accept or reject. Decisions return to the agent as the tool result.
- Accepted hunks apply as **one `WorkspaceEdit`**: all or nothing, one undo step, plus a checkpoint for "Undo changeset" after save.
- **Cancel** is `sessions.cancel()` plus dropping the overlay. Nothing was on disk, so nothing is half-applied.

## 4 · "Keeps working when the model behind it fails"

**Decision: model failure is a routing problem, solved outside the model.**

- TrueForge runs one model per agent, so Cartograph adds a **Model Relay** over an ordered chain from `cartograph.config.json`.
- Failure is detected three ways: `turn.done{status:error}`, connection/HTTP errors, and a **first-response watchdog**.
- One retry with jittered backoff, then the same request runs on the next model as an inline-spec session. A **circuit breaker** skips a dead model for five minutes.
- Because writes live in the overlay, a failed attempt leaves nothing behind: `git status` stays clean.
- If every model fails, the user gets one plain message, never a stack trace, and the editor never blocks.

---

## Why this is the right shape

The PDF says the contest is decided by two things: **what the model sees** and **a safe, fast editor experience**. Parts 1–2 are the first; parts 3–4 are the second. TrueForge provides the loop, streaming, approvals, subagents and compaction; Cartograph adds retrieval, review, transactionality and failover around it, and shows each of them on screen.
