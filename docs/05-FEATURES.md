# 05 · Feature map: every requirement covered, then the edge

Rule for building: **a Tier-1 item is never traded for a Tier-2/3 item.** Tier 1 is what the PDF demands; missing one costs points directly.

## Where the "backend" lives

The rules forbid any hosted backend, database or service beyond TrueForge in local mode. So our "backend" is two things:

1. **TrueForge** (local, SQLite): the agent loop, sessions, streaming, tool approvals, subagents, compaction.
2. **Services inside the extension** (Node, same process as VS Code's extension host): the editor MCP server, Repo Atlas indexer, overlay/changeset engine, shadow worktree runner, model relay. These are the real engineering, and they are what the judges score.

## Tier 1 · Every PDF requirement → our feature → status

### Eligibility gate (pass/fail)

| Requirement (PDF) | Our implementation | Status |
| --- | --- | --- |
| Extension is a TrueForge client: sessions + turns via HTTP API or TS SDK, renders streamed events | `trueforge/turnRunner.ts` (SDK) + `trueforge/rest.ts` (HTTP) | ✅ verified live with Ollama |
| Editor capabilities exposed as MCP tools; agent decides what to read/change | `mcp/server.ts` (11 tools) | ✅ TrueForge called `read_file` live |
| TrueForge local mode via `npx @truefoundry/trueforge@latest` | `scripts/start-trueforge.sh` | ✅ running locally |
| Model configured in TrueForge (catalog or OpenAI-compatible); extension never calls a provider | `bootstrap.ts` pushes providers into TrueForge settings | ✅ |
| Agent definition in the repo | `agent/*.json` | ✅ |
| Session for Task B shown in video | Flight Recorder "Open in TrueForge" link | ⬜ |
| No upstream agent loop; licence preserved; fork point declared | From scratch, MIT | ✅ |
| No API keys committed; example config | `.gitignore` + `cartograph.config.example.json` | ✅ |

### Five mandatory capabilities

| # | PDF wording (key phrases) | Full-marks anchor | Our feature | Status |
| --- | --- | --- | --- | --- |
| 1 | Select region, keybinding, plain-language instruction, **diff rendered in editor**, accept/reject; copy-paste chat doesn't count | per-hunk accept/reject (A1=10) | Inline controller: ⌘⇧I, scope lock, diff streams into VS Code's diff editor, CodeLens accept/reject per hunk, shadow-test badge | ✅ verified headless on Flask with Gemini 2.5 Flash: 6.2 s, 2 hunks (docstring + code), `FLASK_DEBUG=off` → `False` |
| 2 | Panel; single request drives TrueForge tool loop (read, search, write, **run terminal command**) until done/gives up; **≥3 files without naming them** | discovers & edits ≥3 unprompted (A2=10) | Agent panel + scouts + Atlas | 🟡 panel + Atlas done; needs shadow run_command |
| 3 | **@file and @symbol** mentions + **automatic retrieval**; use TrueForge context-engineering features | retrieval with **size budget**, strategy stated, **visible in Task B** (B1=15) | Atlas + context_pack + Context Ledger + `@` autocomplete in panel | ✅ Atlas ranks the 3 Task B files top-3 on Flask; Ledger in panel |
| 4 | Hunk-by-hunk with **visible preview**, accept/reject each; **no silent writes**; **applied change undoable** | per-hunk + working undo **shown on screen** (B2=10) | Changeset review: every file as a diff with per-hunk Accept/Reject, one-step apply, Undo | ✅ built (editor), verified headless |
| 5 | Tokens stream via TrueForge events; **interrupt mid-flight**; **editor never blocks**; cancelled run leaves workspace consistent | immediate cancel, consistent (A3=10) | Deltas → panel/inline; Esc → `sessions.cancel`; overlay discard | ✅ wired in panel and inline |
| — | Bring your own model; must work with whatever model TrueForge has; not one provider | organisers may re-run Task A with their model | Model chain config; small-model-friendly tools | 🟡 |
| — | Resilience (Task C): invalid key / unreachable endpoint | **automatic fallback to second model**, workspace unchanged (B3=10) | Model Relay + 429-aware waits + in-session continuation + empty-reply guard | ✅ exercised live (Gemini 429/503, Groq 400) |
| — | TrueForge depth | MCP tools + **approval drives diff review** + subagents / deferred tools / compaction / skills, **visible in session** (B4=10) | `submit_changeset` & inline `propose_edit` approval-gated; scouts; deferred tools; compaction at 40k | ✅ in agent defs, visible in sessions |

### Deliverables

| Deliverable | Must contain | Owner/Day |
| --- | --- | --- |
| Video ≤ 4 min | A → B → C in order, each verified on screen, TrueForge session shown in B, no cut between instruction and diff | Day 6 |
| Write-up PDF 1–3 pages | 8 headings in order; scorecard with **timestamps**; models + where + cost; honest limitations | Day 7 |
| Public repo | clean-clone README, how to start TrueForge + load agent, example config, LICENSE, no secrets | Day 7 (**make public!**) |

## Tier 2 · Differentiators (each one also feeds a scored criterion)

These are features we have not seen in Cline, Continue, Roo or Copilot. Each is small enough to ship this week and each produces something *visible on screen*.

| Feature | What it does | Why it's new | Scores in |
| --- | --- | --- | --- |
| **Verification gate** ✅ | Changed + paired tests run on a shadow copy when the agent submits; failures are returned to the agent before the user reviews | The reviewer never sees a changeset that breaks its own tests | B2, A2 |
| **Plan-drift guard** | The agent must `declare_plan` (files + symbols). Any hunk touching a file or symbol outside the plan is flagged amber "unplanned" in review | Directly answers "it rewrote a function I didn't ask it to touch" | B2, A2 |
| **Phantom-symbol guard** | Before review, every name a hunk introduces or calls is checked against the Atlas symbol table + Python builtins; unknown names get a red "phantom?" chip | Directly answers "it confidently edits a symbol that does not exist" | B2, B1 |
| **Baton-pass relay** | On fallback, the next model receives the original request **plus** the context pack and declared plan from the failed attempt, so it resumes instead of restarting | Other tools just retry; this keeps the work | B3 |
| **Shadow verification** ✅ | Paired tests (Atlas test↔source map) run automatically in a shadow copy before review; badge above the diff. Caught llama3.1's broken Task A proposal (5 failed) | Tests run on proposed code without touching disk | A2, B2 |
| **Blast-radius preview** | Review shows callers of every changed function (from the reference graph): "3 call sites, 2 covered by tests" | Shows impact before you accept | B2, B1 |
| **Review memory** | When you reject a hunk, an optional one-line reason is saved to `.cartograph/rules.md` and injected into future runs as house rules | The agent learns from your reviews, locally | B4 |
| **Budget dial** | Slider in the Ledger; drag it and watch items climb or fall down the granularity ladder live | Makes the retrieval strategy tangible on video | B1 |
| **Flight log export** | One click exports the run (plan, ledger, tool calls, decisions, metrics) as JSON + Markdown for the write-up | Evidence for judges; feeds the scorecard | C2 |

## Tier 3 · Stretch (only after everything above is green)

| Feature | Idea |
| --- | --- |
| Coverage heatmap per hunk | Run shadow tests under `coverage.py`; mark hunks no test executes |
| Time-travel checkpoints | Scrub a timeline of applied changesets and restore any point |
| Cost/latency race | Same inline request to two models side by side, keep the better diff |
| Voice instruction | Dictate inline instructions (VS Code speech API) |

## Build order (updates docs/04-ROADMAP.md)

1. Day 1: live loop (bootstrap, panel, streaming, cancel, a real tool call in the Sessions UI).
2. Day 2: inline edit end to end (Task A).
3. Day 3: Atlas + Ledger + @mentions + **budget dial**.
4. Day 4: changeset review + shadow worktree + undo + **plan-drift** + **phantom-symbol** guards.
5. Day 5: relay with **baton pass**, Flight Recorder, **blast radius**, **review memory**.
6. Day 6–7: hardening, video, write-up, flight-log export, make repo public.
