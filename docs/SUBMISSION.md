# Round 1 submission checklist

- **Form:** https://forms.gle/htyWGFJRBgsg3qmx6
- **Deadline:** 20 November 2026, 11:59 PM IST. Links must be public at the deadline.
- **Have ready:** registered Techfest **Team ID**.

| Deliverable | Requirement (PDF + portal) | Where | Status |
| --- | --- | --- | --- |
| Public GitHub repo | Agent loop strictly on TrueForge; README with clean-clone setup, how to start TrueForge and load the agent; example model config; licence; no secrets | `github.com/SDP42/tech-foundry-outliers` | ✅ public |
| PDF write-up (1–3 pages) | 8 headings in order: Team · Starting point · Architecture on TrueForge · How context is selected · Model setup (models, where, cost, how to switch) · Scorecard (criterion → video timestamp → claim) · Tools used · Known limitations | `docs/writeup/writeup.html` → `Cartograph-writeup.pdf` | ✅ 3 pages · fill colleges and video link ⬜ |
| Demo video (≤ 4 min) | Tasks A, B, C in order, each verified on screen; TrueForge session shown in B; no cut between instruction and diff; public link (YouTube unlisted / Drive "anyone with link") | `video/` → `video/build/cartograph.mp4` | Built from a live terminal run ✅ · editor clips ⬜ · upload ⬜ |

## Re-render the write-up PDF

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --no-pdf-header-footer --print-to-pdf=docs/writeup/Cartograph-writeup.pdf "file://$PWD/docs/writeup/writeup.html"
```

## Build the video

Record the three tasks live in a terminal (TrueForge running, clean Flask 3.1.3 checkout), record the narration, then build the video (2:26, one file):

```bash
python3 video/record_terminal.py ../flask
```

```bash
python3 video/narrate.py
```

```bash
python3 video/make_video.py
```

To use screen clips of the editor instead, follow [video/RECORDING-GUIDE.md](../video/RECORDING-GUIDE.md).
