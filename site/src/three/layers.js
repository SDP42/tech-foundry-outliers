// The four layers of Cartograph as plates in a 3D stack. The selected plate slides out of it.
import * as THREE from 'three';

export function mountLayers(canvas, onPick) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { return; }
  const still = matchMedia('(prefers-reduced-motion: reduce)'), off = new AbortController();
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, .1, 60), stack = new THREE.Group();
  scene.add(stack, new THREE.HemisphereLight('#cfe3e0', '#1a2426', 1.5));
  const key = new THREE.DirectionalLight('#ffe6c8', 2.4); key.position.set(-4, 8, 5); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.normalBias = .03;
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 6, bottom: -5 }); scene.add(key);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const mat = (color, emissive = 0) => new THREE.MeshStandardMaterial({ color, roughness: .6, emissive: color, emissiveIntensity: emissive });
  const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; return b; };
  const cream = '#e9dfc4', orange = '#ff8a4c', green = '#6fcf97', teal = '#2f6f70';
  const plates = ['#28484b', '#23565a', '#6b4a33', '#3a5c4a'].map((color, i) => {
    const g = new THREE.Group(), base = mat(color); g.add(box(3.6, .16, 2.5, base, 0, 0, 0)); g.userData = { base, i }; stack.add(g); return g;
  });
  // 1. Editor: lines of code, some added and some removed.
  [[1.6, cream], [2.2, cream], [1.3, '#e0675a'], [1.9, green], [1.1, green], [1.7, cream]].forEach(([w, c], r) => plates[0].add(box(w, .07, .16, mat(c, .15), -1.4 + w / 2 + (r % 3) * .16, .12, -.9 + r * .36)));
  // 2. Tools: eleven blocks, the last one is the gate.
  const blocks = Array.from({ length: 11 }, (_, n) => { const b = box(.4, .3, .4, mat(n === 10 ? orange : '#86b8b1', n === 10 ? .35 : .05), -1.35 + (n % 6) * .54, .23, n < 6 ? -.42 : .42); plates[1].add(b); return b; });
  // 3. TrueForge: the loop, with a turn running round it.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.82, .085, 12, 64).rotateX(Math.PI / 2), mat('#f0c08a', .12)); ring.position.y = .22; ring.castShadow = true;
  const bead = new THREE.Mesh(new THREE.SphereGeometry(.17, 20, 16), mat(orange, .8)); plates[2].add(ring, bead);
  // 4. Models: first choice, then the backups.
  [[-1, .95, orange], [0, .7, '#86b8b1'], [1, .5, '#86b8b1']].forEach(([x, h, c], n) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(.34, .38, h, 6), mat(c, n ? .04 : .3)); m.position.set(x, h / 2 + .08, 0); m.castShadow = true; plates[3].add(m); });
  // Requests travelling down the stack and answers coming back.
  const packets = [-1.62, 1.62].map((x, n) => { const line = box(.025, 5.1, .025, mat(teal, .5), x, 0, 1.05), p = new THREE.Mesh(new THREE.OctahedronGeometry(.1), mat(n ? green : orange, .9)); line.castShadow = false; stack.add(line, p); return { p, x, n }; });

  let selected = 0, dirty = true, running = false, seen = true, last = 0, turn = -.62, turnTo = -.62, grab = null;
  const out = plates.map((_, i) => +(i === 0));
  const size = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); camera.aspect = w / h;
    const d = Math.max(13, 13.6 / camera.aspect); camera.position.set(0, d * .42, d * .9); camera.lookAt(0, -.05, 0); camera.updateProjectionMatrix(); wake();
  };
  function frame(now) {
    running = false; if (!seen || document.hidden || off.signal.aborted) return;
    const dt = Math.min(.05, (now - (last || now)) / 1000), ease = still.matches ? 1 : 1 - Math.exp(-dt * 7), t = still.matches ? .6 : now / 1000; last = now;
    turn += (turnTo - turn) * ease; stack.rotation.y = turn + (still.matches ? 0 : Math.sin(t * .4) * .07);
    plates.forEach((g, i) => {
      out[i] += ((i === selected ? 1 : 0) - out[i]) * ease;
      g.position.set(out[i] * .55, 2.1 - i * 1.4 + out[i] * .1, out[i] * .95);
      g.userData.base.emissiveIntensity = out[i] * .55;
    });
    blocks.forEach((b, n) => { b.position.y = .23 + (still.matches ? 0 : Math.max(0, Math.sin(t * 2 - n * .55)) ** 6 * .16); });
    bead.position.set(Math.cos(t * 1.6) * .82, .22, Math.sin(t * 1.6) * .82);
    packets.forEach(({ p, x, n }) => { const s = (t * .3 + n * .5) % 1; p.position.set(x, n ? -2.5 + s * 5 : 2.5 - s * 5, 1.05); p.rotation.y = t * 2; });
    renderer.render(scene, camera);
    if (!still.matches) wake();
  }
  function wake() { if (!running) { running = true; requestAnimationFrame(frame); } }

  const ray = new THREE.Raycaster(), pt = new THREE.Vector2();
  const hit = e => { const r = canvas.getBoundingClientRect(); pt.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(pt, camera); let o = ray.intersectObjects(plates, true)[0]?.object; while (o && o.userData.i === undefined) o = o.parent; return o?.userData.i; };
  const on = (el, type, fn, o) => el.addEventListener(type, fn, { signal: off.signal, ...o });
  on(canvas, 'pointerdown', e => { grab = { x: e.clientX, from: turnTo, moved: false }; canvas.setPointerCapture(e.pointerId); });
  on(canvas, 'pointermove', e => { if (grab) { const d = e.clientX - grab.x; if (Math.abs(d) > 5) grab.moved = true; turnTo = grab.from + d * .008; } else canvas.style.cursor = hit(e) === undefined ? 'grab' : 'pointer'; wake(); });
  on(canvas, 'pointerup', e => { const i = !grab?.moved ? hit(e) : undefined; if (i !== undefined) onPick(i); grab = null; });
  on(canvas, 'pointercancel', () => { grab = null; });
  on(document, 'visibilitychange', () => { last = 0; wake(); });
  const ro = new ResizeObserver(size), io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; last = 0; wake(); });
  ro.observe(canvas); io.observe(canvas);
  return {
    select(i) { selected = i; wake(); },
    stop() { off.abort(); ro.disconnect(); io.disconnect(); scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); renderer.dispose(); },
  };
}
