// Test page for src/render/deepSky.js and src/render/belts.js.
// Keys: N / P = next / previous viewpoint, 1..9 / 0 = jump directly. Drag = look, WASD = fly, wheel = speed.
import * as THREE from 'three/webgpu';
import { attribute, vec4, uv, dot, exp, float } from 'three/tsl';
import { createHarness } from './harness.js';
import { DeepSkyModule } from '../src/render/deepSky.js';
import { createAsteroidBelt, createKuiperBelt, createOortCloud } from '../src/render/belts.js';
import { raDecToWorld, KM_PER_LY, KM_PER_AU } from '../src/core/frames.js';
import { UPos } from '../src/core/upos.js';
import { RNG } from '../src/procedural/rng.js';

let catalog;
const real = import.meta.glob('../src/data/deepSky.js')['../src/data/deepSky.js'];
if (real && !new URLSearchParams(location.search).has('fixture')) catalog = (await real()).DEEP_SKY;
else catalog = (await import('./fixtures/deepsky/deepSky.js')).DEEP_SKY;

const { engine, setSpeed } = await createHarness({ startLy: [0, 0, 0], startKm: [0, 0, 0] });
const scene = engine.scene;

// --- simple background starfield (test only), drawn around the camera at a huge fixed distance
{
  const N = 15000, rng = new RNG(7), P = new Float32Array(N * 4), C = new Float32Array(N * 4), v = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    rng.unitVector(v); const R = 1e18; P.set([v[0] * R, v[1] * R, v[2] * R, 0], i * 4);
    const b = Math.pow(rng.next(), 6) * 1.2 + 0.03, t = rng.next();
    C.set([b * (t < 0.3 ? 0.8 : 1), b * 0.95, b * (t < 0.3 ? 1.2 : 0.85), 1], i * 4);
  }
  const q = new THREE.Sprite().geometry, geo = new THREE.BufferGeometry();
  geo.setIndex(q.index); geo.setAttribute('position', q.attributes.position); geo.setAttribute('uv', q.attributes.uv);
  geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(P, 4)); geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(C, 4));
  const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
  m.positionNode = attribute('aPos', 'vec4').xyz; m.sizeNode = float(2.0);
  const c = uv().sub(0.5); m.colorNode = attribute('aCol', 'vec4').rgb.mul(exp(dot(c, c).mul(-40)));
  const s = new THREE.Sprite(m); s.geometry = geo; s.count = N; s.frustumCulled = false; s.renderOrder = -1;
  scene.add(s);
}

// --- deep sky
const ds = new DeepSkyModule(engine, { catalog });
engine.addModule(ds); await ds.load();
window.__ds = ds; window.__engine = engine;

// --- solar system: Sun glow + belts + Oort cloud
const sun = UPos.ly(0, 0, 0);
const sunGlow = (() => {
  const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
  const c = uv().sub(0.5), r2 = dot(c, c).mul(4);
  m.sizeNode = float(12); m.colorNode = vec4(4, 3.4, 2.6, 1).rgb.mul(exp(r2.mul(-14)).add(exp(r2.mul(-3)).mul(0.08)).mul(float(1).sub(r2).max(0)));
  const s = new THREE.Sprite(m); s.frustumCulled = false; scene.add(s); return s;
})();
const belts = [
  createAsteroidBelt({ innerKm: 2.1 * KM_PER_AU, outerKm: 3.3 * KM_PER_AU, seed: 11 }),
  createKuiperBelt({ innerKm: 30 * KM_PER_AU, outerKm: 50 * KM_PER_AU, seed: 12 }),
  createOortCloud({ seed: 13 }),
];
for (const b of belts) scene.add(b.object);
window.__belts = belts;
const tmp = new THREE.Vector3();
engine.addModule({
  update(ctx) {
    engine.relKm(sun, tmp);
    sunGlow.position.copy(tmp);
    for (const b of belts) { b.object.position.copy(tmp); b.update(ctx, {}); }
  },
});

// --- viewpoints
const byId = Object.fromEntries(catalog.map(d => [d.id, d]));
const find = (re) => catalog.find(d => re.test(`${d.id} ${d.name} ${(d.altNames || []).join(' ')}`));
function centre(d) { const w = raDecToWorld(d.ra, d.dec, d.distLy); return new THREE.Vector3(...w); }
/** camera at object centre + offset (ly) along the direction towards the Sun rotated by (yaw) */
function objView(re, label, distFactor, yaw = 0, pitch = 0, lookOffset = 0) {
  return () => {
    const d = find(re); if (!d) return null;
    const c = centre(d), toSun = c.clone().negate().normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const dir = toSun.clone().applyAxisAngle(up, yaw);
    dir.applyAxisAngle(new THREE.Vector3().crossVectors(dir, up).normalize(), pitch);
    const camLy = c.clone().addScaledVector(dir, d.sizeLy * distFactor);
    const look = c.clone().sub(camLy).normalize();
    if (lookOffset) look.applyAxisAngle(up, lookOffset);
    return { label: `${label}: ${d.name}`, ly: camLy, km: new THREE.Vector3(), look, speed: d.sizeLy * KM_PER_LY * 0.05 };
  };
}
const views = [
  objView(/orion nebula/i, 'Inside', 0.18, 0.4, 0.1, 0.25),
  objView(/ring nebula/i, 'Outside', 1.6),
  objView(/^(clu|dso)\/(pleiades|m45) /i, 'Cluster', 1.5),
  objView(/omega cen/i, 'Globular', 0.7),
  objView(/crab/i, 'SNR', 1.4),
  () => ({ label: 'Solar system from 80 AU', ly: new THREE.Vector3(), km: new THREE.Vector3(0, 40, 69.3).multiplyScalar(KM_PER_AU), look: new THREE.Vector3(0, -40, -69.3).normalize(), speed: 2e7 }),
  () => ({ label: 'Asteroid belt from 7 AU', ly: new THREE.Vector3(), km: new THREE.Vector3(0, 3.5, 6).multiplyScalar(KM_PER_AU), look: new THREE.Vector3(0, -3.5, -6).normalize(), speed: 2e6 }),
  () => ({ label: 'Oort cloud from 3 ly', ly: new THREE.Vector3(0, 1.1, 2.8), km: new THREE.Vector3(), look: new THREE.Vector3(0, -1.1, -2.8).normalize(), speed: KM_PER_LY * 0.05 }),
  objView(/eagle/i, 'Emission', 1.2),
  objView(/helix/i, 'Planetary', 1.6),
  objView(/dumbbell/i, 'Bipolar', 1.6),
  objView(/veil/i, 'SNR shell', 1.3),
  objView(/horsehead/i, 'Dark', 2.0),
  objView(/m78|reflection/i, 'Reflection', 1.8),
  objView(/lagoon/i, 'Emission', 1.1),
  () => { const d = find(/orion nebula/i); return { label: 'From Earth towards Orion', ly: new THREE.Vector3(), km: new THREE.Vector3(KM_PER_AU, 0, 0), look: centre(d).normalize(), speed: 1e6 }; },
];
window.__views = views;
const hud = document.createElement('div');
Object.assign(hud.style, { position: 'fixed', left: '8px', bottom: '8px', color: '#fc9', font: '13px monospace', pointerEvents: 'none', zIndex: 10, whiteSpace: 'pre' });
document.body.appendChild(hud);
let vi = 0;
function go(i) {
  vi = (i + views.length) % views.length;
  const v = views[vi](); if (!v) { hud.textContent = `view ${vi}: object missing`; return; }
  engine.cam.ly.copy(v.ly); engine.cam.km.copy(v.km);
  engine.camera.up.set(0, 1, 0); engine.camera.position.set(0, 0, 0); engine.camera.lookAt(v.look);
  setSpeed(v.speed);
  hud.textContent = `[${vi + 1}/${views.length}] ${v.label}   (N/P or 1-9,0 to switch)`;
}
window.__go = go;
/** debug: look at object `id` from k × its size away, rotated by yaw around world Y from the Sun direction */
window.__see = (id, k, yaw = 0, pitch = 0) => {
  const e = ds.byId.get(id); const c = e.center.ly.clone(); const up = new THREE.Vector3(0, 1, 0);
  const dir = c.clone().negate().normalize().applyAxisAngle(up, yaw);
  dir.applyAxisAngle(new THREE.Vector3().crossVectors(dir, up).normalize(), pitch);
  engine.cam.ly.copy(c).addScaledVector(dir, e.def.sizeLy * k); engine.cam.km.set(0, 0, 0);
  engine.camera.up.set(0, 1, 0); engine.camera.lookAt(dir.clone().negate());
  hud.textContent = `${e.def.name} @ ${k} sizes`;
};
addEventListener('keydown', e => {
  if (e.code === 'KeyN') go(vi + 1); else if (e.code === 'KeyP') go(vi - 1);
  else if (/^Digit\d$/.test(e.code)) { const n = +e.code.slice(5); go(n === 0 ? 9 : n - 1); }
});
const start = +(new URLSearchParams(location.search).get('view') || 1) - 1;
go(start);
engine.start();
