// A digital twin of the Flask repo. One tower per file: height = how often git history touched it,
// width = how much code it holds. Districts are the top folders.
import * as THREE from 'three';

export const districts = [
  { id: 'src', name: 'Framework code', color: '#ff8a4c', at: [-.2, -2.7], test: p => p.startsWith('src/') },
  { id: 'tests', name: 'Tests', color: '#6fcf97', at: [4.6, .5], test: p => p.startsWith('tests/') },
  { id: 'docs', name: 'Docs', color: '#62b6d9', at: [-.4, 3], test: p => p.startsWith('docs/') },
  { id: 'rest', name: 'Examples', color: '#e6cf9a', at: [-5, .3], test: () => true },
];

export function mountTwin(canvas, labels, data, { onPick, onHover }) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { return; }
  const still = matchMedia('(prefers-reduced-motion: reduce)'), off = new AbortController();
  const scene = new THREE.Scene(), world = new THREE.Group(), camera = new THREE.PerspectiveCamera(32, 1, .1, 90);
  scene.add(world, new THREE.HemisphereLight('#bcd6de', '#0d1516', 1.5));
  const sun = new THREE.DirectionalLight('#fff0dc', 2.3); sun.position.set(-6, 11, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = .03;
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 9, bottom: -9, far: 30 }); scene.add(sun);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  /* ── layout: busiest files in the middle of each district ── */
  const P = .46, files = data.files.map((f, i) => ({ ...f, i, d: districts.findIndex(d => d.test(f.p)) }));
  const ring = n => { const out = [[0, 0]]; for (let r = 1; out.length < n; r++) for (let side = 0; side < 6; side++) for (let k = 0; k < r; k++) { const dirs = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]], s = dirs[(side + 4) % 6], m = dirs[side]; out.push([s[0] * r + m[0] * k, s[1] * r + m[1] * k]); } return out.slice(0, n); };
  const slab = new THREE.MeshStandardMaterial({ color: '#1a3438', roughness: .9 });
  districts.forEach((d, k) => {
    const list = files.filter(f => f.d === k).sort((a, b) => b.c - a.c), spots = ring(list.length);
    list.forEach((f, n) => { const [q, r] = spots[n]; f.x = d.at[0] + P * (q + r / 2); f.z = d.at[1] + P * r * .866; f.h = .08 + Math.sqrt(f.c) * .105; f.r = .1 + Math.min(.11, Math.sqrt(f.s) * .014); });
    const R = Math.sqrt(list.length) * P * .56 + .38;
    [[R + .28, .12, '#15292d'], [R, .24, '#1d3a3e']].forEach(([rad, h, c]) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad + .06, h, 6).rotateY(Math.PI / 6).translate(0, h / 2, 0), slab.clone()); m.material.color.set(c); m.position.set(d.at[0], -.24, d.at[1]); m.receiveShadow = true; world.add(m); });
  });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(13, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#122023', roughness: 1, transparent: true, opacity: .85 })); floor.position.y = -.25; floor.receiveShadow = true;
  const grid = new THREE.PolarGridHelper(13, 12, 13, 72, '#294347', '#1f3438'); grid.position.y = -.24; world.add(floor, grid);

  const towers = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, .5, 0), new THREE.MeshStandardMaterial({ roughness: .55 }), files.length);
  towers.castShadow = towers.receiveShadow = true; towers.frustumCulled = false; world.add(towers);
  const M = new THREE.Matrix4(), C = new THREE.Color(), base = districts.map(d => new THREE.Color(d.color)), night = new THREE.Color('#24393c'), hot = new THREE.Color('#fff1cf');
  const now = files.map(() => ({ h: 0, lit: .62 }));

  /* ── links between a file and the files it changes with ── */
  const arcs = new THREE.Group(), beams = new THREE.Group(); world.add(arcs, beams);
  const clear = g => { while (g.children.length) { const o = g.children.pop(); o.geometry.dispose(); o.material.dispose(); } };
  let picked = -1, hover = -1, request = -1, changed = 0;
  function show() {
    clear(arcs); clear(beams); changed = performance.now();
    const from = files[picked];
    if (from) from.w.forEach(([j, pct]) => {
      const to = files[j], a = new THREE.Vector3(from.x, from.h, from.z), b = new THREE.Vector3(to.x, to.h, to.z), mid = a.clone().lerp(b, .5); mid.y = Math.max(a.y, b.y) + .5 + a.distanceTo(b) * .28;
      arcs.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 48, .012 + pct * .0007, 6), new THREE.MeshBasicMaterial({ color: '#ffd9a0' })));
    });
    if (request >= 0) data.requests[request].picks.forEach(({ f }) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, 5, 8, 1, true).translate(0, 2.5, 0), new THREE.MeshBasicMaterial({ color: districts[files[f].d].color, transparent: true, opacity: .45, depthWrite: false }));
      m.position.set(files[f].x, files[f].h, files[f].z); beams.add(m);
    });
    wake();
  }
  const lit = i => {
    if (i === picked || i === hover) return 1.5;
    if (picked >= 0) return files[picked].w.some(([j]) => j === i) ? 1.1 : .34;
    if (request >= 0) return data.requests[request].picks.some(p => p.f === i) ? 1.3 : .38;
    return .8;
  };

  /* ── view ── */
  let W = 0, H = 0, dist = 17, zoom = 1, spin = .5, spinTo = .5, grab = null, running = false, seen = false, last = 0, born = 0, idle = 0;
  const size = () => { W = canvas.clientWidth; H = canvas.clientHeight; if (!W || !H) return; renderer.setPixelRatio(Math.min(devicePixelRatio, W < 820 ? 1.75 : 2)); renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); dist = W < 960 ? Math.max(17, 22 / camera.aspect) : Math.max(18, 33 / camera.aspect); wake(); };
  const v = new THREE.Vector3();
  const place = (el, x, y, z) => { v.set(x, y, z); world.localToWorld(v).project(camera); el.style.transform = `translate(${(v.x * .5 + .5) * W}px, ${(-v.y * .5 + .5) * H}px) translate(-50%, -100%)`; };
  function frame(t) {
    running = false; if (!seen || document.hidden || off.signal.aborted) return;
    const dt = Math.min(.05, (t - (last || t)) / 1000), ease = still.matches ? 1 : 1 - Math.exp(-dt * 7); last = t; born ||= t;
    if (!grab && !still.matches && picked < 0 && t - idle > 4000) spinTo += dt * .05;
    spin += (spinTo - spin) * ease; world.rotation.y = spin;
    const d = dist * zoom; camera.position.set(0, d * .6, d * .82); camera.lookAt(0, .2, 0);
    let moving = Math.abs(spinTo - spin) > .0005;
    files.forEach((f, i) => {
      // Towers grow out of the ground, nearest the centre first.
      const grown = still.matches ? 1 : Math.min(1, Math.max(0, (t - born) / 900 - Math.hypot(f.x, f.z) * .14)), target = f.h * (1 - (1 - grown) ** 3), n = now[i], l = lit(i);
      if (Math.abs(target - n.h) + Math.abs(l - n.lit) > .002) moving = true;
      n.h = target; n.lit += (l - n.lit) * ease;
      towers.setMatrixAt(i, M.makeScale(f.r, Math.max(.001, n.h), f.r).setPosition(f.x, 0, f.z));
      towers.setColorAt(i, C.copy(night).lerp(base[f.d], Math.min(1, n.lit)).lerp(hot, Math.max(0, n.lit - 1) * .7));
    });
    towers.instanceMatrix.needsUpdate = towers.instanceColor.needsUpdate = true;
    const since = still.matches ? 1 : Math.min(1, (t - changed) / 700);
    arcs.children.forEach(a => a.geometry.setDrawRange(0, Math.floor(a.geometry.index.count * since / 3) * 3));
    beams.children.forEach((b, n) => { const s = Math.min(1, Math.max(.001, since * 1.6 - n * .1)); b.scale.set(1, s, 1); b.material.opacity = .55 + (still.matches ? 0 : Math.sin(t / 400 + n) * .12); });
    renderer.render(scene, camera);
    districts.forEach((k, n) => place(labels.children[n], k.at[0], [3, 1.9, 1.7, 3.1][n], k.at[1]));
    const tag = labels.children[districts.length], target = files[hover >= 0 ? hover : picked];
    tag.style.opacity = target ? 1 : 0; if (target) { tag.textContent = target.p; place(tag, target.x, target.h + .25, target.z); }
    if (!still.matches || moving || since < 1) wake();
  }
  function wake() { if (!running && seen) { running = true; requestAnimationFrame(frame); } }

  const ray = new THREE.Raycaster(), pt = new THREE.Vector2();
  const hit = e => { const r = canvas.getBoundingClientRect(); pt.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(pt, camera); towers.computeBoundingSphere(); return ray.intersectObject(towers)[0]?.instanceId ?? -1; };
  const on = (el, type, fn, o) => el.addEventListener(type, fn, { signal: off.signal, ...o });
  on(canvas, 'pointerdown', e => { grab = { x: e.clientX, from: spinTo, moved: false }; canvas.setPointerCapture(e.pointerId); });
  on(canvas, 'pointermove', e => {
    idle = performance.now();
    if (grab) { const d = e.clientX - grab.x; if (Math.abs(d) > 5) grab.moved = true; if (grab.moved) spinTo = grab.from + d * .006; }
    else { const i = hit(e); if (i !== hover) { hover = i; canvas.style.cursor = i < 0 ? 'grab' : 'pointer'; onHover?.(i); } }
    wake();
  });
  on(canvas, 'pointerup', e => { if (grab && !grab.moved) onPick(hit(e)); grab = null; });
  on(canvas, 'pointercancel', () => { grab = null; });
  on(canvas, 'pointerleave', () => { hover = -1; wake(); });
  on(document, 'visibilitychange', () => { last = 0; wake(); });
  const ro = new ResizeObserver(size), io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; last = 0; wake(); });
  ro.observe(canvas); io.observe(canvas);
  return {
    set(p, r) { if (p === picked && r === request) return; picked = p; request = r; show(); },
    turn(by) { spinTo += by; idle = performance.now(); wake(); },
    zoom(by) { zoom = Math.min(1.25, Math.max(.45, zoom * by)); wake(); },
    stop() { off.abort(); ro.disconnect(); io.disconnect(); clear(arcs); clear(beams); scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); renderer.dispose(); },
  };
}
