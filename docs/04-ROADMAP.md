# 04 · Roadmap to Round 1 (deadline 20 Nov 2026, 23:59 IST)

Ordered by points per hour. Demo-critical paths first; polish last.

| Day | Date | Goal | Done when |
| --- | --- | --- | --- |
| 0 | Thu 13 Nov | ✅ Problem decoded, idea, architecture, agent defs, extension + MCP + TrueForge client scaffold, landing page | Pushed |
| 1 | Fri 14 Nov | **End-to-end loop live**: TrueForge local + model configured, MCP registered, agent panel streams a turn, cancel works | Tool calls visible in TrueForge Sessions UI |
| 2 | Sat 15 Nov | **Inline edit (Task A)**: ⌘⇧I input, scope-lock, streaming ghost diff, per-hunk CodeLens accept/reject, undo | Task A verify command prints `False` |
| 3 | Sun 16 Nov | **Repo Atlas + context_pack + Ledger UI** (symbols, BM25, git co-change, test/doc pairing, budget ladder) | Ledger shows `cli.py`, `test_cli.py`, `cli.rst` with reasons |
| 4 | Mon 17 Nov | **Changeset review + shadow worktree (Task B)**: submit_changeset approval → hunk review, atomic apply, undo; run_command in shadow | `pytest tests/test_cli.py -q` passes after accepting |
| 5 | Tue 18 Nov | **Model Relay (Task C)** in both modes + Flight Recorder + plan checklist; test with 2–3 different models incl. a small/local one | Invalid primary key → fallback runs Task A; `git status` clean |
| 6 | Wed 19 Nov | Hardening: weak-model tool-call robustness, edge cases, rehearse A→B→C ×5, record video ≤ 4 min | Clean take recorded |
| 7 | Thu 20 Nov | Write-up PDF (8 headings, timestamped scorecard), README clean-clone test, **make repo public**, submit links | Submitted before 23:59 IST |

## Risks & mitigations

| Risk | Mitigation |
| --- | --- |
| Weak/organiser-chosen model mis-formats tool calls | Few, simple tools; `old_text`/`new_text` edit format; inline mode pre-assembles context so one call suffices |
| TrueForge SSRF guard blocks the localhost MCP server | `scripts/start-trueforge.sh` allow-lists loopback |
| Agent touches > or < 3 files in Task B | `declare_plan` + co-change signals; rehearse; rejectable hunks |
| Long turns hit SDK timeout | Client timeout raised to 900 s; resume-from-last-event on disconnect |
| Video over 4 min | Cut only model wait time; pre-warmed index; scripted narration |
