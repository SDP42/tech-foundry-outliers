// The story film. Every frame is a pure function of time, so any range can be rendered on its own: __load(film); __frame(t).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { districts } from '../../site/src/three/twin.js';
import twin from '../../site/src/twin.json';

const $ = s => document.querySelector(s), W = 1920, H = 1080, TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k, smooth = k => { k = clamp(k); return k * k * (3 - 2 * k); };
const ramp = (t, from, dur = .6) => smooth((t - from) / dur), pop = (t, from, dur = .55) => { const k = clamp((t - from) / dur); return k <= 0 ? 0 : 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2; };
const rnd = n => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
const V = (x, y, z) => new THREE.Vector3(x, y, z), col = c => new THREE.Color(c);

const renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: true, preserveDrawingBuffer: true }); renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, W / H, .1, 120);
scene.background = col('#10191b'); scene.fog = new THREE.Fog('#10191b', 22, 60);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }));
const bloom = new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), .45, .6, .9); composer.addPass(new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(new OutputPass());
const sky = new THREE.HemisphereLight('#bcd6de', '#0d1516', 1), sun = new THREE.DirectionalLight('#fff0dc', 2); scene.add(sky, sun, sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = .03; Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, far: 50 });

const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .7, ...o }), glow = (c, k = 1.6) => new THREE.MeshStandardMaterial({ color: '#000', emissive: c, emissiveIntensity: k });
const mesh = (g, m, x = 0, y = 0, z = 0, parent) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; parent?.add(o); return o; };
const box = (w, h, d, m, x, y, z, p, r = .04) => mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), m, x, y, z, p);
const group = p => { const g = new THREE.Group(); (p ?? scene).add(g); return g; };
const cam = (t, keys, sway = .05) => { // [time, position, target]
  let i = keys.findIndex(k => k[0] > t); if (i < 0) i = keys.length; const a = keys[Math.max(0, i - 1)], b = keys[Math.min(keys.length - 1, i)], k = a === b ? 0 : smooth((t - a[0]) / (b[0] - a[0]));
  const p = a[1].map((v, n) => mix(v, b[1][n], k)), q = a[2].map((v, n) => mix(v, b[2][n], k));
  camera.position.set(p[0] + Math.sin(t * .6) * sway, p[1] + Math.cos(t * .47) * sway, p[2]); camera.lookAt(...q); camera.updateMatrixWorld();
};

/* ── words on screen ── */
const tags = new Map(); let used = new Set();
function tag(key, text, pos, show = 1, color = '', chip = false) {
  let el = tags.get(key); if (!el) { el = document.createElement('div'); $('#tags').append(el); tags.set(key, el); }
  used.add(key); const v = pos.clone().project(camera); el.className = 'tag' + (chip ? ' chip' : ''); el.textContent = text; el.style.color = chip ? '' : color; el.style.opacity = v.z < 1 ? clamp(show) : 0;
  el.style.transform = `translate(${(v.x * .5 + .5) * W}px,${(-v.y * .5 + .5) * H}px) translate(-50%,-100%) scale(${mix(.7, 1, clamp(show))})`;
}
function title(big, small, t, from, to, mid = false) {
  const el = $('#title'), a = ramp(t, from, .7), z = ramp(t, to - .45, .45); if (t < from || t > to) return;
  el.style.display = ''; el.className = mid ? 'mid' : ''; el.children[0].textContent = big; el.children[1].textContent = small;
  el.style.opacity = a * (1 - z); el.style.transform = `perspective(1400px) rotateX(${(1 - a) * 38}deg) translateY(${(1 - a) * 60 - z * 40}px)`; el.children[0].style.letterSpacing = `${mix(.06, -.02, a)}em`;
}

/* ── the city of files ── */
const P = .46, files = twin.files.map((f, i) => ({ ...f, i, d: districts.findIndex(d => d.test(f.p)) })), city = group(), req = twin.requests[0].picks.map(p => p.f);
const ring = n => { const out = [[0, 0]], D = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]; for (let r = 1; out.length < n; r++) for (let s = 0; s < 6; s++) for (let k = 0; k < r; k++) out.push([D[(s + 4) % 6][0] * r + D[s][0] * k, D[(s + 4) % 6][1] * r + D[s][1] * k]); return out.slice(0, n); };
districts.forEach((d, k) => {
  const list = files.filter(f => f.d === k).sort((a, b) => b.c - a.c), at = ring(list.length), R = Math.sqrt(list.length) * P * .56 + .38;
  list.forEach((f, n) => { const [q, r] = at[n]; f.x = d.at[0] + P * (q + r / 2); f.z = d.at[1] + P * r * .866; f.h = .08 + Math.sqrt(f.c) * .13; f.r = .1 + Math.min(.11, Math.sqrt(f.s) * .014); });
  [[R + .28, .12, '#15292d'], [R, .24, '#1d3a3e']].forEach(([a, h, c]) => mesh(new THREE.CylinderGeometry(a, a + .06, h, 6).rotateY(Math.PI / 6), std(c), d.at[0], -.24 + h / 2, d.at[1], city));
});
mesh(new THREE.CircleGeometry(40, 64).rotateX(-Math.PI / 2), std('#111d20', { roughness: 1 }), 0, -.25, 0, city);
const grid = new THREE.PolarGridHelper(16, 12, 16, 90, '#294347', '#1f3438'); grid.position.y = -.24; city.add(grid);
const towers = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, .5, 0), std('#fff', { roughness: .5 }), files.length); towers.castShadow = towers.receiveShadow = true; towers.frustumCulled = false; city.add(towers);
const M = new THREE.Matrix4(), C = new THREE.Color(), base = districts.map(d => col(d.color)), dark = col('#1c3034');
function drawCity(grow, lit) { files.forEach((f, i) => { towers.setMatrixAt(i, M.makeScale(f.r, Math.max(.001, f.h * grow(f, i)), f.r).setPosition(f.x, 0, f.z)); const l = lit(f, i); towers.setColorAt(i, C.copy(dark).lerp(base[f.d], Math.min(1, l)).multiplyScalar(Math.max(1, l))); }); towers.instanceMatrix.needsUpdate = towers.instanceColor.needsUpdate = true; }
const beams = req.map(i => { const f = files[i], m = mesh(new THREE.CylinderGeometry(.07, .07, 9, 12, 1, true).translate(0, 4.5, 0), new THREE.MeshBasicMaterial({ color: districts[f.d].color, transparent: true, opacity: .5, depthWrite: false, blending: THREE.AdditiveBlending }), f.x, f.h, f.z, city); m.castShadow = false; return m; });
const tops = req.map(i => V(files[i].x, files[i].h, files[i].z)), home = req.findIndex(i => files[i].p === 'src/flask/cli.py');
const arcs = tops.map((a, k) => { if (k === home) return; const b = tops[home], m = a.clone().lerp(b, .5); m.y += 2.2; const o = mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(b, m, a), 64, .035, 8), glow('#ffd9a0', 1.8), 0, 0, 0, city); o.castShadow = false; return o; }).filter(Boolean);
const draw = (o, k) => { o.visible = k > 0; o.geometry.setDrawRange(0, Math.floor(o.geometry.index.count * clamp(k) / 3) * 3); };
// the lost agent: a small robot with a lamp
function robot(p, c = '#ff8a4c') { const g = group(p); box(.5, .42, .42, std('#e9e4d4'), 0, .5, 0, g, .12); box(.4, .2, .04, std('#10191b', { roughness: .3 }), 0, .52, .21, g, .05); const eyes = [-.09, .09].map(x => mesh(new THREE.SphereGeometry(.035, 12, 12), glow(c, 3), x, .52, .235, g)); box(.34, .24, .3, std('#b9c4c0'), 0, .16, 0, g, .09); mesh(new THREE.CylinderGeometry(.012, .012, .16), std('#b9c4c0'), 0, .78, 0, g); const tip = mesh(new THREE.SphereGeometry(.04, 12, 12), glow(c, 3), 0, .88, 0, g); g.userData = { eyes, tip }; return g; }
const bot = robot(city), lamp = new THREE.SpotLight('#ffb27a', 90, 9, .42, .6, 1.4); city.add(lamp, lamp.target);

/* ── Maya's room ── */
const room = group(), wall = std('#2a3f45', { roughness: 1 }); mesh(new THREE.PlaneGeometry(30, 14), wall, 0, 5, -2.6, room); mesh(new THREE.PlaneGeometry(30, 20).rotateX(-Math.PI / 2), std('#3a2d27', { roughness: .9 }), 0, -1.5, 4, room);
const wood = std('#8a5a3c'), cream = std('#e9e4d4'); box(6.4, .16, 2.5, wood, 0, 0, 0, room); [[-3, -1], [3, -1], [-3, 1], [3, 1]].forEach(([x, z]) => box(.16, 1.5, .16, wood, x, -.8, z, room));
const pane = mesh(new THREE.PlaneGeometry(3.6, 2.8), new THREE.MeshBasicMaterial(), 2.9, 2.9, -2.55, room); pane.castShadow = false;
[[2.9, 4.36, 3.9, .14], [2.9, 1.44, 4.1, .18], [1.05, 2.9, .14, 3], [4.75, 2.9, .14, 3], [2.9, 2.9, .07, 2.9], [2.9, 2.9, 3.7, .07]].forEach(([x, y, w, h]) => box(w, h, .14, cream, x, y, -2.5, room));
const moon = mesh(new THREE.SphereGeometry(.26, 32, 32), glow('#fff3d0', 1.5), 3.8, 3.75, -2.5, room); moon.scale.z = .1; const sunrise = mesh(new THREE.SphereGeometry(.42, 32, 32), glow('#ffb56b', 2), 2.2, 1.6, -2.5, room); sunrise.scale.z = .1;
const windows = []; for (let i = 0; i < 9; i++) { const h = .5 + rnd(i) * .9, x = 1.3 + i * .4; box(.36, h, .02, std('#16262b'), x, 1.5 + h / 2, -2.535, room, .005); for (let k = 0; k < 5; k++) if (rnd(i * 9 + k) > .45) { const w = mesh(new THREE.PlaneGeometry(.05, .06), glow('#ffd48a', 1.6), x - .09 + (k % 2) * .18, 1.66 + (k >> 1) * .2 * h, -2.52, room); w.castShadow = false; if (w.position.y < 1.45 + h) windows.push(w); else w.visible = false; } }
box(2.5, .1, .5, wood, -3.1, 2.7, -2.3, room); for (let i = 0; i < 11; i++) { const h = .5 + rnd(i + 40) * .3; const b = box(.13 + rnd(i) * .07, h, .34, std(['#ff8a4c', '#62b6d9', '#6fcf97', '#e6cf9a', '#c8664f'][i % 5]), -4.15 + i * .2, 2.75 + h / 2, -2.3, room, .02); if (i === 10) b.rotation.z = -.22; }
const clock = group(room); clock.position.set(-.6, 3.6, -2.52); mesh(new THREE.CylinderGeometry(.48, .48, .08, 40).rotateX(Math.PI / 2), cream, 0, 0, 0, clock); mesh(new THREE.CylinderGeometry(.41, .41, .02, 40).rotateX(Math.PI / 2), std('#10191b'), 0, 0, .045, clock); const hands = [[.22, .045], [.34, .028]].map(([l, w]) => { const g = group(clock); g.position.z = .07; box(w, l, .02, glow('#f0ead8', .8), 0, l / 2, 0, g, .005); return g; });
const stand = group(room); stand.position.set(-2.4, .08, -.3); mesh(new THREE.CylinderGeometry(.3, .34, .07, 32), std('#c8664f'), 0, .03, 0, stand); const arm = mesh(new THREE.CylinderGeometry(.03, .03, 1.3), std('#d9d3c2'), .14, .66, 0, stand); arm.rotation.z = -.2; const shade = mesh(new THREE.ConeGeometry(.36, .42, 32, 1, true), std('#ff8a4c', { side: THREE.DoubleSide, emissive: '#ff8a4c' }), .34, 1.34, 0, stand); shade.rotation.z = -.25; const bulb = new THREE.PointLight('#ffb777', 14, 9, 1.6); bulb.position.set(.42, 1.1, .25); stand.add(bulb);
mesh(new THREE.CylinderGeometry(.16, .14, .34, 32), std('#62b6d9'), 1.75, .25, .35, room); mesh(new THREE.TorusGeometry(.1, .028, 12, 24), std('#62b6d9'), 1.93, .26, .35, room);
const pot = group(room); pot.position.set(2.6, .08, -.5); mesh(new THREE.CylinderGeometry(.25, .18, .36, 24), std('#e6cf9a'), 0, .18, 0, pot); for (let i = 0; i < 9; i++) { const l = mesh(new THREE.SphereGeometry(.12, 12, 10), std('#5fae7f'), 0, .62, 0, pot); l.scale.set(.5, 2.4, .3); l.rotation.set(Math.sin(i * 2.4) * .6, i, Math.cos(i * 2.4) * .6); l.position.add(V(-Math.cos(i * 2.4) * .16, rnd(i) * .1, Math.sin(i * 2.4) * .16)); }
const laptop = group(room); laptop.position.set(0, .08, -.15); box(1.9, .07, 1.2, std('#aab4b2', { metalness: .4, roughness: .4 }), 0, .035, .2, laptop); const lid = group(laptop); lid.position.set(0, .07, -.38); box(1.9, 1.25, .06, std('#aab4b2', { metalness: .4, roughness: .4 }), 0, .62, 0, lid);
const sc = document.createElement('canvas'); sc.width = 1024; sc.height = 640; const sx = sc.getContext('2d'), screenMap = new THREE.CanvasTexture(sc); screenMap.colorSpace = THREE.SRGBColorSpace; screenMap.anisotropy = 8;
const screen = mesh(new THREE.PlaneGeometry(1.78, 1.12), new THREE.MeshBasicMaterial({ map: screenMap, toneMapped: false }), 0, .62, .035, lid); screen.castShadow = false; const shine = new THREE.PointLight('#8fc7d6', 5, 5, 1.6); shine.position.set(0, .9, .9); laptop.add(shine);
// Maya, seen over the shoulder
const maya = group(room); maya.position.set(-.95, -.35, 1.75); const skin = std('#b97a55'), hair = std('#231815', { roughness: .85 }), hoodie = std('#d9663a', { roughness: .95 });
const torso = mesh(new THREE.CapsuleGeometry(.5, .75, 8, 24), hoodie, 0, .25, 0, maya); torso.scale.z = .72; mesh(new THREE.TorusGeometry(.27, .12, 14, 28).rotateX(Math.PI / 2), hoodie, 0, .93, 0, maya); mesh(new THREE.CylinderGeometry(.13, .14, .3, 16), skin, 0, .98, 0, maya);
const head = group(maya); head.position.set(0, 1.08, 0); mesh(new THREE.SphereGeometry(.34, 32, 32), skin, 0, .3, -.02, head).scale.set(.92, 1.05, .95); mesh(new THREE.SphereGeometry(.385, 32, 32, 0, TAU, 0, 1.9), hair, 0, .33, .05, head).rotation.x = .5; mesh(new THREE.SphereGeometry(.19, 24, 24), hair, 0, .68, .2, head); [-1, 1].forEach(s => mesh(new THREE.SphereGeometry(.07, 12, 12), skin, s * .32, .27, -.02, head));
const limb = (a, b, r, m) => { const o = mesh(new THREE.CapsuleGeometry(r, 1, 6, 16), m, 0, 0, 0, maya); o.userData.set = (p, q) => { const d = q.clone().sub(p), l = d.length(); o.position.copy(p).addScaledVector(d, .5); o.scale.set(1, l / (1 + r * 2), 1); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); }; o.userData.set(a, b); return o; };
const arms = [-1, 1].map(s => ({ s, up: limb(V(0, 0, 0), V(0, 1, 0), .15, hoodie), low: limb(V(0, 0, 0), V(0, 1, 0), .12, hoodie), hand: mesh(new THREE.SphereGeometry(.13, 16, 16), skin, 0, 0, 0, maya) }));
function pose(k, t) { arms.forEach(({ s, up, low, hand }) => { const tap = Math.sin(t * 17 + s) * .025 * (1 - k), sh = V(s * .5, .72, 0), el = V(s * .8, mix(.35, .95, k), mix(-.5, -.35, k)), ha = V(mix(s * .3 + .6, s * .36, k), mix(.55, 1.45, k) + tap, mix(-1.35, -.1, k)); up.userData.set(sh, el); low.userData.set(el, ha); hand.position.copy(ha); }); }
const notes = ['Tests: 3 failed', 'Docs: out of date', 'Which files changed?'].map((text, i) => { const c = document.createElement('canvas'); c.width = 640; c.height = 250; const x = c.getContext('2d'); x.fillStyle = ['#ff6f61', '#ffc46b', '#f0ead8'][i]; x.fillRect(0, 0, 640, 250); x.fillStyle = '#10191b'; x.font = '700 56px system-ui'; x.textAlign = 'center'; x.fillText(text, 320, 143); const m = new THREE.CanvasTexture(c); m.colorSpace = THREE.SRGBColorSpace; const o = mesh(new THREE.BoxGeometry(1.5, .586, .03), new THREE.MeshBasicMaterial({ map: m, toneMapped: false }), 0, 0, 0, room); return o; });
function laptopScreen(fn) { sx.fillStyle = '#0c1315'; sx.fillRect(0, 0, 1024, 640); sx.fillStyle = '#1b2a2d'; sx.fillRect(0, 0, 1024, 60); ['#ff6f61', '#ffc46b', '#7fd6a2'].forEach((c, i) => { sx.fillStyle = c; sx.beginPath(); sx.arc(34 + i * 32, 30, 9, 0, 7); sx.fill(); }); fn(sx); screenMap.needsUpdate = true; }
const bubble = (x, text, y, me, k = 1) => { x.globalAlpha = clamp(k); x.font = '600 42px system-ui'; const w = x.measureText(text).width + 56, l = me ? 984 - w : 40; x.fillStyle = me ? '#ff8a4c' : '#24393d'; x.beginPath(); x.roundRect(l, y, w, 88, 22); x.fill(); x.fillStyle = me ? '#241004' : '#f0ead8'; x.fillText(text, l + 28, y + 58); x.globalAlpha = 1; };
function light(day) { // 0 = night, 1 = morning
  sky.intensity = mix(.5, 1.5, day); sky.color.set('#7fa4c4').lerp(col('#ffe9cf'), day); sun.intensity = mix(.5, 3, day); sun.color.set('#8fb4e0').lerp(col('#ffd0a0'), day); sun.position.set(6, 7, 5); sun.target.position.set(0, 0, 0);
  pane.material.color.set('#16294a').lerp(col('#ffc79a'), day); moon.visible = day < .5; moon.position.y = 3.75 + day * 2; sunrise.visible = day > .3; sunrise.position.y = mix(.9, 2.75, day); windows.forEach(w => { w.material.emissiveIntensity = 1.6 * (1 - day); }); wall.color.set('#25383f').lerp(col('#6c8a8a'), day);
}

/* ── TrueFoundry: the gateway, then the TrueForge loop behind it ── */
const tf = group(); mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), std('#111d20', { roughness: 1 }), 0, -4.6, -10, tf);
const gate = group(tf); const gateRing = mesh(new THREE.TorusGeometry(2.1, .2, 6, 6), std('#ff8a4c', { roughness: .35, emissive: '#ff8a4c', emissiveIntensity: .35 }), 0, 0, 0, gate), gateIn = mesh(new THREE.TorusGeometry(1.72, .035, 8, 6), glow('#ffd9a0', 2), 0, 0, 0, gate), veil = mesh(new THREE.CircleGeometry(1.7, 6), new THREE.MeshBasicMaterial({ color: '#ff8a4c', transparent: true, opacity: .13, side: THREE.DoubleSide, depthWrite: false }), 0, 0, 0, gate); veil.castShadow = false;
const apps = [-1.9, 0, 1.9].map((y, i) => { const g = group(tf); g.position.set(-6.2, y, 0); box(1.5, 1, .22, std('#24464c'), 0, 0, 0, g, .1); box(1.3, .14, .05, std(['#62b6d9', '#6fcf97', '#e6cf9a'][i]), 0, .32, .12, g, .02); [.02, -.16, -.34].forEach((yy, k) => box(.9 - k * .2, .08, .04, std('#a9b5b0'), -.15 + k * -.1, yy, .12, g, .02)); return g; });
const gear = (p, c, r = .5) => { const g = group(p), m = std(c, { metalness: .3, roughness: .4 }); mesh(new THREE.TorusGeometry(r * .68, r * .24, 12, 32), m, 0, 0, 0, g); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, b = box(r * .3, r * .34, r * .36, m, Math.cos(a) * r, Math.sin(a) * r, 0, g, .03); b.rotation.z = a - Math.PI / 2; } return g; };
const right = ['Models', 'Tools', 'Agents'].map((n, i) => { const g = group(tf); g.position.set(5.6, 2.2 - i * 2.2, 0); g.userData.name = n; return g; });
const brain = [0, 1, 2].map(i => mesh(new THREE.IcosahedronGeometry([.42, .3, .24][i], 1), std(['#62b6d9', '#8fd0ea', '#3f8fb3'][i], { flatShading: true, roughness: .4 }), [-.2, .42, .2][i], [0, .26, -.36][i], 0, right[0])); const gears = [gear(right[1], '#e6cf9a', .42), gear(right[1], '#c9a85f', .28)]; gears[0].position.x = -.2; gears[1].position.set(.43, .34, 0); const crew = [-.36, .36].map(x => { const r = robot(right[2], x < 0 ? '#ff8a4c' : '#7fd6a2'); r.position.set(x, -.45, 0); r.scale.setScalar(.95); return r; });
const flows = []; apps.forEach((a, i) => right.forEach((b, j) => flows.push(new THREE.CatmullRomCurve3([a.position.clone().add(V(.8, 0, 0)), V(-2.8, a.position.y * .35, 0), V(0, (i - 1) * .35 + (j - 1) * .2, 0), V(2.8, b.position.y * .4, 0), b.position.clone().add(V(-.8, 0, 0))]))));
const lines = flows.map(c => { const m = mesh(new THREE.TubeGeometry(c, 60, .014, 5), new THREE.MeshBasicMaterial({ color: '#4d6a6e' }), 0, 0, 0, tf); m.castShadow = false; return m; });
const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(.075, 12, 12), new THREE.MeshBasicMaterial({ color: '#ffd9a0' }), 54); dots.frustumCulled = false; tf.add(dots);
const loop = group(tf); loop.position.set(0, 0, -17); const track = mesh(new THREE.TorusGeometry(2.3, .07, 12, 100), std('#3f5f64'), 0, 0, 0, loop), runner = mesh(new THREE.SphereGeometry(.17, 24, 24), glow('#ff8a4c', 4), 0, 0, 0, loop);
const trail = Array.from({ length: 16 }, (_, i) => mesh(new THREE.SphereGeometry(.15 - i * .008, 12, 12), new THREE.MeshBasicMaterial({ color: '#ff8a4c', transparent: true, opacity: .5 - i * .03 }), 0, 0, 0, loop));
const stations = [['Think', Math.PI / 2], ['Use a tool', Math.PI / 2 - TAU / 3], ['Read the result', Math.PI / 2 - TAU * 2 / 3]].map(([n, a], i) => { const g = group(loop); g.position.set(Math.cos(a) * 2.3, Math.sin(a) * 2.3, 0); g.userData = { n, a }; const plate = mesh(new THREE.CylinderGeometry(.68, .68, .16, 6).rotateX(Math.PI / 2), std('#1d3a3e', { emissive: '#ff8a4c', emissiveIntensity: 0 }), 0, 0, 0, g); g.userData.plate = plate; const ic = group(g); ic.position.z = .32; if (i === 0) mesh(new THREE.IcosahedronGeometry(.32, 1), std('#62b6d9', { flatShading: true, roughness: .4 }), 0, 0, 0, ic); if (i === 1) gear(ic, '#e6cf9a', .28); if (i === 2) { box(.42, .54, .05, std('#f0ead8'), 0, 0, 0, ic, .03); [.14, .02, -.1].forEach(y => box(.28, .04, .03, std('#62807f'), 0, y, .03, ic, .01)); } g.userData.icon = ic; return g; });
const editor = group(tf); editor.position.copy(loop.position); const frameM = std('#24464c', { roughness: .5 }); box(8.6, .5, .3, frameM, 0, 3.75, 0, editor, .1); box(8.6, .3, .3, frameM, 0, -3.5, 0, editor, .08); box(.5, 7.1, .3, frameM, -4.1, .1, 0, editor, .08); box(.26, 7.1, .3, frameM, 4.2, .1, 0, editor, .08); ['#ff6f61', '#ffc46b', '#7fd6a2'].forEach((c, i) => mesh(new THREE.SphereGeometry(.08, 16, 16), glow(c, .8), -3.95 + i * .25, 3.75, .16, editor));

/* ── props beside the task recordings ── */
const prop = group(), stageDisc = mesh(new THREE.CylinderGeometry(2.1, 2.2, .2, 6), std('#1d3a3e'), 0, -.1, 0, prop); mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), std('#111d20', { roughness: 1 }), 0, -.22, 0, prop);
const pA = group(prop), shell = box(2.3, 1.05, .8, std('#24464c', { emissive: '#7fd6a2', emissiveIntensity: 0 }), 0, 1.25, 0, pA, .4), knob = mesh(new THREE.SphereGeometry(.44, 40, 40), std('#f0ead8', { roughness: .35 }), 0, 1.25, .35, pA); mesh(new THREE.CylinderGeometry(.14, .2, .8, 20), std('#33464a'), 0, .4, 0, pA);
const pB = group(prop), trio = ['src/flask/cli.py', 'tests/test_cli.py', 'docs/cli.rst'].map((n, i) => { const m = mesh(new THREE.CylinderGeometry(.36, .36, 1, 6).translate(0, .5, 0), std(['#ff8a4c', '#6fcf97', '#62b6d9'][i], { roughness: .45, emissive: '#000' }), [0, 1.15, -1.15][i], 0, [.35, -.2, -.2][i], pB); m.userData = { n, h: [1.9, 1.5, 1.1][i], c: col(['#ff8a4c', '#6fcf97', '#62b6d9'][i]) }; return m; });
const dome = mesh(new THREE.SphereGeometry(2.05, 48, 24, 0, TAU, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: '#bfe6ea', transparent: true, opacity: .16, roughness: .08, side: THREE.DoubleSide, depthWrite: false }), 0, 0, 0, pB); dome.castShadow = false; const rim = mesh(new THREE.TorusGeometry(2.05, .035, 8, 80).rotateX(Math.PI / 2), glow('#9fe0e6', 1.2), 0, .02, 0, pB);
const glass = group(pB); glass.position.set(0, 3.1, 0); [1, -1].forEach(s => { const c = mesh(new THREE.ConeGeometry(.34, .5, 24, 1, true), new THREE.MeshPhysicalMaterial({ color: '#bfe6ea', transparent: true, opacity: .4, side: THREE.DoubleSide }), 0, s * .25, 0, glass); c.rotation.x = s > 0 ? Math.PI : 0; box(.8, .07, .8, std('#e6cf9a'), 0, s * .53, 0, glass, .03); }); const sand = mesh(new THREE.ConeGeometry(.24, .3, 24), glow('#ffc46b', 1), 0, -.33, 0, glass);
const pC = group(prop), cores = [-1.05, 1.05].map((x, i) => { const g = group(pC); g.position.set(x, 1.35, 0); const c = mesh(new THREE.IcosahedronGeometry(.62, 1), std(i ? '#33565c' : '#ff8a4c', { flatShading: true, roughness: .35, emissive: i ? '#7fd6a2' : '#ff8a4c', emissiveIntensity: .2 }), 0, 0, 0, g); mesh(new THREE.CylinderGeometry(.3, .45, .6, 6), std('#24464c'), 0, -1.05, 0, g); return { g, c }; });
const plug = group(pC); plug.position.set(0, 1.9, 1.15); box(.5, .34, .34, std('#f0ead8'), 0, 0, 0, plug, .08); [-.09, .09].forEach(x => box(.05, .2, .05, std('#aab4b2', { metalness: .7, roughness: .3 }), x, -.22, 0, plug, .01));
const papers = Array.from({ length: 3 }, (_, i) => box(.5, .66, .03, std('#f0ead8'), 0, 0, 0, prop, .02));

/* ── scenes ── */
const stage = { room, city, tf, prop };
const set = name => { for (const k in stage) stage[k].visible = k === name; camera.fov = 32; camera.clearViewOffset(); camera.updateProjectionMatrix(); scene.fog.near = 22; scene.fog.far = 60; scene.background.set('#10191b'); scene.fog.color.set('#10191b'); bloom.strength = .45; };
const cityLight = k => { sky.intensity = mix(.12, 1.35, k); sky.color.set('#bcd6de'); sun.intensity = mix(.12, 2.4, k); sun.color.set('#fff0dc'); sun.position.set(-6, 11, 6); sun.target.position.set(0, 0, 0); };
const films = {
  night(t, at, len) {
    set('room'); const shipped = at(1, 2), dawn = at(2), day = ramp(t, dawn - .5, 1.4), ask = 'Add one small feature', typed = ask.slice(0, Math.max(0, Math.floor((t - at(0, 1) - .2) * 13)));
    light(day); bulb.intensity = 14 * (1 - day); shade.material.emissiveIntensity = .9 * (1 - day); lid.rotation.x = -.28; laptop.visible = maya.visible = true; maya.visible = true;
    cam(t, [[0, [-5.2, 3.3, 8.6], [.6, 1.5, -1]], [at(0, 1), [-3.6, 2.8, 7.2], [.2, 1.2, -.6]], [at(1), [.3, 1.75, 3.6], [.1, .85, -.5]], [shipped + .7, [.4, 1.75, 3.5], [.1, .85, -.5]], [dawn + .7, [3.4, 2.5, 7.3], [0, 1.35, -.5]], [len, [2.9, 2.3, 6.5], [0, 1.4, -.5]]]);
    const time = mix(23, 32, smooth((t - dawn + .7) / 1.6)); hands[0].rotation.z = -time / 12 * TAU; hands[1].rotation.z = -time * TAU;
    pose(ramp(t, dawn + .9, .7), t); head.rotation.x = mix(.12, .3, ramp(t, dawn + .9)); head.rotation.y = Math.sin(t * .7) * .06 - .25;
    laptopScreen(x => { const bad = t > dawn; if (bad) { x.fillStyle = '#3a1512'; x.fillRect(0, 60, 1024, 580); x.fillStyle = '#ff8f84'; x.font = '700 74px Menlo'; x.fillText('FAILED', 60, 200); x.font = '500 36px Menlo'; ['test_config ......... F', 'test_help ........... F', 'test_docs ........... F'].forEach((s, i) => x.fillText(s, 60, 300 + i * 70)); return; }
      if (typed) bubble(x, typed, 110, true); if (t > at(1) - .7 && t < at(1)) bubble(x, '•••', 250, false); bubble(x, 'Done! ✓', 250, false, t > at(1) ? 1 : 0); if (t > shipped) bubble(x, 'Ship it!', 390, true); });
    shine.color.set(t > dawn ? '#ff6f61' : '#8fc7d6');
    notes.forEach((n, i) => { const k = pop(t, [dawn + 1, dawn + 2.4, dawn + 3.6][i]); n.visible = k > 0; n.scale.setScalar(Math.max(.001, k)); n.position.set([-1.55, 1.75, .25][i], [2.15, 1.95, 2.75][i] + Math.sin(t * 1.6 + i * 2) * .05, [.5, .3, -.3][i]); n.rotation.set(0, Math.sin(t + i) * .1 + .3, [.06, -.07, .03][i]); });
  },
  lost(t, at, len) {
    set('city'); cityLight(.27); grid.visible = true; scene.fog.near = 9; scene.fog.far = 24; drawCity(() => 1, () => .05); beams.forEach(b => { b.visible = false; }); arcs.forEach(a => { a.visible = false; });
    const stop = at(2, 0) + 1.9, s = Math.min(t, stop), path = u => V(Math.sin(u * .5 - .9) * 1.9 + .3, -.2, -.3 + Math.cos(u * .4) * .22), p = path(s), q = path(s + .1), dead = ramp(t, stop, .25), look = Math.sin(s * 1.7) * .8;
    bot.visible = true; bot.position.copy(p); bot.position.y = -.02 + Math.abs(Math.sin(s * 7)) * .05; bot.scale.setScalar(1.15); bot.rotation.set(dead * .35, Math.atan2(q.x - p.x, q.z - p.z) * .5 + look * .7, 0);
    [...bot.userData.eyes, bot.userData.tip].forEach(e => { e.material.emissiveIntensity = 3 * (1 - dead) * (dead > 0 && dead < 1 ? rnd(Math.floor(t * 30)) : 1); }); lamp.visible = true; lamp.intensity = 120 * (1 - dead); lamp.position.copy(p).add(V(Math.sin(bot.rotation.y) * .5, 1, Math.cos(bot.rotation.y) * .5)); lamp.target.position.copy(p).add(V(Math.sin(bot.rotation.y) * 3, .1, Math.cos(bot.rotation.y) * 3)); lamp.angle = .55;
    cam(t, [[0, [3.4, 5.4, 7.4], [-.2, .5, -.3]], [len, [2, 4.2, 5.4], [-.9, .75, -.4]]]);
    const rows = [['Could not see the whole project', at(1, 0)], ['Wrote first, asked later', at(1, 1)], ['Stopped when its model stopped', at(2, 0)]], el = $('#list'); el.style.display = '';
    el.innerHTML = rows.map(([s, a]) => { const k = ramp(t, a - .1, .5); return `<div style="opacity:${k};transform:perspective(900px) rotateY(${(1 - k) * 60}deg) translateX(${(1 - k) * -80}px)">${s}</div>`; }).join('');
  },
  map(t, at, len) {
    set('city'); bot.visible = lamp.visible = false; const on = ramp(t, at(0, 1) - .3, 1.6), askT = at(2, 0), hist = at(3, 1); cityLight(on); const sel = ramp(t, askT + 1.3, .5);
    drawCity(f => { const k = clamp((t - at(0, 1) + .2) / .9 - Math.hypot(f.x, f.z) * .13); return mix(.25, 1, 1 - (1 - k) ** 3) + (k > 0 && k < 1 ? Math.sin(k * Math.PI) * .18 : 0); }, (f, i) => { const on1 = clamp((t - at(0, 1) + .2) / .9 - Math.hypot(f.x, f.z) * .13), a = req.indexOf(i); return mix(mix(.05, .85, on1), a >= 0 ? 1.5 : .2, sel); });
    beams.forEach((b, i) => { const k = ramp(t, [at(2, 1), at(2, 1) + .9, at(2, 1) + 1.7][[1, 0, 2][i]] - .1, .5); b.visible = k > 0; b.scale.set(1, Math.max(.001, k), 1); b.material.opacity = .55 + Math.sin(t * 5 + i) * .12; tag('f' + i, files[req[i]].p, tops[i].clone().add(V(0, .25, 0)), k, '', true); });
    arcs.forEach((a, i) => draw(a, (t - hist - i * .35) / 1.1));
    cam(t, [[0, [0, 4.2, 12], [0, .6, 0]], [at(1), [-7, 8.5, 14], [0, .3, 0]], [askT, [2.5, 10.5, 15.5], [-.6, 1.2, .2]], [hist, [4.5, 8, 13.4], [-.5, 1.5, .4]], [len, [2.4, 7, 12.8], [-.5, 1.5, .4]]]);
    title('Cartograph', 'A map of your project, for your coding agent', t, at(0, 1) - .1, at(1) + .1);
    districts.slice(0, 3).forEach((d, i) => tag('d' + i, ['Code', 'Tests', 'Docs'][i], V(d.at[0], [3.3, 2.6, 1.7][i], d.at[1]), ramp(t, at(1, 1) + i * .25) * (1 - ramp(t, askT, .4)), d.color));
    title('“Add a config command”', twin.stats.files + ' files, and nobody named one', t, askT, hist - .1);
    title('It reads the history', 'Files that change together belong together', t, hist, len + 1);
  },
  truefoundry(t, at, len) {
    set('tf'); sky.intensity = 1.2; sky.color.set('#bcd6de'); sun.intensity = 2.2; sun.color.set('#fff0dc'); const go = at(2), ed = at(3), deep = t > go - .5; sun.position.set(-4, 8, deep ? -9 : 9); sun.target.position.set(0, 0, deep ? -17 : 0); scene.fog.near = 22; scene.fog.far = 45; [gate, ...apps, ...right, ...lines, dots].forEach(o => { o.visible = t < go + 1.1; });
    const open = pop(t, at(0, 1) - .15, .8), build = at(1, 0); const lit0 = clamp(open); gate.scale.setScalar(Math.max(.42 * ramp(t, 0, .9), open)); gateRing.material.color.set('#2b474c').lerp(col('#ff8a4c'), lit0); gateRing.material.emissiveIntensity = .35 * lit0; gateIn.material.emissiveIntensity = .12 + 1.88 * lit0; veil.material.opacity = .13 * lit0; gate.rotation.z = (1 - lit0) * (2 - t * .5) + Math.sin(t * .5) * .03; gateIn.rotation.z = -t * .4;
    apps.forEach((a, i) => { const k = pop(t, build + .5 + i * .18); a.scale.setScalar(Math.max(.001, k)); a.rotation.y = .35 + Math.sin(t + i) * .06; });
    const each = [at(1, 1), at(1, 1) + .65, at(1, 1) + 1.45]; right.forEach((g, i) => { const k = pop(t, each[i] - .1); g.scale.setScalar(Math.max(.001, k * 1.2)); if (t < go) tag('r' + i, g.userData.name, g.position.clone().add(V(0, .9, 0)), k, '#f0ead8'); }); if (t < go) tag('apps', 'Company apps', V(-6.2, 2.7, 0), ramp(t, build + .7), '#a9b5b0');
    brain.forEach((b, i) => { b.rotation.set(t * .5 + i, t * .7, 0); }); gears[0].rotation.z = t; gears[1].rotation.z = -t * 1.5 + .3; crew.forEach((r, i) => { r.rotation.y = Math.sin(t * 1.4 + i * 2) * .4 - .3; });
    if (t < go + 1.1) lines.forEach((l, i) => draw(l, (t - Math.max(build + 1, each[i % 3] - .5)) / .8)); for (let n = 0; n < 54; n++) { const c = n % 9, born = Math.max(build + 1.4, each[c % 3]), u = (t * .42 + rnd(n)) % 1, p = flows[c].getPoint(u); dots.setMatrixAt(n, M.makeScale(...Array(3).fill(t > born ? Math.sin(u * Math.PI) ** .4 : .001)).setPosition(p.x, p.y, p.z)); } dots.instanceMatrix.needsUpdate = true;
    const think = at(2, 1), tEnd = ed - .4, steps = [think, think + (tEnd - think) * .19, think + (tEnd - think) * .46, think + (tEnd - think) * .76], prog = t < think ? 0 : t < steps[1] ? smooth((t - think) / (steps[1] - think)) : t < steps[2] ? 1 + smooth((t - steps[1]) / (steps[2] - steps[1])) : t < steps[3] ? 2 + smooth((t - steps[2]) / (steps[3] - steps[2])) : 3 + (t - steps[3]) * .9;
    const pos = (k, o) => { const a = Math.PI / 2 - Math.max(0, k) * TAU / 3; o.position.set(Math.cos(a) * 2.3, Math.sin(a) * 2.3, .1); }; loop.visible = t > go - 1; pos(prog - .0, runner); trail.forEach((o, i) => pos(prog - (i + 1) * .035 * (prog > 0 ? 1 : 0), o));
    const lit = t < think ? -1 : Math.floor((t < steps[1] ? 0 : t < steps[2] ? 1 : t < steps[3] ? 2 : 3 + Math.floor((t - steps[3]) * .9 + .3)) % 3); stations.forEach((s, i) => { s.userData.plate.material.emissiveIntensity = i === lit ? .7 : 0; s.scale.setScalar(pop(t, go + .2 + i * .2) * (i === lit ? 1.18 : 1) || .001); s.userData.icon.rotation.y = Math.sin(t * 1.3 + i) * .5; if (t > go) tag('s' + i, s.userData.n, s.position.clone().add(loop.position).add(V(0, i ? -1.2 : 1.05, .3)), ramp(t, think - .3) * (i ? 1 : 1 - ramp(t, ed - .2, .3)), i === lit ? '#ffb98e' : '#f0ead8'); });
    const e = pop(t, ed - .2, .9); editor.visible = t > ed - .2; editor.position.y = (1 - clamp(e)) * 9; editor.rotation.x = (1 - clamp(e)) * -.7; if (t > ed) tag('ed', 'VS Code  +  Cartograph', V(0, 3.62, -16.7), ramp(t, ed + .2), '#f0ead8');
    cam(t, [[0, [0, .3, 7], [0, 0, 0]], [at(0, 1) + .5, [0, .6, 15], [0, 1.35, 0]], [build + 1, [.3, .9, 16.5], [0, .25, 0]], [go - .7, [-.5, .9, 15.6], [0, .2, 0]], [go + 1.1, [0, 0, -1.6], [0, -.55, -17]], [ed, [.8, .3, -1.2], [0, -.55, -17]], [ed + 1, [.2, .4, 2.6], [0, -.45, -17]], [len, [-.3, .5, 2.2], [0, -.45, -17]]]);
    title('TrueForge', 'Open source engine for agents', t, go + 1, ed - .1);
    title('TrueFoundry', 'The gateway for company AI', t, at(0, 1) - .1, build + .9, true); if (t < build + .9) $('#title').style.top = '86px';
  },
  task(id, t, at, len, f) {
    set('prop'); sky.intensity = 1.1; sky.color.set('#bcd6de'); sun.intensity = 2.4; sun.color.set('#fff0dc'); sun.position.set(-4, 9, 6); sun.target.position.set(0, 0, 0); camera.setViewOffset(W, H, -655, 30, W, H); const a = Math.sin(t * .35) * .22; cam(t, [[0, [Math.sin(a) * 11, 5.6, Math.cos(a) * 14], [0, 1.25, 0]]], 0);
    pA.visible = id === 'A'; pB.visible = id === 'B'; pC.visible = id === 'C'; $('#task').style.display = ''; papers.forEach(p => { p.visible = false; });
    const e = ramp(t, 0, 1.1), hit = f.cards.reduce((m, c) => Math.max(m, t >= c.at ? Math.exp(-(t - c.at) * 5) : 0), 0), T = $('#term'); T.style.transform = `perspective(2000px) translate3d(${(1 - e) * -500}px,0,${(1 - e) * -700 + hit * 45}px) rotateY(${mix(42, 7 + Math.sin(t * .5) * 2.5, e)}deg) rotateX(${mix(8, Math.cos(t * .4) * 1.2, e)}deg)`; T.style.opacity = e;
    const H1 = $('#head'); H1.children[0].textContent = f.name; H1.children[1].textContent = f.sub; H1.style.opacity = ramp(t, .25); H1.style.transform = `translateX(${(1 - ramp(t, .25)) * -60}px)`;
    const shot = f.shots.findLastIndex(s => s[0] <= t); if (f.drawn !== shot) { if (f.drawn === undefined || f.drawn > shot) { f.drawn = -1; f.rows = []; } for (let i = f.drawn + 1; i <= shot; i++) for (const [r, runs] of Object.entries(f.shots[i][2])) f.rows[r] = runs; f.drawn = shot; }
    $('#rows').innerHTML = Array.from({ length: 31 }, (_, r) => `<div>${(f.rows?.[r] ?? []).map(([s, c, b]) => `<span style="${c ? `color:${c};` : ''}${b ? 'font-weight:700' : ''}">${s.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`).join('')}</div>`).join('');
    const seg = f.segs.findLast(s => s[0] <= t) ?? f.segs[0], real = mix(seg[2], seg[3], clamp((t - seg[0]) / (seg[1] - seg[0]))); $('#bar em').textContent = `real time ${Math.floor(real / 60)}:${String(Math.floor(real % 60)).padStart(2, '0')}`; const sp = (seg[3] - seg[2]) / (seg[1] - seg[0]); $('#bar s').textContent = sp >= 1.5 && t < seg[1] ? `  fast forward ×${Math.round(sp)}` : '';
    const card = f.cards.findLast(c => c.at <= t && t < c.to), K = $('#card'); if (card) { const k = pop(t, card.at, .5), z = ramp(t, card.to - .3, .3); K.style.display = ''; K.className = card.kind ?? ''; K.textContent = card.text; K.style.top = '812px'; K.style.opacity = clamp(k * 2) * (1 - z); K.style.transform = `perspective(1500px) translateZ(${mix(-500, 60, k)}px) rotateY(7deg) rotateX(${(1 - k) * -40}deg) translateY(${z * 50}px)`; }
    const c = f.cue, shake = x => Math.max(0, 1 - (t - x) / .6) * (t >= x ? 1 : 0);
    if (id === 'A') { const k = ramp(t, c[2], .45); knob.position.x = mix(.62, -.62, smooth(k)); shell.material.color.set('#b8562c').lerp(col('#3c8f68'), k); shell.material.emissiveIntensity = k * .12; pA.rotation.y = Math.sin(t * .8) * .18; pA.scale.setScalar(Math.max(.001, pop(t, .4)) * 1.15); tag('a', k < .5 ? 'off counts as TRUE' : 'off counts as FALSE', V(0, 2.75, 0), ramp(t, .7), k < .5 ? '#ffb98e' : '#7fd6a2'); }
    if (id === 'B') { const [found, plan, fail, quota, fresh, pass, apply] = c, bad = t >= fail && t < quota, wait = t >= quota && t < fresh + .6, good = ramp(t, pass, .4); trio.forEach((m, i) => { const k = pop(t, found + .25 + i * .35, .7); m.scale.y = Math.max(.02, m.userData.h * (.12 + .88 * k)); m.material.color.set('#2d4a4f').lerp(m.userData.c, clamp(k)); if (bad) m.material.color.lerp(col('#ff4438'), .75); if (wait) m.material.color.lerp(col('#3b5054'), .7); m.material.emissive.copy(m.userData.c).multiplyScalar(good * .28 + (bad ? .1 : 0)); m.rotation.z = Math.sin(t * 60 + i) * .05 * shake(fail); tag('b' + i, m.userData.n.split('/').pop(), m.position.clone().add(V(0, m.scale.y + .18, 0)), k, '', true); });
      const d = ramp(t, plan, .7) * (1 - ramp(t, apply, .8)); dome.visible = rim.visible = d > .01; dome.scale.setScalar(Math.max(.01, d) * 1.02); dome.position.y = rim.position.y = ramp(t, apply, .8) * 4; dome.material.color.set(bad ? '#ff6f61' : good ? '#7fd6a2' : '#bfe6ea'); dome.material.opacity = bad ? .3 : .16; rim.material.emissive.set(bad ? '#ff6f61' : good ? '#7fd6a2' : '#9fe0e6'); const g = pop(t, quota) * (1 - ramp(t, fresh + .5, .4)); glass.visible = g > .01; glass.scale.setScalar(Math.max(.01, g)); glass.rotation.z = t * 2.4; tag('dome', t < apply ? 'Safe copy' : 'Real files', V(0, 0, 2.45), t < apply ? d : ramp(t, apply + .5), t < apply ? '#bfe6ea' : '#7fd6a2'); }
    if (id === 'C') { const [brk, sw, ok, clean] = c, dead = ramp(t, brk, .3), go = ramp(t, sw + 1.5, .7); cores.forEach(({ g, c: o }, i) => { const live = i ? go : 1 - dead; o.rotation.set(t * .6 * live, t * .8 * live, 0); o.material.color.set('#33464a').lerp(col(i ? '#7fd6a2' : '#ff8a4c'), live); o.material.emissiveIntensity = live * (.35 + Math.sin(t * 5) * .1); o.position.x = i ? 0 : Math.sin(t * 70) * .06 * shake(brk); g.rotation.z = i ? 0 : dead * .12; tag('m' + i, i ? 'Backup model' : t > brk ? 'Main model: key broken' : 'Main model', V(i ? 1.15 : -1.15, i ? 2.3 : 2.85, 0), ramp(t, .6 + i * .2), i ? '#7fd6a2' : t > brk ? '#ff8f84' : '#ffb98e'); }); plug.position.x = mix(-1.05, 1.05, go); plug.position.y = 2.1 + Math.sin(go * Math.PI) * .8; plug.rotation.z = Math.sin(go * Math.PI) * -.5; }
  },
  end(t, at, len) {
    if (t < at(1) - .5) { set('room'); light(0); lid.rotation.x = -.28; maya.visible = false; notes.forEach(n => { n.visible = false; }); const off = ramp(t, at(0) + 1.1, .25); bulb.intensity = 14 * (1 - off); shade.material.emissiveIntensity = .9 * (1 - off); hands[0].rotation.z = -TAU * 23 / 12; hands[1].rotation.z = 0; shine.color.set('#7fd6a2'); laptopScreen(x => { x.fillStyle = '#7fd6a2'; x.font = '700 96px system-ui'; x.fillText('✓ All tests pass', 120, 350); x.fillStyle = '#a9b5b0'; x.font = '500 42px system-ui'; x.fillText('3 files changed', 124, 430); }); cam(t, [[0, [-2.6, 2.4, 6.4], [.5, 1.35, -.9]], [at(1), [-1.2, 2, 5], [.5, 1.3, -.9]]]); return; }
    set('city'); bot.visible = lamp.visible = false; cityLight(.75); drawCity(() => 1, (f, i) => req.includes(i) ? 1.4 : .7); beams.forEach(b => { b.visible = false; }); arcs.forEach(a => draw(a, 1)); const r = t * .12 + .4; cam(t, [[0, [Math.sin(r) * 17, 8.5, Math.cos(r) * 17], [0, 2.7, 0]]]);
    title('Cartograph', 'Team Outliers  ·  TM-99579091C59  ·  github.com/SDP42/tech-foundry-outliers', t, at(1) - .1, len + 5, true); $('#title').style.top = '150px';
  },
};

/* ── map-contour wipe between scenes, captions ── */
const wx = $('#wipe').getContext('2d');
function wipe(t, cuts) {
  wx.clearRect(0, 0, W, H); const c = cuts.find(c => Math.abs(t - c) < .62); if (c === undefined) return; const blob = (r, ccw) => { for (let i = 0; i <= 90; i++) { const a = (ccw ? -1 : 1) * i / 90 * TAU, q = r * (1 + .07 * Math.sin(a * 3 + c) + .04 * Math.sin(a * 5 - c * 2)); wx[i ? 'lineTo' : 'moveTo'](W / 2 + Math.cos(a) * q, H / 2 + Math.sin(a) * q); } wx.closePath(); };
  ['#ff8a4c', '#e6cf9a', '#3f7f78', '#1d3a3e', '#10191b'].forEach((color, i) => { const grow = smooth((t - c + .62 - i * .055) / .42), hole = smooth((t - c - .0 - (4 - i) * .045) / .42); if (grow <= 0 || hole >= 1) return; wx.beginPath(); blob(grow * 1320); if (hole > 0) blob(hole * 1320, true); wx.fillStyle = color; wx.fill('evenodd'); });
}
function caption(t, caps) { const c = caps.find(c => t >= c.from - .04 && t < c.to); $('#cap').innerHTML = c ? `<p style="transform:scale(${mix(.94, 1, ramp(t, c.from - .04, .16))})">${c.words.map(([w, a, b]) => `<w class="${t >= b ? 'on' : t >= a - .03 ? 'on now' : ''}">${w}</w>`).join('')}</p>` : ''; }

let film; window.__load = f => { film = f; };
window.__frame = t => {
  used = new Set(); for (const s of ['#title', '#list', '#task', '#card']) $(s).style.display = 'none'; $('#title').style.top = '';
  const s = film.scenes.findLast(s => s.start <= t) ?? film.scenes[0], at = (l, p = 0) => s.lines[l][p] - s.start, u = t - s.start;
  for (let pass = 0; pass < 2; pass++) if (s.task) films.task(s.id, u, at, s.len, s.task); else films[s.id](u, at, s.len); // twice: labels need this frame's camera
  tags.forEach((el, k) => { if (!used.has(k)) el.style.opacity = 0; }); renderer.setClearColor('#10191b'); composer.render(); wipe(t, film.scenes.slice(1).map(s => s.start)); caption(t, film.captions);
};
