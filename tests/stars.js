// Visual test for the starfield + procedural stars.
// Keys: 1 Sun/Orion  2 500 ly out  3 5000 ly out  4 galactic bulge  5 near Sirius (0.3 ly)  6 near Betelgeuse (2 ly)
//       P toggle procedural  [ ] star brightness  K pick screen centre  O look at Orion  B look at Big Dipper  G look at galactic centre
import * as THREE from 'three/webgpu';
import { createHarness } from './harness.js';
import { StarfieldModule } from '../src/render/starfield.js';
import { raDecToWorld, galacticToWorld, KM_PER_LY, GALACTIC_CENTER_LY } from '../src/core/frames.js';

const qs = new URLSearchParams(location.search);
const base = qs.get('data') || '/data/';
const { engine, setSpeed } = await createHarness({ startLy: [0, 0, 0], startKm: [0, 0, 0], speedKmS: 3e10 });
const sf = new StarfieldModule(engine, { starsUrl: base + 'stars.bin', metaUrl: base + 'stars-meta.json', exoUrl: base + 'exoplanets.json' });
engine.addModule(sf); engine.stars = sf;
await sf.load();
window.sf = sf; window.engine = engine; window.THREE = THREE;

const cam = engine.camera;
function lookDir(v) { cam.up.set(0, 1, 0); cam.lookAt(new THREE.Vector3(...v)); }
function lookRaDec(ra, dec) { lookDir(raDecToWorld(ra, dec, 1)); }
function goLy(p, km = [0, 0, 0]) { engine.cam.ly.set(p[0], p[1], p[2]); engine.cam.km.set(...km); }
const presets = {
  Digit1: () => { goLy([0, 0, 0]); lookRaDec(84, 1); setSpeed(3e10); },
  Digit2: () => { goLy(galacticToWorld(90, 4, 500)); lookDir(GALACTIC_CENTER_LY); setSpeed(3e11); },
  Digit3: () => { goLy(galacticToWorld(150, 12, 5000)); lookDir(GALACTIC_CENTER_LY.map((v, k) => v - galacticToWorld(150, 12, 5000)[k])); setSpeed(3e12); },
  Digit4: () => { const p = GALACTIC_CENTER_LY.map(v => v * 0.93); const up = galacticToWorld(0, 90, 300); goLy(p.map((v, k) => v + up[k])); lookDir(GALACTIC_CENTER_LY.map((v, k) => v - p[k])); setSpeed(3e12); },
  Digit5: () => { const i = sf.search('sirius', 1)[0]; const b = i.resolve(); const p = b.upos.ly; goLy([p.x + 0.3, p.y, p.z]); lookDir([-1, 0, 0]); setSpeed(1e9); },
  Digit6: () => { const b = sf.search('betelgeuse', 1)[0].resolve(); const p = b.upos.ly; goLy([p.x, p.y + 2, p.z]); lookDir([0, -1, 0]); setSpeed(1e10); },
  Digit7: () => { const b = sf.search('rigil kentaurus', 1)[0].resolve(); const p = b.upos.ly; goLy([p.x + 0.045, p.y + 0.01, p.z]); lookDir([-1, -0.2, 0]); setSpeed(1e8); },
  // 0.2 ly from the nearest procedural star to a point 500 ly out
  Digit8: () => { const p0 = galacticToWorld(90, 4, 500); goLy(p0); const t0 = Date.now(); while (Date.now() - t0 < 1500) sf.proc.update(new THREE.Vector3(...p0), sf.gal || sf.proc.gal || undefined); const b = sf.nearestStar({ frame: -1 }, 100).body; const q = b.upos.ly; goLy([q.x + 0.2, q.y, q.z]); lookDir([-1, 0, 0]); info.textContent = `near ${b.name} (${b.id})`; setSpeed(1e9); },
  KeyO: () => lookRaDec(84, 1),
  KeyB: () => lookRaDec(178, 56),
  KeyG: () => { const c = engine.cam.toLy(); lookDir(GALACTIC_CENTER_LY.map((v, k) => v - [c.x, c.y, c.z][k])); },
};
const info = document.getElementById('info');
addEventListener('keydown', e => {
  if (presets[e.code]) presets[e.code]();
  if (e.code === 'KeyP') engine.settings.toggle('procedural');
  if (e.code === 'BracketRight') engine.settings.set('starBrightness', engine.settings.get('starBrightness') * 1.25);
  if (e.code === 'BracketLeft') engine.settings.set('starBrightness', engine.settings.get('starBrightness') / 1.25);
  if (e.code === 'KeyK') {
    const b = engine.registry.pick(engine.ctx, 0, 0);
    info.textContent = b ? `${b.name} [${b.id}] ${b.kind}\n${b.description}\n` + b.facts.map(f => f.join(': ')).join('\n') : 'nothing picked';
  }
});
presets.Digit1();

// minimal label overlay (the real UI does this in the app)
const lblRoot = document.getElementById('labels'), pool = [];
const tmp = new THREE.Vector3();
const help = document.getElementById('help');
engine.addModule({
  update(ctx) {
    if (ctx.frame % 4) return;
    const labels = engine.registry.labelProviders.flatMap(p => p.labels(ctx));
    let k = 0;
    for (const l of labels) {
      engine.relKm(l.upos, tmp).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
      if (tmp.z > 1 || tmp.z < -1) continue;
      let el = pool[k]; if (!el) { el = document.createElement('div'); el.className = 'lbl'; lblRoot.appendChild(el); pool.push(el); }
      el.style.display = ''; el.textContent = l.text; el.style.color = l.color;
      el.style.left = ((tmp.x + 1) / 2 * innerWidth) + 'px'; el.style.top = ((1 - tmp.y) / 2 * innerHeight) + 'px'; k++;
    }
    for (; k < pool.length; k++) pool[k].style.display = 'none';
    const p = sf.proc.stats, n = sf.nearest;
    help.textContent = `catalogue ${sf.count}  proc ${p.stars} in ${p.cells} cells (queue ${p.queued}, ${p.genMs.toFixed(1)} ms)\n` +
      `R ${sf.proc.levelR.map(r => r.toFixed(0)).join(' ')}\nnearest ${n ? n.distLy.toFixed(3) + ' ly' : '-'}  mLim ${sf.U.magLimit.value.toFixed(1)}  labels ${labels.length}\n` +
      `1 Sun  2 500ly  3 5000ly  4 bulge  5 Sirius  6 Betelgeuse\nP procedural  [ ] brightness  K pick centre  O/B/G look`;
  },
});
engine.start();
// test helpers: step frames manually (hidden panes throttle rAF), hide overlays for clean screenshots (H key / ?clean)
window.step = async (n = 20) => { for (let k = 0; k < n; k++) { engine._frame(); await new Promise(r => setTimeout(r, 5)); } };
window.clean = (on) => { document.querySelectorAll('body > div').forEach(d => { if (d.style.position === 'fixed' || d.id) d.style.visibility = on ? 'hidden' : ''; }); };
window.presets = presets;
let cleanOn = qs.has('clean'); clean(cleanOn);
addEventListener('keydown', e => { if (e.code === 'KeyH') clean(cleanOn = !cleanOn); });
// ?tick: drive frames with a timer (rAF is throttled when the browser pane is hidden)
if (qs.has('tick')) setInterval(() => { if (document.visibilityState !== 'visible' || qs.has('tick')) engine._frame(); }, 33);
if (qs.get('preset')) { await engine.renderer.compileAsync?.(engine.scene, engine.camera).catch(() => {}); presets['Digit' + qs.get('preset')]?.(); }
window.__ready = true;
