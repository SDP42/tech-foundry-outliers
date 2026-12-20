// The 3D relief map: a repository as terrain, cut from stacked paper. Scrolling moves it through the story.
import * as THREE from 'three';

/** Draws the map in `journey` and keeps it in step with the page. Returns a function that stops it. */
export function mountMap(journey) {
  const canvas = journey.querySelector('canvas'), still = matchMedia('(prefers-reduced-motion: reduce)'), off = new AbortController(), on = { signal: off.signal };
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { return () => {}; }
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  const random = (seed => () => (seed = seed * 16807 % 2147483647) / 2147483647)(2026);

  /* ── terrain ── */
  const SX = 10, SZ = 7.4, STEP = .17;
  const hills = [[-2.3, -.9, 1.5, 7.6], [1.9, -1.3, 1.25, 8.8], [.9, 1.6, 1.35, 6], [-2.9, 1.7, 1, 4.6], [3.5, 1.2, .85, 4.2], [-.4, -.1, 2.3, 2.4]];
  function height(x, z) {
    let h = -.5;
    for (const [hx, hz, r, a] of hills) h += a * Math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / (r * r));
    h += .5 * Math.sin(x * 2.1 + z) * Math.cos(z * 2.4 - x * .6) + .25 * Math.sin(x * 4.7 - z * 3.1);
    const edge = Math.max(Math.abs(x) / (SX / 2), Math.abs(z) / (SZ / 2));
    return h * (1 - smooth(.72, .97, edge)) + .2 * smooth(.72, .97, edge);
  }
  const ground = (x, z) => Math.max(0, Math.floor(height(x, z))) * STEP;

  // Tints run from lowland green to summit red, like a relief map seen at night.
  const tints = ['#1d4a4c', '#1d4a4c', '#245955', '#33695b', '#51785b', '#808659', '#ac8c54', '#d08b49', '#e67d3e', '#f0692d', '#ff5a1f'].map(c => new THREE.Color(c));

  /** Slices each grid triangle at every whole level, giving flat terraces with clean vertical walls. */
  function buildTerrain() {
    const pos = [], nor = [], col = [], NX = 132, NZ = 98;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), N = new THREE.Vector3();
    const tri = (a, b, c, normal, color) => {
      N.crossVectors(A.subVectors(b, a), B.subVectors(c, a));
      for (const p of N.dot(normal) < 0 ? [a, c, b] : [a, b, c]) { pos.push(p.x, p.y, p.z); nor.push(normal.x, normal.y, normal.z); col.push(color.r, color.g, color.b); }
    };
    const up = new THREE.Vector3(0, 1, 0), at = (p, y) => new THREE.Vector3(p.x, y, p.z);
    const grid = Array.from({ length: NZ + 1 }, (_, j) => Array.from({ length: NX + 1 }, (_, i) => {
      const x = (i / NX - .5) * SX, z = (j / NZ - .5) * SZ; return { x, z, h: height(x, z) };
    }));
    const slice = (p, q, r) => {
      const lo = Math.floor(Math.min(p.h, q.h, r.h)), hi = Math.floor(Math.max(p.h, q.h, r.h));
      for (let l = Math.max(1, lo); l <= hi; l++) {
        const y = l * STEP, tint = tints[Math.min(l, tints.length - 1)], above = [p, q, r].filter(v => v.h >= l), below = [p, q, r].filter(v => v.h < l);
        if (above.length === 3) { tri(at(p, y), at(q, y), at(r, y), up, tint); continue; }
        if (!above.length) continue;
        const cut = (a, b) => { const t = (a.h - l) / (a.h - b.h); return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; };
        const one = above.length === 1, c1 = one ? cut(above[0], below[0]) : cut(above[0], below[0]), c2 = one ? cut(above[0], below[1]) : cut(above[1], below[0]);
        tri(at(above[0], y), at(c1, y), at(c2, y), up, tint);
        if (!one) tri(at(above[0], y), at(above[1], y), at(c2, y), up, tint);
        const out = new THREE.Vector3(c2.z - c1.z, 0, c1.x - c2.x).normalize();
        if (out.x * (below[0].x - c1.x) + out.z * (below[0].z - c1.z) < 0) out.negate();
        const side = tint.clone().multiplyScalar(.74);
        tri(at(c1, y), at(c2, y), at(c2, y - STEP), out, side);
        tri(at(c1, y), at(c2, y - STEP), at(c1, y - STEP), out, side);
      }
    };
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const a = grid[j][i], b = grid[j][i + 1], c = grid[j + 1][i + 1], d = grid[j + 1][i];
      slice(a, b, c); slice(a, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
  }

  /* ── scene ── */
  const scene = new THREE.Scene(), world = new THREE.Group(), copy = new THREE.Group();
  scene.add(world); world.add(copy);
  const camera = new THREE.PerspectiveCamera(32, 1, .1, 80);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  scene.add(new THREE.HemisphereLight('#a9c9d6', '#0d1516', 1.15));
  const sun = new THREE.DirectionalLight('#dbe8ff', 2.1);
  sun.position.set(-6, 9, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4; sun.shadow.bias = -.0006; sun.shadow.normalBias = .02;
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 24 });
  scene.add(sun);

  const terrain = buildTerrain();
  const land = new THREE.Mesh(terrain, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }));
  land.castShadow = land.receiveShadow = true;
  const board = (color, w, h, d, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: .9 })); m.position.y = y; m.receiveShadow = m.castShadow = true; return m; };
  world.add(land, board('#15383f', SX, .16, SZ, -.08), board('#3b2a1e', SX + .3, .2, SZ + .3, -.27));

  // The working copy: the same terrain printed in blueprint blue.
  const copyLand = new THREE.Mesh(terrain, new THREE.MeshStandardMaterial({ vertexColors: true, color: '#7fd0f0', roughness: .8, emissive: '#0d3a4a', emissiveIntensity: .6 }));
  const copySheet = board('#2b6f8c', SX, .05, SZ, -.03);
  copyLand.castShadow = copySheet.castShadow = true; copyLand.receiveShadow = true;
  copy.add(copyLand, copySheet);

  /* ── pins: 170 ordinary files and the three that matter ── */
  const chosenAt = [[1.75, -1.05], [-2.1, -.55], [.95, 1.75]];
  const spots = [];
  while (spots.length < 170) {
    const x = (random() - .5) * SX * .86, z = (random() - .5) * SZ * .84;
    if (height(x, z) < 1.1 || spots.some(s => Math.hypot(s[0] - x, s[1] - z) < .2) || chosenAt.some(s => Math.hypot(s[0] - x, s[1] - z) < .42)) { if (random() < .0005) break; continue; }
    spots.push([x, z]);
  }
  const dark = new THREE.MeshStandardMaterial({ color: '#9aa79b', roughness: .6 }), lamp = new THREE.MeshStandardMaterial({ color: '#ffe9b8', emissive: '#ffcf7a', emissiveIntensity: .9 });
  const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(.011, .011, 1, 5).translate(0, .5, 0), dark, spots.length);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(.05, 12, 9), lamp, spots.length);
  stems.castShadow = heads.castShadow = true;
  stems.frustumCulled = heads.frustumCulled = false;
  world.add(stems, heads);
  const M = new THREE.Matrix4();
  function placePins(grow, calm) {
    spots.forEach(([x, z], i) => {
      const g = smooth(0, 1, clamp(grow * 2 - i / spots.length)), len = .3 * g * (1 - .6 * calm), y = ground(x, z), s = Math.max(.001, g * (1 - .45 * calm));
      stems.setMatrixAt(i, M.makeScale(1, Math.max(.001, len), 1).setPosition(x, y, z));
      heads.setMatrixAt(i, M.makeScale(s, s, s).setPosition(x, y + len, z));
    });
    stems.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
  }
  const picked = new THREE.Color('#ff7a35'), passed = new THREE.Color('#57d08c');
  const chosen = chosenAt.map(([x, z]) => {
    const g = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: picked, emissive: picked, emissiveIntensity: .55, roughness: .35 }), glow = new THREE.PointLight(picked, 0, 3.2, 1.6);
    glow.position.y = 1.1;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(.028, .028, 1, 8).translate(0, .5, 0), dark), head = new THREE.Mesh(new THREE.SphereGeometry(.15, 24, 18), mat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(.3, .025, 8, 40).rotateX(Math.PI / 2), mat);
    ring.position.y = .03;
    stem.castShadow = head.castShadow = true;
    g.add(stem, head, ring, glow); g.position.set(x, ground(x, z), z); world.add(g);
    return { g, stem, head, ring, mat, glow, base: ground(x, z) };
  });

  /* ── route between the three files, draped over the hills ── */
  const route = new THREE.CatmullRomCurve3([0, 1, 2].flatMap(k => {
    const a = chosenAt[(k + 1) % 3], b = chosenAt[(k + 2) % 3];
    if (k === 2) return [];
    const at = t => { const bend = Math.sin(t * Math.PI) * .45; return [a[0] + (b[0] - a[0]) * t + bend, a[1] + (b[1] - a[1]) * t - bend]; };
    // Each point clears the highest terrace nearby, so the path glides instead of climbing every step.
    return Array.from({ length: 9 }, (_, i) => { const t = i / 9, near = [-.09, -.045, 0, .045, .09].map(d => ground(...at(clamp(t + d)))); const [x, z] = at(t); return new THREE.Vector3(x, Math.max(...near) + .1, z); });
  }).concat(new THREE.Vector3(chosenAt[0][0], ground(...chosenAt[0]) + .1, chosenAt[0][1])), false, 'centripetal');
  const line = new THREE.Mesh(new THREE.TubeGeometry(route, 260, .035, 7), new THREE.MeshStandardMaterial({ color: '#ff7a35', emissive: '#ff7a35', emissiveIntensity: .5, roughness: .5 }));
  const lineCount = line.geometry.index.count;
  const scout = new THREE.Mesh(new THREE.ConeGeometry(.1, .28, 4).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#fff3d6', emissiveIntensity: .4 }));
  const scan = new THREE.Mesh(new THREE.BoxGeometry(.03, 1.5, SZ * .96), new THREE.MeshBasicMaterial({ color: '#9fe8ff', transparent: true, opacity: .22, depthWrite: false }));
  world.add(line, scout); copy.add(scan);

  /* ── camera stops, one per scene ── */
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const stops = [
    { pos: V(5.6, 7.4, 10.6), look: V(0, .1, 0) }, { pos: V(.5, 13.4, 5.2), look: V(0, 0, .1) }, { pos: V(2.6, 6.4, 8.6), look: V(0, .6, .2) },
    { pos: V(8.6, 5.4, 11.4), look: V(0, 1.25, 0) }, { pos: V(-6.2, 6.6, 10.4), look: V(0, .2, 0) },
  ];
  const scenes = [...journey.querySelectorAll('.scene')], flags = [...journey.querySelectorAll('.flag')];
  let W = 0, H = 0, narrow = false, far = 1;
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight; narrow = W < 820;
    renderer.setPixelRatio(Math.min(devicePixelRatio, narrow ? 1.75 : 2)); renderer.setSize(W, H, false);
    camera.aspect = W / H;
    far = narrow ? clamp(1.02 / camera.aspect, 1, 2.3) : clamp(2.2 / camera.aspect, 1.24, 2);
    // Leave room for the text: the map sits right of it on wide screens and above it on phones.
    camera.setViewOffset(W, H, narrow ? 0 : -W * .235, narrow ? H * .2 : -H * .02, W, H);
    wake();
  }

  function storyPosition() {
    const middle = innerHeight / 2, centres = scenes.map(s => { const r = s.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
    for (let i = 0; i < centres.length - 1; i++) if (middle < centres[i + 1]) return i + clamp((middle - centres[i]) / (centres[i + 1] - centres[i]));
    return centres.length - 1;
  }

  /* ── turning the map by hand ── */
  let spin = 0, spinNow = 0, grab = null, px = 0, py = 0;
  canvas.addEventListener('pointerdown', e => { grab = { x: e.clientX, spin }; canvas.setPointerCapture(e.pointerId); }, on);
  canvas.addEventListener('pointermove', e => { px = e.clientX / W - .5; py = e.clientY / H - .5; if (grab) spin = grab.spin + (e.clientX - grab.x) / W * 5; wake(); }, on);
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => { grab = null; }, on);
  journey.querySelector('.tip').hidden = false;

  /* ── frame ── */
  const eye = V(0, 0, 0), look = V(0, 0, 0), tip = V(0, 0, 0);
  let p = storyPosition(), born = 0, last = 0, running = false, seen = true, flownTo = -1;
  function frame(now) {
    running = false;
    if (!seen || document.hidden || off.signal.aborted) return;
    const dt = Math.min(.05, (now - (last || now)) / 1000); last = now; born ||= now;
    const ease = still.matches ? 1 : 1 - Math.exp(-dt * 6), age = still.matches ? 9 : (now - born) / 1000, clock = still.matches ? .4 : now / 1000;
    const target = storyPosition();
    p += (target - p) * ease; if (Math.abs(target - p) < .0004) p = target;
    // The hand-turned angle relaxes back once the story moves on, so each scene keeps its framing.
    if (!grab && target > .5) spin *= 1 - ease * .6;
    spinNow += (spin - spinNow) * (still.matches ? 1 : 1 - Math.exp(-dt * 10));

    const i = Math.min(stops.length - 2, Math.floor(p)), f = smooth(0, 1, p - i);
    eye.lerpVectors(stops[i].pos, stops[i + 1].pos, f); look.lerpVectors(stops[i].look, stops[i + 1].look, f);
    eye.sub(look).multiplyScalar(far).add(look);
    const drift = still.matches ? 0 : 1;
    camera.position.set(eye.x + px * .9 * drift, eye.y - py * .6 * drift, eye.z); camera.lookAt(look);
    world.rotation.y = spinNow + Math.sin(clock * .25) * .06 * drift * (1 - smooth(.3, 1, p));

    const rise = smooth(0, 1.5, age), select = smooth(1.2, 1.85, p), lift = smooth(2.15, 2.85, p) * (1 - smooth(3.25, 3.9, p)), ok = p > 2.8;
    land.scale.y = Math.max(.02, rise);
    const grow = clamp((age - .7) / 1.4), calm = select;
    if (flownTo !== grow + calm * 10) { placePins(grow, calm); flownTo = grow + calm * 10; }

    copy.visible = lift > .004;
    const up = lift * 2.1, sway = lift * (.05 * Math.sin(clock * .9)) * drift;
    copy.position.y = up + sway; copy.rotation.z = lift * -.04;
    scan.visible = lift > .6; scan.position.set(Math.sin(clock * 1.1) * SX * .46, .75, 0);

    chosen.forEach((c, k) => {
      const s = smooth(k * .18, .64 + k * .18, select), len = .95 * s;
      c.g.visible = s > .01; c.g.position.y = c.base + copy.position.y;
      c.stem.scale.y = Math.max(.01, len); c.head.position.y = len + .1; c.head.scale.setScalar(s * (1 + .06 * Math.sin(clock * 2.4 + k) * drift));
      c.ring.scale.setScalar(s * (1 + .15 * Math.sin(clock * 2.4 + k) * drift));
      for (const c2 of [c.mat.color, c.mat.emissive, c.glow.color]) c2.lerp(ok ? passed : picked, still.matches ? 1 : ease);
      c.glow.intensity = s * 7;
    });
    const drawn = smooth(1.5, 2.1, p);
    line.visible = drawn > .01; line.geometry.setDrawRange(0, Math.floor(lineCount * drawn / 3) * 3); line.position.y = copy.position.y;
    const along = (Math.sin(clock * .7 - 1.57) * .5 + .5) * drawn;
    scout.visible = line.visible; scout.position.copy(route.getPointAt(along)); scout.position.y += .14 + copy.position.y;
    route.getTangentAt(along, tip); if (Math.cos(clock * .7 - 1.57) < 0) tip.negate(); scout.lookAt(world.localToWorld(tip.add(scout.position)));

    renderer.render(scene, camera);
    const placed = flags.map((el, k) => {
      chosen[k].head.getWorldPosition(tip).project(camera);
      const w = el.offsetWidth, h = el.offsetHeight;
      return { el, w, h, x: clamp((tip.x * .5 + .5) * W + 16, 8, W - w - 8), y: clamp((-tip.y * .5 + .5) * H - 22, 72, H - 60) };
    }).sort((a, b) => a.y - b.y);
    // Labels that would cover each other move down until they fit.
    placed.forEach((f, n) => {
      for (const o of placed.slice(0, n)) if (f.x < o.x + o.w && o.x < f.x + f.w && f.y < o.y + o.h + 5) f.y = o.y + o.h + 5;
      f.el.style.transform = `translate(${f.x}px, ${f.y}px)`; f.el.style.opacity = select > .85 ? 1 : 0; f.el.classList.toggle('passed', ok);
    });
    if (!journey.classList.contains('ready')) journey.classList.add('ready');
    if (!still.matches) wake();
  }
  function wake() { if (!running && seen) { running = true; requestAnimationFrame(frame); } }

  const ro = new ResizeObserver(resize); ro.observe(canvas);
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; last = 0; wake(); }); io.observe(journey);
  addEventListener('scroll', wake, { passive: true, ...on });
  document.addEventListener('visibilitychange', () => { last = 0; wake(); }, on);
  still.addEventListener('change', wake, on);
  return () => { off.abort(); ro.disconnect(); io.disconnect(); scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); renderer.dispose(); };
}
