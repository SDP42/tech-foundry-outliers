// Draws a slow-drifting topographic contour field behind the page.
// Marching squares over a smooth 2D noise field; no dependencies.
(() => {
  const g = document.getElementById('contour-lines');
  if (!g) return;
  const W = 1200, H = 800, STEP = 20, LEVELS = 9;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const field = (x, y, t) =>
    Math.sin(x * 0.006 + t) * Math.cos(y * 0.007 - t * 0.6) +
    0.6 * Math.sin((x + y) * 0.004 + t * 0.4) +
    0.4 * Math.cos(Math.hypot(x - 820, y - 260) * 0.012 - t);

  function draw(t) {
    const cols = W / STEP + 1, rows = H / STEP + 1;
    const v = [];
    for (let j = 0; j < rows; j++) { v[j] = []; for (let i = 0; i < cols; i++) v[j][i] = field(i * STEP, j * STEP, t); }
    let html = '';
    for (let l = 0; l < LEVELS; l++) {
      const iso = -1.6 + (3.2 * l) / (LEVELS - 1);
      let d = '';
      for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
        const a = v[j][i], b = v[j][i + 1], c = v[j + 1][i + 1], e = v[j + 1][i];
        const x = i * STEP, y = j * STEP;
        const pts = [];
        const lerp = (p, q) => (iso - p) / (q - p);
        if ((a > iso) !== (b > iso)) pts.push([x + STEP * lerp(a, b), y]);
        if ((b > iso) !== (c > iso)) pts.push([x + STEP, y + STEP * lerp(b, c)]);
        if ((e > iso) !== (c > iso)) pts.push([x + STEP * lerp(e, c), y + STEP]);
        if ((a > iso) !== (e > iso)) pts.push([x, y + STEP * lerp(a, e)]);
        if (pts.length >= 2) d += `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}L${pts[1][0].toFixed(1)} ${pts[1][1].toFixed(1)}`;
        if (pts.length === 4) d += `M${pts[2][0].toFixed(1)} ${pts[2][1].toFixed(1)}L${pts[3][0].toFixed(1)} ${pts[3][1].toFixed(1)}`;
      }
      html += `<path d="${d}"/>`;
    }
    g.innerHTML = html;
  }

  let t = 0;
  draw(t);
  if (reduce) return;
  setInterval(() => { t += 0.01; draw(t); }, 120);
})();
