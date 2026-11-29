// UI test page: harness + fake bodies, stub navigation, fake label/search providers.
import * as THREE from 'three/webgpu';
import { float, vec3, uv, length, smoothstep, instancedBufferAttribute } from 'three/tsl';
import { showLoading, initUI } from '../src/ui/ui.js';
import { createHarness } from './harness.js';
import { makeBody } from '../src/core/registry.js';
import { UPos } from '../src/core/upos.js';
import { KM_PER_AU, KM_PER_LY } from '../src/core/frames.js';
import { RNG } from '../src/procedural/rng.js';

showLoading('Booting renderer', 0.05);

const EARTH_KM = [KM_PER_AU, 0, 0];
const { engine } = await createHarness({ startLy: [0, 0, 0], startKm: [KM_PER_AU - 2.2e5, 9e4, 1.1e6], lookAtKm: [KM_PER_AU, 0, 0] });
// hide the harness' debug HUD (top-left monospace text)
for (const d of document.body.children) if (d.style?.fontFamily?.includes('monospace') || d.style?.font?.includes('monospace')) d.style.display = 'none';

const reg = engine.registry;
const kmPos = (x, y, z) => new UPos(new THREE.Vector3(), new THREE.Vector3(x, y, z));
const lyPos = (x, y, z) => UPos.ly(x, y, z);

const sun = reg.add(makeBody({ id: 'sol/sun', name: 'Sun', kind: 'star', upos: kmPos(0, 0, 0), radiusKm: 695700, wiki: 'Sun', color: '#ffd27a', labelPriority: 10,
  description: 'The star at the centre of the Solar System — a nearly perfect ball of hot plasma, heated to incandescence by nuclear fusion in its core.',
  facts: [['Spectral type', 'G2V'], ['Temperature', '5,772 K'], ['Radius', '695,700 km'], ['Mass', '1.989 × 10³⁰ kg'], ['Age', '4.6 billion years']],
  star: { teffK: 5772, radiusSun: 1, lumSun: 1, massSun: 1, spect: 'G2V' } }));
const earth = reg.add(makeBody({ id: 'sol/earth', name: 'Earth', kind: 'planet', parentId: 'sol/sun', upos: kmPos(...EARTH_KM), radiusKm: 6371, wiki: 'Earth', color: '#6fb6ff', labelPriority: 9,
  description: 'Our home: the third planet from the Sun and the only astronomical object known to harbour life.',
  facts: [['Radius', '6,371 km'], ['Mass', '5.972 × 10²⁴ kg'], ['Orbital period', '365.256 d'], ['Day length', '23 h 56 m'], ['Moons', '1']] }));
reg.add(makeBody({ id: 'sol/moon', name: 'Moon', kind: 'moon', parentId: 'sol/earth', upos: kmPos(KM_PER_AU + 384400, 0, 0), radiusKm: 1737, wiki: 'Moon', color: '#cccccc', labelPriority: 7,
  description: 'Earth\'s only natural satellite.', facts: [['Radius', '1,737 km'], ['Distance', '384,400 km']] }));
reg.add(makeBody({ id: 'sol/mars', name: 'Mars', kind: 'planet', parentId: 'sol/sun', upos: kmPos(-1.2 * KM_PER_AU, 0, 0.9 * KM_PER_AU), radiusKm: 3389, wiki: 'Mars', color: '#ff8a5c', labelPriority: 8, facts: [['Radius', '3,389 km']] }));
reg.add(makeBody({ id: 'sol/jupiter', name: 'Jupiter', kind: 'planet', parentId: 'sol/sun', upos: kmPos(2 * KM_PER_AU, 0.1 * KM_PER_AU, -4.8 * KM_PER_AU), radiusKm: 69911, wiki: 'Jupiter', color: '#e8c79a', labelPriority: 8 }));
reg.add(makeBody({ id: 'sol/saturn', name: 'Saturn', kind: 'planet', parentId: 'sol/sun', upos: kmPos(6 * KM_PER_AU, 0, 7.2 * KM_PER_AU), radiusKm: 58232, wiki: 'Saturn', color: '#f1dca0', labelPriority: 8 }));
reg.add(makeBody({ id: 'sol/ceres', name: 'Ceres', kind: 'dwarf_planet', parentId: 'sol/sun', upos: kmPos(2.0 * KM_PER_AU, -0.1 * KM_PER_AU, 1.5 * KM_PER_AU), radiusKm: 470, wiki: null, labelPriority: 5 }));
reg.add(makeBody({ id: 'proc/77123', name: 'Veyra IV', kind: 'planet', real: false, upos: kmPos(KM_PER_AU * 0.98, 4e5, 6e5), radiusKm: 9200, labelPriority: 4, seed: 77123, color: '#9fe0b0',
  facts: [['Type', 'Ocean world'], ['Radius', '9,200 km'], ['Eq. temperature', '288 K']] }));
reg.add(makeBody({ id: 'hip/32349', name: 'Sirius', kind: 'star', upos: lyPos(-1.6, -0.4, 8.4), radiusKm: 1.19e6, wiki: 'Sirius', color: '#cfe0ff', labelPriority: 8,
  star: { spect: 'A1V', teffK: 9940, radiusSun: 1.71, massSun: 2.06, lumSun: 25.4, absMag: 1.42 } }));
reg.add(makeBody({ id: 'name:proxima', name: 'Proxima Centauri', kind: 'star', upos: lyPos(-1.5, -1.2, 3.7), radiusKm: 107280, wiki: 'Proxima Centauri', color: '#ff9a6a', labelPriority: 7 }));
reg.add(makeBody({ id: 'gal/m31', name: 'Andromeda Galaxy', kind: 'galaxy', upos: lyPos(1.8e6, 1.2e6, -1.0e6), radiusKm: 110000 * KM_PER_LY, wiki: 'Andromeda Galaxy', labelPriority: 9,
  description: 'The nearest large galaxy to the Milky Way, on a collision course with us in ~4.5 billion years.', facts: [['Distance', '2.54 Mly'], ['Diameter', '220,000 ly'], ['Type', 'SA(s)b']] }));
reg.add(makeBody({ id: 'bh/sgra', name: 'Sgr A*', kind: 'black_hole', upos: lyPos(-3800, -12000, 23500), radiusKm: 1.2e7, wiki: 'Sagittarius A*', labelPriority: 8 }));
reg.add(makeBody({ id: 'neb/m42', name: 'Orion Nebula', kind: 'nebula', upos: lyPos(300, -500, -1200), radiusKm: 12 * KM_PER_LY, wiki: 'Orion Nebula', labelPriority: 7 }));

// Fake starfield label + search provider
const rng = new RNG(42);
const fakeStars = [];
const greek = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta'], cons = ['Lyrae', 'Cygni', 'Aquilae', 'Draconis', 'Orionis', 'Tauri', 'Persei', 'Ursae Majoris'];
for (let i = 0; i < 60; i++) {
  const v = rng.unitVector ? rng.unitVector() : [rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)];
  const d = rng.range(5, 60);
  fakeStars.push({ id: `fake/${i}`, text: `${greek[i % 8]} ${cons[(i * 3 + 1) % 8]}${i >= 8 ? ' ' + i : ''}`, kind: 'star', priority: rng.range(1, 6),
    upos: lyPos(v[0] * d, v[1] * d, v[2] * d), color: ['#ffd8a8', '#cfe0ff', '#ffffff', '#ffb37a'][i % 4] });
}
reg.addLabelProvider({ labels: () => fakeStars });
const makeFake = s => makeBody({ id: s.id, name: s.text, kind: 'star', upos: s.upos, radiusKm: 8e5, real: true, wiki: null, color: s.color, star: { spect: 'K0III', teffK: 4800, radiusSun: 10, lumSun: 50 } });
reg.addResolver({ resolve: id => { const s = fakeStars.find(f => f.id === id); return s ? makeFake(s) : null; } });
reg.addSearchProvider({ search: (q, limit) => fakeStars.filter(s => s.text.toLowerCase().includes(q)).slice(0, limit).map(s => ({ id: s.id, name: s.text, kind: 'star', subtitle: 'Fake catalogue star', resolve: () => makeFake(s) })) });

// Visuals: spheres for solar bodies, sprite field of stars
const meshes = [];
for (const b of reg.bodies.values()) {
  if (b.kind === 'galaxy' || b.kind === 'nebula' || b.kind === 'black_hole') continue;
  const mat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(b.color).multiplyScalar(b.kind === 'star' ? 3 : 1) });
  const m = new THREE.Mesh(new THREE.SphereGeometry(b.radiusKm, 48, 24), mat); engine.scene.add(m); meshes.push([m, b]);
}
const N = 4000, arr = new Float32Array(N * 3);
for (let i = 0; i < N; i++) { const v = new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize().multiplyScalar(1e15); arr.set([v.x, v.y, v.z], i * 3); }
const pm = new THREE.PointsNodeMaterial({ positionNode: instancedBufferAttribute(new THREE.InstancedBufferAttribute(arr, 3)), sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
pm.sizeNode = float(3); pm.colorNode = vec3(1.4, 1.5, 1.8).mul(smoothstep(0.5, 0.0, length(uv().sub(0.5))));
const sky = new THREE.Sprite(pm); sky.count = N; sky.frustumCulled = false; engine.scene.add(sky);
const tmp = new THREE.Vector3();
engine.addModule({ update() { for (const [m, b] of meshes) engine.relKm(b.upos, m.position); } });

// Stub navigation
const LEVELS = [{ id: 'planet', name: 'Planet' }, { id: 'system', name: 'Solar System' }, { id: 'neighborhood', name: 'Stellar neighbourhood' }, { id: 'galaxy', name: 'Milky Way' }, { id: 'localGroup', name: 'Local Group' }, { id: 'virgo', name: 'Virgo Supercluster' }, { id: 'laniakea', name: 'Laniakea' }];
const LEVEL_DIST_KM = [3e4, 80 * KM_PER_AU, 60 * KM_PER_LY, 2e5 * KM_PER_LY, 8e6 * KM_PER_LY, 1.2e8 * KM_PER_LY, 6e8 * KM_PER_LY];
const dummy = new THREE.PerspectiveCamera();
let flight = null, look = null;
const prev = engine.cam.clone();
const nav = {
  levels: LEVELS, level: 'planet', speedKmS: 0, nearestKm: 0, locationName: 'Earth orbit', autopilot: false,
  goTo(body) {
    const rel = engine.relKm(body.upos, new THREE.Vector3()); const d = rel.length();
    const vd = body.viewDistanceKm || Math.max(body.radiusKm * 4, 1e3);
    const dir = rel.clone().normalize();
    const end = body.upos.clone(); end.km.addScaledVector(dir, -vd);
    flight = { start: engine.cam.clone(), end, t: 0, dur: 2.5, body };
    this.lookAt(body); this.autopilot = true; engine.events.emit('goto:start', body);
  },
  goHome() { this.goTo(earth); },
  stop() { flight = null; this.autopilot = false; },
  lookAt(body) {
    const dir = engine.relKm(body.upos, new THREE.Vector3()).normalize();
    dummy.position.set(0, 0, 0); dummy.up.set(0, 1, 0); dummy.lookAt(dir);
    look = { from: engine.camera.quaternion.clone(), to: dummy.quaternion.clone(), t: 0 };
  },
  zoomOut() { const i = LEVELS.findIndex(l => l.id === this.level); this.zoomTo(LEVELS[Math.min(LEVELS.length - 1, i + 1)].id); },
  zoomTo(id) {
    const i = LEVELS.findIndex(l => l.id === id); if (i < 0) return; this.level = id;
    const back = new THREE.Vector3(); engine.camera.getWorldDirection(back).multiplyScalar(-1);
    const end = earth.upos.clone(); end.km.addScaledVector(back, LEVEL_DIST_KM[i]);
    flight = { start: engine.cam.clone(), end, t: 0, dur: 2.5, body: null }; this.autopilot = true;
  },
};
engine.nav = nav;
engine.addModule({
  update(ctx) {
    if (look) { look.t = Math.min(1, look.t + ctx.dt / 0.8); const e = 1 - Math.pow(1 - look.t, 3); engine.camera.quaternion.slerpQuaternions(look.from, look.to, e); if (look.t >= 1) look = null; }
    if (flight) {
      flight.t = Math.min(1, flight.t + ctx.dt / flight.dur);
      const t = flight.t, e = t * t * (3 - 2 * t);
      engine.cam.ly.lerpVectors(flight.start.ly, flight.end.ly, e); engine.cam.km.lerpVectors(flight.start.km, flight.end.km, e);
      if (t >= 1) { const b = flight.body; flight = null; nav.autopilot = false; if (b) engine.events.emit('goto:end', b); }
    }
    nav.speedKmS = ctx.dt > 0 ? engine.cam.subToKm(prev, tmp).length() / ctx.dt : 0; prev.copy(engine.cam);
    nav.nearestKm = reg.nearestKm(ctx);
    let best = null, bd = Infinity;
    for (const b of reg.bodies.values()) { const d = engine.relKm(b.upos, tmp).length() - b.radiusKm; if (d < bd) { bd = d; best = b; } }
    nav.locationName = best ? (bd < best.radiusKm * 50 ? `${best.name} orbit` : bd < 200 * KM_PER_AU ? 'Solar System' : `Near ${best.name}`) : 'Deep space';
  },
});

// Fake loading progression, then start
const steps = ['Loading star catalogue', 'Building the Milky Way', 'Placing galaxies', 'Compiling shaders'];
for (let i = 0; i < steps.length; i++) { showLoading(steps[i], 0.1 + i * 0.22); await new Promise(r => setTimeout(r, 350)); }
const ui = initUI(engine);
window.__ui = ui; window.__engine = engine;
engine.start();
engine.events.emit('loading', 'Ready', 1);
