// The page reads fully without this file. It adds the contour drawing, the review demo and copy buttons.

/* ── Contour lines behind the hero: marching squares over a few smooth hills ── */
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
  apply.disabled = applied || !kept();
  undo.disabled = !applied;
  statusEl.textContent = applied ? `Applied ${parts(kept())} in one step.` : kept() ? `${parts(kept())} will be applied.` : 'You rejected everything, so nothing will change.';
}
for (const b of toggles) b.addEventListener('click', () => { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); render(); });
apply.addEventListener('click', () => { render(true); undo.focus(); });
undo.addEventListener('click', () => { render(); statusEl.textContent = 'Undone. The files are back to how they were.'; apply.focus(); });
render();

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
