# Recording guide: editor clips of Tasks A, B, C

The finished demo videos come from a live terminal run (`record_terminal.py`, then `make_video.py`). This guide is for the version with screen clips of the editor.

The final video is assembled by `python3 video/build.py`. It adds the narrated intro/outro slides, task title cards, voiceover, captions and crossfades. **You only record three screen clips** and drop them into `video/recordings/` as `taskA.mov`, `taskB.mov`, `taskC.mov`.

## PDF rules this follows

- Max **4 minutes** total, Tasks **A → B → C in order**, each followed by its on-screen verification.
- **Show the TrueForge session during Task B.**
- You may cut model waiting time, but **never cut between giving an instruction and the diff appearing.**

## Before recording (once)

1. Start TrueForge: `./scripts/start-trueforge.sh`
2. Reset Flask: `git -C ~/forgeathon-work/flask checkout -- . && git -C ~/forgeathon-work/flask clean -fd`
3. Open Flask in VS Code with Cartograph: `code --extensionDevelopmentPath="$PWD/extension" ~/forgeathon-work/flask`
4. Make the window 1920×1080 (or full screen), font size ~16, dark theme, close unrelated panels. Open the integrated terminal (`` ⌃` ``).
5. Record with **⌘⇧5 → Record Selected Portion** (or QuickTime → New Screen Recording). One clip per task.

## Task A, inline edit (target 60–75 s after cuts) → `taskA.mov`

1. Open `src/flask/helpers.py`, select the whole `get_debug_flag` function.
2. Press **⌘⇧I**, type exactly:
   `Treat the values 'off' and 'n' as false as well, case-insensitively, and update the docstring to list every value that is treated as false.`
   then Enter. **Keep recording continuously until the diff appears.**
3. Show the diff: the "Shadow tests: … passed" badge, then click **✓ Accept** on each hunk, then **Apply**.
4. In the terminal run (on screen):
   `FLASK_DEBUG=off .venv/bin/python -c "from flask.helpers import get_debug_flag; print(get_debug_flag())"` → **False**

## Task B, agent mode (target 80–95 s after cuts) → `taskB.mov`

1. Reset helpers.py first if you want a clean diff (`git checkout src/flask/helpers.py`), or keep Task A's change; both are fine.
2. Open the Cartograph panel (activity bar). Paste exactly:
   `Add a new built-in CLI command flask config that prints the loaded application's configuration as JSON, masking the values of any key containing SECRET, PASSWORD, TOKEN or KEY as "***". It must appear in flask --help, be covered by a test, and be documented alongside the other built-in commands.`
3. Let it run: **pause on the Context Ledger** (2–3 s) so the reasons are readable, then the plan checklist and tool calls.
4. When the review opens: show each file's diff briefly, accept hunks, click **Apply accepted hunks**.
5. Click **Session ↗** in the panel: show the TrueForge session (turns and tool calls) for ~5 s.
6. Terminal, on screen:
   - `.venv/bin/python -m pytest tests/test_cli.py -q` → passing
   - `cd examples/tutorial && FLASK_APP=flaskr ../../.venv/bin/flask config` → masked JSON (`"SECRET_KEY": "***"`)
   - `git diff --stat` → at least 3 files

## Task C, resilience (target 30–40 s after cuts) → `taskC.mov`

1. Reset helpers.py: `git checkout src/flask/helpers.py`
2. Put an invalid key on the first model in `~/.cartograph/config.json` (or the workspace config), then run **Cartograph: Reconnect** from the command palette.
3. Repeat Task A exactly. Show the warning toast ("… failed … Switched to … automatically"), the diff arriving, Accept/Apply.
4. Terminal: `git status` shows only `helpers.py` modified, nothing half-applied. (Or press **Esc** mid-generation and show `git status` clean.)
5. Restore the valid key afterwards.

## Cutting waits (optional)

If a clip is long, list the parts to **keep** in `video/recordings/edits.json` (seconds):

```json
{ "taskB": { "keep": [[0, 22.5], [61, 118]] } }
```

Then build:

```bash
python3 video/build.py
```

Output: `video/build/cartograph-demo.mp4`. The script prints the total length and warns above 4:00. Upload it to YouTube (Unlisted) or Google Drive ("anyone with the link can view").
