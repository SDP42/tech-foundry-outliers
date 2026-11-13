import * as THREE from 'three';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isSmall = innerWidth < 760;

/* ───────────────────────── noise (2D simplex, compact) ───────────────────────── */
const grad = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
const perm = new Uint8Array(512);
{
  const p = Array.from({ length: 256 }, (_, i) => i);
  let s = 1337;
  for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
function simplex(x, y) {
  const F2 = 0.3660254, G2 = 0.2113249;
  const s = (x + y) * F2, i = Math.floor(x + s), j = Math.floor(y + s);
  const t = (i + j) * G2, x0 = x - (i - t), y0 = y - (j - t);
  const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
  const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
  const ii = i & 255, jj = j & 255;
  let n = 0;
  for (const [dx, dy, gi] of [[x0, y0, perm[ii + perm[jj]]], [x1, y1, perm[ii + i1 + perm[jj + j1]]], [x2, y2, perm[ii + 1 + perm[jj + 1]]]]) {
    let tt = 0.5 - dx * dx - dy * dy;
    if (tt > 0) { tt *= tt; const g = grad[gi & 7]; n += tt * tt * (g[0] * dx + g[1] * dy); }
  }
  return 70 * n;
}
function height(x, z) {
  let h = 0, a = 1, f = 0.055;
  for (let o = 0; o < 5; o++) { h += a * simplex(x * f, z * f); a *= 0.5; f *= 2.03; }
  const ridge = 1 - Math.abs(simplex(x * 0.03 + 9, z * 0.03 - 4));
  return h * 2.6 + ridge * ridge * 2.2 - 1.2;
}

/* ───────────────────────── renderer / scene ───────────────────────── */
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isSmall ? 1.5 : 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0x07090b, 1);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x07090b, 0.028);
const camera = new THREE.PerspectiveCamera(isSmall ? 62 : 48, innerWidth / innerHeight, 0.1, 200);

/* Terrain: CPU-displaced plane so pins can sit exactly on the surface. */
const SIZE = 64, SEG = isSmall ? 180 : 260;
const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
geo.rotateX(-Math.PI / 2);
const pos = geo.attributes.position;
for (let i = 0; i < pos.count; i++) pos.setY(i, height(pos.getX(i), pos.getZ(i)));
geo.computeVertexNormals();

const uniforms = {
  uTime: { value: 0 },
  uDim: { value: 0 },
  uScan: { value: 0 },
  uFocus: { value: new THREE.Vector3(0, 0, 0) },
  uFocusAmt: { value: 0 },
  uFogColor: { value: new THREE.Color(0x07090b) },
};
const terrainMat = new THREE.ShaderMaterial({
  uniforms,
  extensions: { derivatives: true },
  vertexShader: /* glsl */ `
    varying float vH; varying vec3 vW; varying vec3 vN; varying float vDepth;
    void main(){
      vH = position.y; vN = normal;
      vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz;
      vec4 mv = viewMatrix * w; vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime, uDim, uScan, uFocusAmt; uniform vec3 uFocus, uFogColor;
    varying float vH; varying vec3 vW; varying vec3 vN; varying float vDepth;
    float line(float v, float w){ float d = fwidth(v); float f = abs(fract(v - 0.5) - 0.5); return 1.0 - smoothstep(0.0, d * w, f); }
    void main(){
      float lit = clamp(dot(normalize(vN), normalize(vec3(-0.4, 0.9, 0.3))), 0.0, 1.0);
      vec3 low = vec3(0.025, 0.04, 0.05), high = vec3(0.07, 0.13, 0.14);
      vec3 col = mix(low, high, smoothstep(-3.0, 5.0, vH)) * (0.55 + 0.6 * lit);
      float minor = line(vH * 2.2, 1.1);
      float major = line(vH * 0.44, 1.6);
      vec3 ink = vec3(0.35, 0.78, 0.72);
      col += ink * (minor * 0.16 + major * 0.42);
      // grid (survey graticule)
      float g = max(line(vW.x * 0.25, 0.8), line(vW.z * 0.25, 0.8));
      col += vec3(0.5, 0.6, 0.6) * g * 0.035;
      // expanding scan ring from the focus point
      float d = distance(vW.xz, uFocus.xz);
      float ring = exp(-pow((d - uScan) * 1.4, 2.0)) * (1.0 - smoothstep(10.0, 22.0, uScan));
      col += vec3(1.0, 0.48, 0.18) * ring * 0.55;
      // warm glow around the focused pin
      col += vec3(1.0, 0.45, 0.15) * exp(-d * 0.35) * uFocusAmt * 0.35 * (0.5 + 0.5 * major + minor);
      col *= 1.0 - uDim;
      float fog = 1.0 - exp(-pow(vDepth * 0.03, 2.0));
      gl_FragColor = vec4(mix(col, uFogColor, clamp(fog, 0.0, 1.0)), 1.0);
    }`,
});
scene.add(new THREE.Mesh(geo, terrainMat));

/* Floating survey dust for depth. */
{
  const n = isSmall ? 600 : 1400, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = (Math.random() - 0.5) * 60; arr[i * 3 + 1] = Math.random() * 14 + 1; arr[i * 3 + 2] = (Math.random() - 0.5) * 60; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const dust = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9fd8cf, size: 0.05, transparent: true, opacity: 0.45, depthWrite: false }));
  dust.name = 'dust';
  scene.add(dust);
}

/* Pins: the three files the Atlas discovers. */
const PIN_XZ = [[-7, 3], [3.5, -5], [8, 5.5]];
const pins = PIN_XZ.map(([x, z]) => {
  const y = height(x, z);
  const group = new THREE.Group(); group.position.set(x, y, z);
  const accent = new THREE.Color(0xff7a2f);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 4, 8, 1, true), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
  beam.position.y = 2;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffd2b0 }));
  head.position.y = 4;
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 16), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.position.y = 4;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 48), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05;
  group.add(beam, head, halo, ring);
  group.scale.setScalar(0.0001);
  scene.add(group);
  return { group, ring, halo, head, show: 0 };
});

/* Route: tube draped over the terrain through the three pins. */
const routePts = [];
{
  const ctrl = [[-12, 9], ...PIN_XZ.slice(0, 1), [-2, -3], PIN_XZ[1], [7, -1], PIN_XZ[2], [13, 9]];
  const flat = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  for (const p of flat.getPoints(220)) routePts.push(new THREE.Vector3(p.x, height(p.x, p.z) + 0.12, p.z));
}
const routeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(routePts), 600, 0.06, 8, false);
const route = new THREE.Mesh(routeGeo, new THREE.MeshBasicMaterial({ color: 0xff7a2f, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
route.geometry.setDrawRange(0, 0);
scene.add(route);
const routeTotal = routeGeo.index.count;

/* ───────────────────────── camera keyframes ───────────────────────── */
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const pinPos = i => pins[i].group.position;
const KEYS = [
  { pos: v(0, 13, 24), look: v(0, 0, -2) },                                   // hero
  { pos: v(-2, 17, 17), look: v(0, 0, 0) },                                   // 0 · request (overview)
  { pos: v(-12.5, 5.5, 9.5), look: pinPos(0).clone().add(v(0, 2, 0)) },        // 1 · atlas → cli.py
  { pos: v(13, 7, 3.5), look: pinPos(1).clone().lerp(pinPos(2), 0.5).add(v(0, 1.5, 0)) }, // 2 · co-change
  { pos: v(1, 21, 15), look: v(1, 0, 0) },                                    // 3 · route overview
  { pos: v(0, 7, 30), look: v(0, 3, -20) },                                   // outro: horizon
];

const camPos = KEYS[0].pos.clone(), camLook = KEYS[0].look.clone();
const tgtPos = new THREE.Vector3(), tgtLook = new THREE.Vector3();
const smooth = t => t * t * (3 - 2 * t);

function sampleKeys(u) {
  const i = Math.min(KEYS.length - 2, Math.floor(u));
  const t = smooth(Math.min(1, Math.max(0, u - i)));
  tgtPos.copy(KEYS[i].pos).lerp(KEYS[i + 1].pos, t);
  tgtLook.copy(KEYS[i].look).lerp(KEYS[i + 1].look, t);
}

/* u ∈ [0,5]: 0→1 hero→atlas start, 1→4 inside the pinned atlas story, 4→5 afterwards. */
const atlas = document.getElementById('atlas');
function scrollU() {
  const y = scrollY, top = atlas.offsetTop, span = atlas.offsetHeight - innerHeight;
  if (y < top) return Math.max(0, y / Math.max(1, top));
  if (y < top + span) return 1 + (3 * (y - top)) / span;
  return 4 + Math.min(1, (y - top - span) / (innerHeight * 1.4));
}

/* Inside the atlas, hold each camera key for its step and fly between step centres. */
function camU(u) {
  if (u < 1 || u >= 4) return u;
  const s = ((u - 1) * 4) / 3; // 0..4 across the four steps
  return 1 + Math.min(3, Math.max(0, s - 0.5));
}

/* ───────────────────────── labels ───────────────────────── */
const labels = [...document.querySelectorAll('.pin-label')];
const tmp = new THREE.Vector3();
function placeLabels(u) {
  pins.forEach((p, i) => {
    const el = labels[i];
    tmp.copy(p.group.position); tmp.y += 4.6 * p.group.scale.y;
    tmp.project(camera);
    const vis = p.show > 0.6 && u < 4.6 && tmp.z < 1;
    el.style.opacity = vis ? String(Math.min(1, (p.show - 0.6) * 2.5) * (u > 4.2 ? Math.max(0, (4.6 - u) / 0.4) : 1)) : '0';
    el.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * innerWidth}px, ${(-tmp.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -120%)`;
  });
}

/* ───────────────────────── loop ───────────────────────── */
const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
addEventListener('pointermove', e => { pointer.x = e.clientX / innerWidth - 0.5; pointer.y = e.clientY / innerHeight - 0.5; }, { passive: true });

const clock = new THREE.Clock();
let first = true;
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;
  const u = scrollU();

  sampleKeys(camU(u));
  // idle drift + pointer parallax
  pointer.sx += (pointer.x - pointer.sx) * 0.05; pointer.sy += (pointer.y - pointer.sy) * 0.05;
  tgtPos.x += Math.sin(t * 0.12) * 0.8 + pointer.sx * 2.2;
  tgtPos.y += Math.cos(t * 0.1) * 0.3 - pointer.sy * 1.2;
  const k = reduceMotion ? 1 : 1 - Math.pow(0.0015, dt);
  camPos.lerp(tgtPos, k); camLook.lerp(tgtLook, k);
  camera.position.copy(camPos); camera.lookAt(camLook);

  // pins appear as the story reaches them
  const want = [u > 1.75 ? 1 : 0, u > 2.5 ? 1 : 0, u > 2.65 ? 1 : 0];
  pins.forEach((p, i) => {
    p.show += (want[i] - p.show) * (reduceMotion ? 1 : 1 - Math.pow(0.002, dt));
    const s = Math.max(0.0001, p.show);
    p.group.scale.set(s, s, s);
    const pulse = (t * 0.8 + i * 0.33) % 1;
    p.ring.scale.setScalar(1 + pulse * 5);
    p.ring.material.opacity = (1 - pulse) * 0.9 * p.show;
    p.halo.scale.setScalar(1 + Math.sin(t * 3 + i) * 0.12);
    p.head.position.y = p.halo.position.y = 4 + Math.sin(t * 1.5 + i) * 0.12;
  });

  // route draws itself in step 3
  const rp = Math.min(1, Math.max(0, (u - 3.25) / 0.6));
  route.geometry.setDrawRange(0, Math.floor(routeTotal * rp / 3) * 3);

  // focus glow follows the pin the camera is studying
  const focusIdx = u < 2.5 ? 0 : 1;
  uniforms.uFocus.value.lerp(focusIdx === 0 ? pinPos(0) : pinPos(1).clone().lerp(pinPos(2), 0.5), 0.05);
  uniforms.uFocusAmt.value += ((u > 1.4 && u < 3.4 ? 1 : 0) - uniforms.uFocusAmt.value) * 0.05;
  uniforms.uScan.value = (t * 7) % 26;
  uniforms.uDim.value = Math.min(0.55, Math.max(0, (u - 4) * 0.55));
  uniforms.uTime.value = t;

  const dust = scene.getObjectByName('dust');
  dust.rotation.y = t * 0.01;

  renderer.render(scene, camera);
  placeLabels(u);
  if (first) { first = false; document.body.classList.add('ready'); }
  if (!reduceMotion) requestAnimationFrame(frame);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  if (reduceMotion) frame();
});
if (reduceMotion) addEventListener('scroll', () => requestAnimationFrame(frame), { passive: true });
frame();

/* ───────────────────────── DOM choreography ───────────────────────── */
initMotion();

function initMotion() {
  const { gsap, ScrollTrigger, MotionPathPlugin, Lenis } = window;
  // story steps (pure scroll-position logic, works without GSAP too)
  const steps = [...document.querySelectorAll('.step')];
  const bar = document.querySelector('.story-progress i');
  const updateSteps = () => {
    const u = scrollU();
    const idx = u < 0.85 ? -1 : Math.min(3, Math.max(0, Math.floor(((u - 1) * 4) / 3)));
    steps.forEach((s, i) => s.classList.toggle('active', i === idx));
    if (bar) bar.style.transform = `scaleY(${Math.min(1, Math.max(0, (u - 1) / 3))})`;
  };
  addEventListener('scroll', updateSteps, { passive: true }); updateSteps();

  if (!gsap || reduceMotion) { document.querySelectorAll('.reveal, .split').forEach(e => e.style.opacity = 1); return; }
  gsap.registerPlugin(ScrollTrigger, MotionPathPlugin);

  if (Lenis) {
    const lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9 });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add(time => lenis.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);
    document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
      const id = a.getAttribute('href'); if (id.length < 2) return;
      e.preventDefault(); lenis.scrollTo(id, { duration: 1.6 });
    }));
  }

  // headline word reveal
  document.querySelectorAll('.split').forEach(h => {
    h.innerHTML = h.innerHTML.split(/(<br\s*\/?>)/).map(part => part.startsWith('<br') ? part
      : part.replace(/(<em>|<\/em>)|([^\s<>]+)/g, (m, tag, word) => tag ? tag : `<span class="w"><span>${word}</span></span>`)).join('');
    h.style.opacity = 1;
    gsap.from(h.querySelectorAll('.w > span'), {
      yPercent: 115, rotate: 4, duration: 1.3, ease: 'expo.out', stagger: 0.06, delay: h.closest('.hero') ? 0.35 : 0,
      scrollTrigger: h.closest('.hero') ? undefined : { trigger: h, start: 'top 80%' },
    });
  });

  gsap.utils.toArray('.reveal').forEach((el, i) => {
    const hero = el.closest('.hero');
    gsap.fromTo(el, { opacity: 0, y: 28, filter: 'blur(6px)' }, {
      opacity: 1, y: 0, filter: 'blur(0px)', duration: 1.1, ease: 'power3.out',
      delay: hero ? 0.8 + i * 0.08 : 0,
      scrollTrigger: hero ? undefined : { trigger: el, start: 'top 85%' },
    });
  });

  // ledger: bar fill, counter, rows
  const ledger = document.querySelector('.ledger');
  const tl = gsap.timeline({ scrollTrigger: { trigger: ledger, start: 'top 75%' } });
  tl.from(ledger, { opacity: 0, y: 60, rotateX: 18, duration: 1.1, ease: 'power3.out' })
    .fromTo('.ledger .bar i', { scaleX: 0 }, { scaleX: 0.82, duration: 1.6, ease: 'power2.inOut' }, '-=0.4')
    .from('.ledger li', { opacity: 0, x: 30, duration: 0.6, stagger: 0.12, ease: 'power2.out' }, '<0.1');
  const count = ledger.querySelector('.count'), obj = { n: 0 };
  tl.to(obj, { n: +count.dataset.to, duration: 1.6, ease: 'power2.inOut', onUpdate: () => (count.textContent = Math.round(obj.n).toLocaleString()) }, 1.0);

  // tilt on pointer
  document.querySelectorAll('.tilt').forEach(card => {
    card.addEventListener('pointermove', e => {
      const r = card.getBoundingClientRect();
      gsap.to(card, { rotateY: ((e.clientX - r.left) / r.width - 0.5) * 10, rotateX: -((e.clientY - r.top) / r.height - 0.5) * 10, duration: 0.6, ease: 'power3.out' });
    });
    card.addEventListener('pointerleave', () => gsap.to(card, { rotateX: 0, rotateY: 0, duration: 0.9, ease: 'elastic.out(1,0.5)' }));
  });

  // hunks: deal in, then decide
  const htl = gsap.timeline({ scrollTrigger: { trigger: '.hunks', start: 'top 70%' } });
  htl.fromTo('.hunk', { opacity: 0, y: 80, rotateX: -25, transformPerspective: 1200 },
    { opacity: 1, y: 0, rotateX: 0, duration: 1, stagger: 0.18, ease: 'power3.out' });
  document.querySelectorAll('.hunk').forEach((h, i) => {
    htl.add(() => h.classList.add('decided'), 1.3 + i * 0.45);
    if (h.dataset.verdict === 'reject') htl.to(h, { opacity: 0.45, x: 14, scale: 0.98, duration: 0.6, ease: 'power3.out' }, 1.3 + i * 0.45);
  });
  htl.fromTo('.shadow-badge', { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: 0.6, ease: 'back.out(2)' }, '+=0.3');

  // relay: packet fails at primary, reroutes through fallback
  const relay = document.querySelector('.relay');
  const rtl = gsap.timeline({ repeat: -1, repeatDelay: 1.2, paused: true });
  rtl.set('.relay', { className: 'relay glass' })
    .set('.relay-log span', { opacity: 0, y: 8 })
    .fromTo('.packet', { opacity: 1 }, { duration: 1.4, ease: 'power1.inOut', motionPath: { path: '#relay-path', align: '#relay-path', alignOrigin: [0.5, 0.5], start: 0, end: 0.5 } })
    .add(() => relay.classList.add('fail'))
    .to('.relay-log span:nth-child(1)', { opacity: 1, y: 0, duration: 0.3 })
    .to('.packet', { opacity: 0, duration: 0.2 }, '+=0.5')
    .add(() => relay.classList.add('relayed'))
    .fromTo('.packet', { opacity: 1 }, { duration: 2, ease: 'power1.inOut', motionPath: { path: '#relay-path-2', align: '#relay-path-2', alignOrigin: [0.5, 0.5], start: 0, end: 1 } })
    .to('.relay-log span:nth-child(2)', { opacity: 1, y: 0, duration: 0.3 }, '-=1.2')
    .add(() => relay.classList.add('done'))
    .to('.relay-log span:nth-child(3)', { opacity: 1, y: 0, duration: 0.3 });
  ScrollTrigger.create({ trigger: relay, start: 'top 80%', end: 'bottom top', onToggle: s => (s.isActive ? rtl.play() : rtl.pause()) });

  gsap.from('.card', { scrollTrigger: { trigger: '.cards', start: 'top 80%' }, opacity: 0, y: 70, rotateY: -12, duration: 1, stagger: 0.15, ease: 'power3.out' });
}
