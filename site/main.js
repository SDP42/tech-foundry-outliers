// The page reads fully without this file. It adds the review demo, the relay demo and copy buttons.
const still = matchMedia('(prefers-reduced-motion: reduce)');

/* ── Flat contour map: shown until the 3D map is ready, and instead of it where WebGL is missing ── */
const canvas = document.getElementById('contours');
const hills = [[.86, .12, .34, 1], [.58, .95, .3, .8], [.08, .9, .26, .7], [.3, .05, .2, .5], [1.02, .75, .22, .6]];

function drawContours() {
  const { clientWidth: w, clientHeight: h } = canvas;
  const dpr = Math.min(devicePixelRatio || 1, 2), step = 10, ctx = canvas.getContext('2d');
  canvas.width = w * dpr; canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--contour');
  const scale = Math.max(w, h);
  const at = (x, y) => hills.reduce((sum, [hx, hy, r, a]) => {
    const dx = (x - hx * w) / scale, dy = (y - hy * h) / scale;
    return sum + a * Math.exp(-(dx * dx + dy * dy) / (r * r * .5));
  }, .05 * Math.sin(x / 90) * Math.cos(y / 70));
  const cols = Math.ceil(w / step) + 1, rows = Math.ceil(h / step) + 1;
  const grid = Array.from({ length: rows }, (_, j) => Array.from({ length: cols }, (_, i) => at(i * step, j * step)));

  for (let n = 1; n < 18; n++) {
    const level = n * .07;
    ctx.lineWidth = n % 5 ? 1 : 1.8;
    ctx.beginPath();
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
      const a = grid[j][i], b = grid[j][i + 1], c = grid[j + 1][i + 1], d = grid[j + 1][i], x = i * step, y = j * step;
      const t = (p, q) => (level - p) / (q - p) * step, pts = [];
      if (a > level !== b > level) pts.push([x + t(a, b), y]);
      if (b > level !== c > level) pts.push([x + step, y + t(b, c)]);
      if (d > level !== c > level) pts.push([x + t(d, c), y + step]);
      if (a > level !== d > level) pts.push([x, y + t(a, d)]);
      for (let k = 0; k + 1 < pts.length; k += 2) { ctx.moveTo(...pts[k]); ctx.lineTo(...pts[k + 1]); }
    }
    ctx.stroke();
  }
}
new ResizeObserver(drawContours).observe(canvas);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawContours);

/* ── Review demo ── */
const toggles = [...document.querySelectorAll('#hunks button')];
const statusEl = document.getElementById('review-status'), apply = document.getElementById('apply'), undo = document.getElementById('undo');
const kept = () => toggles.filter(b => b.getAttribute('aria-pressed') === 'true').length;
const parts = n => `${n} of ${toggles.length} parts`;

function render(applied = false) {
  for (const b of toggles) {
    const on = b.getAttribute('aria-pressed') === 'true';
    b.textContent = on ? 'Accepted' : 'Rejected';
    b.setAttribute('aria-label', `Accept the change to ${b.previousElementSibling.textContent}`);
    b.closest('.hunk').classList.toggle('off', !on);
    b.disabled = applied;
  }
  // Kept sheets slide up into one pile.
  let n = 0;
  const box = document.getElementById('hunks');
  for (const h of box.children) if (!h.classList.contains('off')) { h.style.setProperty('--stack', `${-(h.offsetTop - box.firstElementChild.offsetTop) + n * 14}px`); h.style.zIndex = ++n; }
  box.classList.toggle('applied', applied);
  apply.disabled = applied || !kept();
  undo.disabled = !applied;
  statusEl.textContent = applied ? `Applied ${parts(kept())} in one step.` : kept() ? `${parts(kept())} will be applied.` : 'You rejected everything, so nothing will change.';
}
for (const b of toggles) b.addEventListener('click', () => { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); render(); });
apply.addEventListener('click', () => { render(true); undo.focus(); });
undo.addEventListener('click', () => { render(); statusEl.textContent = 'Undone. The files are back to how they were.'; apply.focus(); });
render();

/* ── Relay demo: the request is a train, and a failed model throws the switch ── */
const rails = document.getElementById('rails'), train = document.getElementById('train'), relayLog = document.getElementById('relay-log');
const breakSwitch = document.getElementById('break'), send = document.getElementById('send');
const stopEl = name => rails.querySelector(`.${name}`);

/** Moves the train along part of a track (0 to 1), turned to face the way it is going. */
function ride(path, from, to, ms) {
  const total = path.getTotalLength(), put = p => {
    const sx = rails.clientWidth / 1000, sy = rails.clientHeight / 260;
    const a = path.getPointAtLength(total * p), b = path.getPointAtLength(Math.min(total, total * p + 2));
    const back = to < from ? 180 : 0;
    train.style.transform = `translate(${a.x * sx}px, ${a.y * sy}px) rotate(${Math.atan2((b.y - a.y) * sy, (b.x - a.x) * sx) * 180 / Math.PI + back}deg)`;
  };
  train.style.opacity = 1;
  if (still.matches) { put(to); return Promise.resolve(); }
  return new Promise(done => {
    const t0 = performance.now();
    const step = now => {
      const t = Math.min(1, (now - t0) / ms), e = t * t * (3 - 2 * t);
      put(from + (to - from) * e);
      t < 1 ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  });
}

function resetRelay() {
  rails.querySelectorAll('.bad, .good, .live').forEach(e => e.classList.remove('bad', 'good', 'live'));
  train.style.opacity = 0;
}
breakSwitch.addEventListener('click', () => {
  const on = breakSwitch.getAttribute('aria-checked') !== 'true';
  breakSwitch.setAttribute('aria-checked', String(on));
  resetRelay();
  relayLog.textContent = on ? 'The main model now has a bad key. Send the request to see what happens.' : 'The main model is working again.';
});
send.addEventListener('click', async () => {
  const broken = breakSwitch.getAttribute('aria-checked') === 'true';
  const main = document.getElementById('rail-main'), backup = document.getElementById('rail-backup');
  send.disabled = breakSwitch.disabled = true;
  resetRelay();
  relayLog.textContent = 'Asking the main model…';
  await ride(main, 0, .5, 900);
  if (broken) {
    stopEl('main').classList.add('bad');
    relayLog.textContent = 'API key not valid. Cartograph tries once more, then switches.';
    if (!still.matches) await new Promise(r => setTimeout(r, 900));
    await ride(main, .5, .19, 700);
    await ride(backup, .19, .5, 700);
    stopEl('backup').classList.add('good');
    await ride(backup, .5, 1, 800);
    backup.classList.add('live');
    relayLog.textContent = 'The backup model finished the job. In our test the edit was ready in 3.5 seconds, and no files had changed.';
  } else {
    stopEl('main').classList.add('good');
    await ride(main, .5, 1, 800);
    main.classList.add('live');
    relayLog.textContent = 'The main model answered. In our test the edit was ready in 2.4 seconds.';
  }
  stopEl('end').classList.add('good');
  send.disabled = breakSwitch.disabled = false;
});

/* ── Copy buttons ── */
for (const b of document.querySelectorAll('.commands button')) {
  const code = b.previousElementSibling;
  b.setAttribute('aria-label', `Copy: ${code.textContent}`);
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(code.textContent); b.textContent = 'Copied'; }
    catch { getSelection().selectAllChildren(code); b.textContent = 'Selected'; }
    setTimeout(() => { b.textContent = 'Copy'; }, 1600);
  });
}
