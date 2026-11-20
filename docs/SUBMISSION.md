# Round 1 submission checklist

- **Form:** https://forms.gle/htyWGFJRBgsg3qmx6
- **Deadline:** 20 November 2026, 11:59 PM IST. Links must be public at the deadline.
- **Have ready:** registered Techfest **Team ID**.

| Deliverable | Requirement (PDF + portal) | Where | Status |
| --- | --- | --- | --- |
| Public GitHub repo | Agent loop strictly on TrueForge; README with clean-clone setup, how to start TrueForge and load the agent; example model config; licence; no secrets | `github.com/SDP42/tech-foundry-outliers` | Code ✅ · **make public** ⬜ |
| PDF write-up (1–3 pages) | 8 headings in order: Team · Starting point · Architecture on TrueForge · How context is selected · Model setup (models, where, cost, how to switch) · Scorecard (criterion → video timestamp → claim) · Tools used · Known limitations | `docs/writeup/writeup.html` → `Cartograph-writeup.pdf` | Draft ✅ (2 pages) · fill team + timestamps ⬜ |
| Demo video (≤ 4 min) | Tasks A, B, C in order, each verified on screen; TrueForge session shown in B; no cut between instruction and diff; public link (YouTube unlisted / Drive "anyone with link") | `video/` → `video/build/cartograph-demo.mp4` | Intro/outro/narration/editing ✅ · record 3 task clips ⬜ |

## Re-render the write-up PDF

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --no-pdf-header-footer --print-to-pdf=docs/writeup/Cartograph-writeup.pdf "file://$PWD/docs/writeup/writeup.html"
```

## Build the video

Record the clips following [video/RECORDING-GUIDE.md](../video/RECORDING-GUIDE.md), then:

```bash
python3 video/build.py
```

## Make the repo public

```bash
gh repo edit SDP42/tech-foundry-outliers --visibility public --accept-visibility-change-consequences
```
