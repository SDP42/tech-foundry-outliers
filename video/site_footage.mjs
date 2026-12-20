// Films the website frame by frame. Page time is stepped by hand, so every frame is exact however slow the capture is.
// node video/site_footage.mjs <scene.json> <out.mp4>    scene: { id, seconds, captions: [{ from, to, text }] }
import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { default: puppeteer } = await import(process.env.PUPPETEER ?? 'puppeteer-core');

const scene = JSON.parse(readFileSync(process.argv[2])), out = process.argv[3], FPS = 30, W = 1920, H = 1080;
const url = { layers: '/how' }[scene.id] ?? '/';
const profile = mkdtempSync(join(tmpdir(), 'film-'));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', userDataDir: profile, args: ['--hide-scrollbars', '--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: W / 1.2, height: H / 1.2, deviceScaleFactor: 1.2 });
await page.evaluateOnNewDocument(() => {
  let now = 0, id = 0, queue = new Map(); const real = performance.now.bind(performance);
  performance.now = () => now;
  window.requestAnimationFrame = f => (queue.set(++id, f), id); window.cancelAnimationFrame = i => queue.delete(i);
  const seen = new WeakMap();
  window.__step = ms => {
    now += ms; const run = queue; queue = new Map(); for (const f of run.values()) f(now);
    for (const a of document.getAnimations()) if (a.timeline instanceof DocumentTimeline) {
      const t = (seen.get(a) ?? 0) + ms; seen.set(a, t); a.pause(); const end = a.effect.getComputedTiming().endTime; t >= end ? a.finish() : (a.currentTime = t);
    }
  };
});
await page.goto((process.env.SITE ?? 'http://localhost:5180') + '/#' + url, { waitUntil: 'networkidle0' });
await page.addStyleTag({ content: `html{scroll-behavior:auto!important} .nav nav,.tip,.twin-tools,.find,.hero .cta{display:none!important} .twin-head{visibility:hidden} .nav{border:0!important;background:transparent!important}
  .problems article{animation:none!important;transition:opacity .4s} .stage{height:100vh!important}
  #cap{position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:99;max-width:1180px;width:max-content;padding:12px 26px;border-radius:8px;background:rgba(10,16,18,.88);color:#fff;font:500 27px/1.4 system-ui;text-align:center}
  #end{position:fixed;inset:0;z-index:50;display:grid;place-content:center;text-align:center;background:rgba(16,25,27,.8)} #end b{font:600 92px/1.1 var(--serif)} #end span{font-size:27px;color:var(--muted);margin-top:18px}` });

// The camera work of each scene, as a function of progress u (0..1) and seconds t.
await page.evaluate((id, caps, secs) => {
  const $ = s => document.querySelector(s), all = s => [...document.querySelectorAll(s)], clamp = v => Math.min(1, Math.max(0, v)), smooth = v => { v = clamp(v); return v * v * (3 - 2 * v); };
  const top = el => el.getBoundingClientRect().top + scrollY, center = el => top(el) + el.offsetHeight / 2 - innerHeight / 2;
  const cap = document.createElement('div'); cap.id = 'cap'; document.body.append(cap);
  const at = i => caps[i]?.from ?? secs, done = new Set(), once = (k, t, when, f) => { if (t >= when && !done.has(k)) { done.add(k); f(); } };
  const films = {
    hero: () => scrollTo(0, 0),
    problem: t => {
      scrollTo(0, top($('.problems').parentElement) - 30);
      all('.problems article').forEach((a, i) => { const next = i === 3 ? Infinity : at(i + 2); a.style.opacity = t < at(1) || (t >= at(i + 1) && t < next) ? 1 : .28; });
    },
    solution: t => { // scenes 1 to 4, each reached as its sentence begins
      const ys = all('.scene').map(center), starts = [0, 0, at(1), at(2), at(3)]; let y = ys[0];
      for (let i = 1; i < 5; i++) y += (ys[i] - ys[i - 1]) * smooth((t - starts[i] + (i > 1 ? .9 : 0)) / 2.2);
      scrollTo(0, y);
    },
    twin: t => { scrollTo(0, top($('.twin-stage')) - 50); once('ask', t, at(1), () => all('.asks button')[0].click()); once('file', t, at(2), () => all('.twin-info li button').find(b => b.textContent === 'src/flask/cli.py').click()); once('back', t, at(3) + 2.5, () => all('.asks button')[2].click()); },
    layers: t => { scrollTo(0, 0); once('tools', t, at(0) + 2, () => all('.layer-list button')[1].click()); once('forge', t, at(1), () => all('.layer-list button')[2].click()); once('models', t, at(2), () => all('.layer-list button')[3].click()); },
    outro: () => { scrollTo(0, 0); $('.hero > div').style.visibility = 'hidden'; if (!$('#end')) { const e = document.createElement('div'); e.id = 'end'; e.innerHTML = '<b>Cartograph</b><span>Team Outliers · TM-99579091C59</span><span>github.com/SDP42/tech-foundry-outliers</span>'; document.body.append(e); } },
  };
  window.__film = t => { films[id](t); const c = caps.find(c => t >= c.from - .05 && t < c.to + .25); cap.textContent = c?.text ?? ''; cap.style.display = c ? '' : 'none'; };
}, scene.id, scene.captions, scene.seconds);

const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(FPS), '-i', '-', '-vf', `scale=${W}:${H}:out_range=tv,format=yuv420p`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', out], { stdio: ['pipe', 'inherit', 'inherit'] });
const tick = (ms, t) => page.evaluate((ms, t) => { __film(t); __step(ms); return new Promise(r => setTimeout(r, 0)); }, ms, t);
// Let the 3D code load and settle before the first frame. The hero starts with the land rising, so it only waits for the module.
await page.waitForFunction(() => document.querySelectorAll('canvas').length > 0); await new Promise(r => setTimeout(r, 1500));
for (let i = 0; i < ({ hero: 4, solution: 90 }[scene.id] ?? 75); i++) await tick(1000 / FPS, 0);
const frames = Math.round(scene.seconds * FPS);
for (let n = 0; n < frames; n++) {
  await tick(1000 / FPS, n / FPS);
  const jpg = await page.screenshot({ type: 'jpeg', quality: 93, optimizeForSpeed: true });
  if (!ff.stdin.write(jpg)) await new Promise(r => ff.stdin.once('drain', r));
}
ff.stdin.end();
const code = await new Promise(r => ff.on('close', r));
await browser.close(); rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
process.exit(code);
