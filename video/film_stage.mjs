// Renders the 3D stage to video or stills. Each worker draws its own range of frames, because a frame depends only on its time.
// node film_stage.mjs film <film.json> <out.mp4> [workers]     node film_stage.mjs stills <film.json> <folder> <t> <t> ...
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { default: puppeteer } = await import(process.env.PUPPETEER ?? 'puppeteer-core');
const here = import.meta.dirname, build = join(here, 'build', 'stage'), [mode, spec, out, ...rest] = process.argv.slice(2), film = JSON.parse(readFileSync(spec)), FPS = 30;
cpSync(join(here, 'stage', 'index.html'), join(build, 'index.html'));
async function open() {
  const profile = mkdtempSync(join(tmpdir(), 'film-')), browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', userDataDir: profile, args: ['--hide-scrollbars', '--use-angle=metal', '--enable-gpu', '--allow-file-access-from-files'] });
  const page = await browser.newPage(); let bad; page.on('pageerror', e => { bad ??= e; }); page.on('console', m => m.type() === 'error' && console.error(m.text()));
  await page.setViewport({ width: 1920, height: 1080 }); await page.goto('file://' + join(build, 'index.html')); await page.evaluate(f => __load(f), film);
  return { page, shot: async t => { await page.evaluate(t => __frame(t), t); if (bad) throw bad; return page.screenshot({ type: 'jpeg', quality: 94, optimizeForSpeed: true }); }, close: async () => { await browser.close(); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } };
}
if (mode === 'stills') { const p = await open(); let n = 0; for (const t of rest) writeFileSync(join(out, `s${String(n++).padStart(2, '0')}.jpg`), await p.shot(+t)); await p.close(); }
else {
  const total = Math.round(film.length * FPS), N = +(rest[0] ?? 3), files = [], run = (...a) => new Promise((ok, no) => spawn('ffmpeg', ['-loglevel', 'error', '-y', ...a], { stdio: 'inherit' }).on('close', c => c ? no(Error('ffmpeg failed')) : ok()));
  await Promise.all(Array.from({ length: N }, async (_, k) => {
    const a = Math.round(total * k / N), b = Math.round(total * (k + 1) / N), file = out.replace('.mp4', `-${k}.mp4`), p = await open(); files[k] = file;
    const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(FPS), '-i', '-', '-vf', 'scale=out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', file], { stdio: ['pipe', 'inherit', 'inherit'] });
    for (let n = a; n < b; n++) { if (!ff.stdin.write(await p.shot(n / FPS))) await new Promise(r => ff.stdin.once('drain', r)); if ((n - a) % 300 === 0) console.log(`part ${k + 1}: ${n - a}/${b - a}`); }
    ff.stdin.end(); if (await new Promise(r => ff.on('close', r))) throw Error('ffmpeg failed'); await p.close();
  }));
  writeFileSync(out + '.txt', files.map(f => `file '${f}'`).join('\n')); await run('-f', 'concat', '-safe', '0', '-i', out + '.txt', '-c', 'copy', out); [...files, out + '.txt'].forEach(f => rmSync(f));
}
process.exit(0); // Chrome can keep a handle open
