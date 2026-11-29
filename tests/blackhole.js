// Black-hole lensing test page. Keys:
//   I  cycle disk inclination      M  toggle stellar (10 M☉) / supermassive (4.3e6 M☉)
//   N  toggle neutron star (pulsar) / magnetar / black hole      Q  toggle quasar (bright disk + jets)
//   C  (with ?catalog) fly to the next catalog object (Sgr A*, M87*, ...)
//   L  toggle lensing             1/2/3/4  camera distance 14 / 30 / 70 / 400 rs      O  auto-orbit
import * as THREE from 'three/webgpu';
import { instancedBufferAttribute, vec3, float, uv, length, smoothstep, sin, mix, mx_noise_float, positionLocal, exp } from 'three/tsl';
import { createHarness } from './harness.js';
import { BlackHoleModule } from '../src/render/blackHole.js';
import { makeBody } from '../src/core/registry.js';
import { UPos } from '../src/core/upos.js';
import { RS_KM_PER_MSUN } from '../src/render/blackHoleCatalog.js';

const params = new URLSearchParams(location.search);
let D = +(params.get('d') || 30), EL = +(params.get('el') || 4) * Math.PI / 180, AZ = 0;
let mass = 10;
const rsKm = () => RS_KM_PER_MSUN * mass;
const camKm = () => [Math.sin(AZ) * Math.cos(EL) * D * rsKm(), Math.sin(EL) * D * rsKm(), Math.cos(AZ) * Math.cos(EL) * D * rsKm()];

const { engine } = await createHarness({ startKm: camKm(), lookAtKm: [0, 0, 0], speedKmS: 200 });
const bh = new BlackHoleModule(engine, { catalog: params.has('catalog') });
engine.addModule(bh);
await bh.load();

// ---------------- background scene, built in rs units, scaled by rs ----------------
const world = new THREE.Group(); engine.scene.add(world);
{ // stars on a shell
  const N = 9000, pos = new Float32Array(N * 3), col = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const z = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z), R = 4000 + Math.random() * 6000;
    pos.set([r * Math.cos(t) * R, z * R, r * Math.sin(t) * R], i * 3);
    const h = Math.random(), b = 0.4 + Math.pow(Math.random(), 6) * 6;
    const c = h < 0.33 ? [1, 0.6, 0.35] : h < 0.66 ? [1, 0.95, 0.85] : [0.55, 0.7, 1.2];
    col.set([c[0] * b, c[1] * b, c[2] * b, 2 + Math.random() * 3.5], i * 4);
  }
  const ca = instancedBufferAttribute(new THREE.InstancedBufferAttribute(col, 4));
  const m = new THREE.PointsNodeMaterial({ positionNode: instancedBufferAttribute(new THREE.InstancedBufferAttribute(pos, 3)), sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  m.sizeNode = ca.w;
  m.colorNode = ca.xyz.mul(smoothstep(0.5, 0.0, length(uv().sub(0.5))));
  const s = new THREE.Sprite(m); s.count = N; s.frustumCulled = false; world.add(s);
}
// colourful spheres behind the hole
const SPH = [[-60, 22, -260, 26, 0], [70, -30, -420, 45, 1], [0, 0, -900, 70, 2], [-260, -80, -700, 60, 3], [180, 120, -1200, 110, 4]];
const palettes = [[[1.4, 0.3, 0.2], [1.6, 1.2, 0.2]], [[0.2, 0.6, 1.6], [1.4, 1.4, 1.6]], [[0.2, 1.3, 0.5], [1.3, 0.3, 1.2]], [[1.5, 0.7, 0.1], [0.2, 0.3, 1.2]], [[1.2, 0.2, 0.9], [0.3, 1.2, 1.4]]];
for (const [x, y, z, r, k] of SPH) {
  const [a, b] = palettes[k];
  const m = new THREE.MeshBasicNodeMaterial();
  const st = smoothstep(-0.2, 0.2, sin(uv().x.mul(60)).mul(sin(uv().y.mul(30))));
  m.colorNode = mix(vec3(...a), vec3(...b), st).mul(0.35);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 64, 32), m); mesh.position.set(x, y, z); world.add(mesh);
}
{ // nebula sheet far behind
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const p = positionLocal.mul(0.0012);
  const n = mx_noise_float(p.mul(1.0)).mul(0.6).add(mx_noise_float(p.mul(2.7)).mul(0.3)).add(0.35);
  const r = length(positionLocal.xy).div(2600);
  m.colorNode = mix(vec3(0.9, 0.15, 0.4), vec3(0.15, 0.4, 1.0), smoothstep(-0.2, 0.6, mx_noise_float(p.mul(0.6).add(5)))).mul(n.max(0)).mul(exp(r.mul(r).mul(-2.5))).mul(0.22);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), m); mesh.position.set(0, 0, -2500); world.add(mesh);
}

// ---------------- the compact object ----------------
const INCL = [0, 12, 35, 70];  // tilt of the disk normal toward the camera (deg)
let catI = -1, inclI = 0, mode = 'bh', quasar = false, orbit = false, curId = null;
function spawn() {
  if (curId) engine.registry.remove(curId);
  const ns = mode !== 'bh';
  curId = `test/${mode}-${Date.now()}`;
  const tilt = INCL[inclI] * Math.PI / 180;
  const data = ns
    ? { massSun: 1.4, subtype: mode, periodS: mode === 'pulsar' ? 0.033 : 7.6, normal: [Math.sin(0.4), Math.cos(0.4), 0] }
    : { massSun: mass, subtype: mass > 1e5 ? 'supermassive' : 'stellar', companion: 'test star', diskColor: quasar ? '#d0e0ff' : '#ffa55a',
        rout: quasar ? 26 : 20, diskBright: quasar ? 6 : 2.2, diskOpacity: 1.3, diskTemp: quasar ? 10000 : 5200, jets: quasar ? 1.6 : 0,
        glow: 1.2, quasar, normal: [0, Math.cos(tilt), Math.sin(tilt)] };
  engine.registry.add(makeBody({ id: curId, name: ns ? `Test ${mode}` : quasar ? 'Test quasar' : 'Test black hole', kind: ns ? 'neutron_star' : 'black_hole', upos: new UPos(), data }));
}
spawn();
function placeCamera() { engine.cam.km.set(...camKm()); engine.camera.position.set(0, 0, 0); engine.camera.lookAt(new THREE.Vector3(...camKm()).negate()); }
function objRs() { return mode === 'bh' ? rsKm() : RS_KM_PER_MSUN * 1.4; }

addEventListener('keydown', e => {
  if (e.code === 'KeyI') { inclI = (inclI + 1) % INCL.length; const t = INCL[inclI] * Math.PI / 180; bh.setParams(curId, { normal: [0, Math.cos(t), Math.sin(t)] }); }
  if (e.code === 'KeyM') { mass = mass > 1e5 ? 10 : 4.3e6; mode = 'bh'; spawn(); placeCamera(); }
  if (e.code === 'KeyN') { mode = mode === 'bh' ? 'pulsar' : mode === 'pulsar' ? 'magnetar' : 'bh'; spawn(); placeCamera(); }
  if (e.code === 'KeyQ') { quasar = !quasar; mode = 'bh'; spawn(); }
  if (e.code === 'KeyL') engine.settings.toggle('lensing');
  if (e.code === 'KeyO') orbit = !orbit;
  if (e.code === 'KeyC') {
    const list = [...bh.targets.values()].filter(t => !t.body.id.startsWith('test/'));
    if (!list.length) return;
    catI = (catI + 1) % list.length; flyTo(list[catI].body);
  }
  const dk = { Digit1: 14, Digit2: 30, Digit3: 70, Digit4: 400 }[e.code];
  if (dk) { D = dk; placeCamera(); }
});

function flyTo(b, mul = +(params.get('mul') || 1)) {
  const off = new THREE.Vector3(0.3, 0.12, 1).normalize().multiplyScalar(b.viewDistanceKm * mul);
  engine.cam.copy(b.upos); engine.cam.km.add(off); orbit = false;
  engine.camera.position.set(0, 0, 0); engine.camera.lookAt(off.clone().negate());
  console.log('[test] at', b.name, JSON.stringify(b.facts));
}
if (params.get('goto')) { const b = engine.registry.get(params.get('goto')); if (b) flyTo(b); }
const help = document.getElementById('help');
engine.addModule({
  update(ctx) {
    const s = objRs();
    world.scale.setScalar(s);
    engine.relKm(new UPos(), world.position); world.visible = world.position.length() < 1e6 * s;
    if (orbit) { AZ += ctx.dt * 0.08; placeCamera(); }
    if (ctx.frame % 15 === 0) {
      const t = bh.targets.get(curId);
      help.textContent = `${mode}${quasar ? ' quasar' : ''}  M=${(mode === 'bh' ? mass : 1.4).toExponential(2)} M☉  rs=${s.toExponential(3)} km\n` +
        `dist ${(t ? t.Drs : 0).toFixed(1)} rs   incl preset ${INCL[inclI]}°   lensing ${engine.settings.get('lensing')}   strength ${bh.strength.toFixed(2)}   target ${bh.current?.name ?? '-'}\n` +
        `I incl · M SMBH · N pulsar/magnetar · Q quasar · L lensing · 1-4 dist · O orbit`;
    }
  },
});
window.engine = engine; window.bh = bh;
engine.start();
