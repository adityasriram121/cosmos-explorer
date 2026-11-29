import * as THREE from 'three/webgpu';
import { Engine } from './core/engine.js';
import { Navigation } from './nav/navigation.js';

const container = document.getElementById('app');

async function tryImport(label, fn) {
  try { return await fn(); } catch (e) { console.error(`[${label}] failed to load`, e); return null; }
}

async function boot() {
  const ui = await tryImport('ui', () => import('./ui/ui.js'));
  try { await import('./style.css'); } catch { /* optional */ }
  ui?.showLoading?.('Igniting the renderer…', 0.02);

  const engine = new Engine(container);
  window.cosmos = engine; // handy for debugging in the console
  await engine.init();
  const loading = (t, f) => { engine.events.emit('loading', t, f); ui?.showLoading?.(t, f); };

  // --- star systems (Solar System always present)
  loading('Charting the Solar System…', 0.1);
  const sysMod = await tryImport('systems', () => import('./systems/systemManager.js'));
  let systems = null;
  if (sysMod) { systems = new sysMod.SystemManager(engine); try { await systems.load(); } catch (e) { console.error('systems.load', e); } }
  engine.systems = systems;

  // --- navigation goes right after systems so the camera follows bodies in the same frame
  const nav = new Navigation(engine, { systems });
  engine.nav = nav;
  if (systems) engine.addModule(systems);
  engine.addModule(nav);

  // --- the rest of the universe
  loading('Loading 110,000 stars…', 0.25);
  const starMod = await tryImport('starfield', () => import('./render/starfield.js'));
  if (starMod) { const sf = new starMod.StarfieldModule(engine); engine.stars = sf; engine.addModule(sf); try { await sf.load(); } catch (e) { console.error('starfield.load', e); } }

  loading('Spinning up galaxies…', 0.45);
  const galMod = await tryImport('galaxies', () => import('./render/galaxies.js'));
  if (galMod) { const gm = new galMod.GalaxyModule(engine); engine.galaxies = gm; engine.addModule(gm); try { await gm.load(); } catch (e) { console.error('galaxies.load', e); } }

  loading('Painting nebulae…', 0.65);
  const dsMod = await tryImport('deepsky', () => import('./render/deepSky.js'));
  if (dsMod) { const ds = new dsMod.DeepSkyModule(engine); engine.addModule(ds); try { await ds.load(); } catch (e) { console.error('deepsky.load', e); } }

  loading('Bending spacetime…', 0.8);
  const bhMod = await tryImport('blackholes', () => import('./render/blackHole.js'));
  if (bhMod) { const bh = new bhMod.BlackHoleModule(engine); engine.addModule(bh); try { await bh.load(); } catch (e) { console.error('blackhole.load', e); } }

  // --- start at home: Earth, on the day side
  placeAtEarth(engine, nav);

  loading('Ready', 1);
  try { ui?.initUI?.(engine); } catch (e) { console.error('initUI', e); }
  engine.start();
  ui?.hideLoading?.();
}

function placeAtEarth(engine, nav) {
  const earth = engine.registry.get('sol/earth');
  const sun = engine.registry.get('sol/sun');
  if (!earth) { engine.cam.km.set(0, 2e8, 4e8); return; }
  engine.systems?.preUpdate?.({ jd: engine.time.jd });
  const toSun = sun.upos.subToKm(earth.upos, new THREE.Vector3()).normalize();
  const side = new THREE.Vector3().crossVectors(toSun, new THREE.Vector3(0, 1, 0)).normalize();
  const offset = toSun.clone().multiplyScalar(0.55).addScaledVector(side, 0.8).addScaledVector(new THREE.Vector3(0, 1, 0), 0.25).normalize().multiplyScalar(earth.radiusKm * 3.4);
  engine.cam.copy(earth.upos); engine.cam.addKm(offset);
  const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), offset.clone().negate(), new THREE.Vector3(0, 1, 0));
  engine.camera.quaternion.setFromRotationMatrix(m);
  // nudge the view so the Earth sits off-centre with the Sun-lit limb visible
  engine.camera.rotateY(0.18);
  nav.follow = { body: earth, offset };
  engine.select(earth);
}

boot().catch(e => {
  console.error(e);
  const el = document.getElementById('fatal');
  if (el) { el.style.display = 'block'; el.textContent = 'Failed to start: ' + (e?.message || e); }
});
