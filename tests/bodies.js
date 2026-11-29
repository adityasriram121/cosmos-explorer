// Bodies test page: stars + planets laid out in km around a sun-like star.
// Keys: 1..9,0,-,= etc jump to bodies (see menu), WASD/RF fly, drag look, wheel speed, [ ] distance, P pause spin.
import * as THREE from 'three/webgpu';
import { createHarness } from './harness.js';
import { createStar, starColor } from '../src/render/starMesh.js';
import { createPlanet } from '../src/render/planetMesh.js';
import { UPos } from '../src/core/upos.js';
import { R_SUN_KM } from '../src/core/frames.js';

const { engine, setSpeed } = await createHarness({ startKm: [0, 9e5, 9e6], speedKmS: 2e5 });

const STARS = [
  { name: 'Sun-like (G2V)', radiusKm: R_SUN_KM, teffK: 5772, at: [0, 0, 0], seed: 1 },
  { name: 'Red dwarf (M4V)', radiusKm: 0.32 * R_SUN_KM, teffK: 3200, at: [-4.0e6, 0, -1.5e6], seed: 2 },
  { name: 'Blue giant (B1III)', radiusKm: 6.5 * R_SUN_KM, teffK: 24000, at: [-2.4e7, 0, -6e6], seed: 3 },
  { name: 'White dwarf', radiusKm: 7000, teffK: 26000, at: [-2.5e6, 0, 2.5e6], seed: 4, kind: 'white_dwarf' },
  { name: 'Neutron star (pulsar)', radiusKm: 12, teffK: 600000, at: [-1.5e6, 3e5, 4.5e6], seed: 5, kind: 'neutron_star' },
];

const PLANETS = [
  { name: 'Earth (textured)', radiusKm: 6371, tilt: 23.4, spin: 0.05, render: { type: 'earthlike', texture: 'earth_day', nightTexture: 'earth_night', cloudTexture: 'earth_clouds', atmosphere: { color: '#5c97ff', strength: 1 }, clouds: true, seed: 11 } },
  { name: 'Saturn', radiusKm: 58232, tilt: 26.7, spin: 0.08, render: { type: 'gas_giant', texture: 'saturn', colors: ['#eadbb5', '#d3b383', '#b38f60', '#f4e9cc', '#c9a066'], oblateness: 0.098, ring: { innerKm: 74500, outerKm: 140220, texture: 'saturn_ring', color: '#d8c6a2', opacity: 0.85 }, atmosphere: { color: '#e9dcb8', strength: 0.3 }, seed: 12 } },
  { name: 'Gas giant (procedural)', radiusKm: 69911, tilt: 3.1, spin: 0.09, render: { type: 'gas_giant', seed: 5, oblateness: 0.065, atmosphere: { color: '#d9c8a6', strength: 0.3 } } },
  { name: 'Lava world', radiusKm: 8200, tilt: 5, spin: 0.03, render: { type: 'lava', seed: 3, emissive: '#ff6a1a' } },
  { name: 'Ice moon (Europa-like)', radiusKm: 1561, tilt: 0.1, spin: 0.02, render: { type: 'moon_icy', seed: 9 } },
  { name: 'Desert world (Mars-like)', radiusKm: 3390, tilt: 25, spin: 0.05, render: { type: 'desert', seed: 4, atmosphere: { color: '#d9a27a', strength: 0.35 } } },
  { name: 'Moon (procedural)', radiusKm: 1737, tilt: 1.5, spin: 0.01, render: { type: 'moon_rocky', seed: 21 } },
  { name: 'Io-like volcanic', radiusKm: 1821, tilt: 0, spin: 0.02, render: { type: 'volcanic', seed: 7 } },
  { name: 'Ocean world', radiusKm: 7800, tilt: 15, spin: 0.04, render: { type: 'ocean', seed: 8, atmosphere: { color: '#6aa6ff', strength: 1.1 }, clouds: true } },
  { name: 'Ice giant + rings', radiusKm: 25362, tilt: 60, spin: 0.06, render: { type: 'ice_giant', seed: 6, ring: { innerKm: 38000, outerKm: 51150, color: '#a0a8b0', opacity: 0.25 }, atmosphere: { color: '#8fd6ff', strength: 0.5 } } },
  { name: 'Hot Jupiter', radiusKm: 95000, tilt: 0, spin: 0.0, render: { type: 'hot_jupiter', seed: 13, emissive: '#ff4a1a', atmosphere: { color: '#ff9a6a', strength: 0.5 } }, near: 1 },
  { name: 'Venus-like (thick)', radiusKm: 6052, tilt: 177, spin: 0.01, render: { type: 'rocky', seed: 14, colors: ['#c9a46a', '#a07a48', '#e0c48c'], atmosphere: { color: '#e8c48a', strength: 2.0 } } },
  { name: 'Cratered (Mercury-like)', radiusKm: 2440, tilt: 0, spin: 0.01, render: { type: 'cratered', seed: 15 } },
];

const sys = new UPos();
const bodies = [];
for (const s of STARS) {
  const st = createStar(s);
  engine.scene.add(st.object);
  bodies.push({ ...s, isStar: true, h: st, pos: new THREE.Vector3(...s.at), view: s.kind === 'neutron_star' ? 6e4 : s.radiusKm * 3.2 });
}
// planets on an arc around the Sun-like star (hot jupiter close to the red dwarf)
PLANETS.forEach((p, i) => {
  const a = -0.55 + i * 0.16;
  const r = p.near != null ? null : 3.0e6 + i * 2.2e5;
  const pos = p.near != null
    ? new THREE.Vector3(...STARS[p.near].at).add(new THREE.Vector3(9e5, 0, 4e5))
    : new THREE.Vector3(Math.cos(a) * r, (i % 3 - 1) * 1.5e5, Math.sin(a) * r);
  const pl = createPlanet({ radiusKm: p.radiusKm, render: p.render, axialTiltDeg: p.tilt, seed: p.render.seed });
  engine.scene.add(pl.object);
  bodies.push({ ...p, h: pl, pos, star: p.near ?? 0, view: (p.render.ring ? p.render.ring.outerKm * 1.6 : p.radiusKm * 3.0) });
});

// menu
const menu = document.getElementById('menu');
const keysList = '1234567890QZXCVBNMLKJ';
menu.innerHTML = '<b>bodies test</b>  (key = jump, [ ] zoom, P pause)\n' + bodies.map((b, i) => `${keysList[i] ?? ' '}  ${b.name}`).join('\n');

let paused = false, spinT = 0, focus = null, viewMul = 1;
function jump(i, mul = 1, side = 0.9) {
  const b = bodies[i]; if (!b) return;
  focus = i; viewMul = mul;
  const starPos = b.isStar ? new THREE.Vector3(0, 0, 1e9) : bodies[b.star].pos;
  const toSun = starPos.clone().sub(b.pos).normalize();
  const perp = new THREE.Vector3(0, 1, 0).cross(toSun).normalize();
  const dir = toSun.clone().multiplyScalar(Math.cos(side)).add(perp.multiplyScalar(Math.sin(side))).add(new THREE.Vector3(0, 0.18, 0)).normalize();
  const camKm = b.pos.clone().add(dir.multiplyScalar(b.view * mul));
  engine.cam.ly.set(0, 0, 0); engine.cam.km.copy(camKm);
  engine.camera.quaternion.identity();
  engine.camera.lookAt(b.pos.clone().sub(camKm));
  setSpeed(b.radiusKm * 0.3);
}
addEventListener('keydown', (e) => {
  if (e.target !== document.body) return;
  const k = e.key.toUpperCase();
  const i = keysList.indexOf(k);
  if (i >= 0) jump(i);
  if (e.key === '[' && focus != null) jump(focus, viewMul * 0.7);
  if (e.key === ']' && focus != null) jump(focus, viewMul / 0.7);
  if (k === 'P') paused = !paused;
});

const rel = new THREE.Vector3(), sunDir = new THREE.Vector3(), sunCol = new THREE.Color();
engine.addModule({
  update(ctx) {
    if (!paused) spinT += ctx.dt;
    for (const b of bodies) {
      sys.km.copy(b.pos);
      engine.relKm(sys, rel);
      b.h.object.position.copy(rel);
      const distKm = rel.length();
      if (b.isStar) { b.h.update(ctx, { distKm }); continue; }
      const st = bodies[b.star];
      sunDir.copy(st.pos).sub(b.pos).normalize();
      starColor(st.teffK, sunCol).multiplyScalar(1.0);
      b.h.update(ctx, { sunDirWorld: sunDir, sunColor: sunCol, rotationAngle: spinT * b.spin, distKm });
    }
  },
});

window.__bodies = { engine, bodies, jump, setSpeed, THREE };
const q = new URLSearchParams(location.search);
if (q.has('shot')) jump(+q.get('shot'), +(q.get('mul') || 1), +(q.get('side') || 0.9));
if (q.has('cam')) { // ?cam=x,y,z&look=x,y,z (km)  — deterministic far-view checks
  const c = q.get('cam').split(',').map(Number), l = (q.get('look') || '0,0,0').split(',').map(Number);
  engine.cam.km.set(...c); engine.camera.lookAt(new THREE.Vector3(...l).sub(new THREE.Vector3(...c)));
}
engine.start();
