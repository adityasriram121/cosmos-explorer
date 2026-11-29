import * as THREE from 'three/webgpu';
import { createHarness } from './harness.js';
import { GalaxyModule } from '../src/render/galaxies.js';
import { mwLocalToWorld } from '../src/procedural/galaxyModel.js';
import { KM_PER_LY } from '../src/core/frames.js';

const real = import.meta.glob(['../src/data/galaxies.js', '../src/data/structures.js']);
const fix = import.meta.glob(['./fixtures/galaxy/*.js']);
async function cat(file, key) {
  const f = real[`../src/data/${file}`] || fix[`./fixtures/galaxy/${file}`];
  return f ? (await f())[key] : [];
}

const start = mwLocalToWorld(0, 0, 150000);
const { engine, setSpeed } = await createHarness({ startLy: start, startKm: [0, 0, 0], speedKmS: 1e15 });
const info = document.getElementById('info');
engine.events.on('loading', (t, f) => info.textContent = `${t} ${(f * 100).toFixed(0)}%`);
const gm = new GalaxyModule(engine, { galaxies: await cat('galaxies.js', 'GALAXIES'), structures: await cat('structures.js', 'STRUCTURES') });
engine.addModule(gm); engine.galaxies = gm;
const t0 = performance.now();
await gm.load();
console.log('galaxies load ms', (performance.now() - t0).toFixed(0), 'entries', gm.entries.length, 'lss', gm.lss.count);
window.engine = engine; window.gm = gm; window.THREE = THREE;

const V = (a) => new THREE.Vector3(...a);
function look(fromLy, toLy, upLy = null) {
  engine.cam.ly.copy(fromLy); engine.cam.km.set(0, 0, 0);
  const dir = toLy.clone().sub(fromLy);
  engine.camera.up.copy(upLy || new THREE.Vector3(0, 1, 0));
  engine.camera.lookAt(dir);
}
const mwN = V(mwLocalToWorld(0, 0, 1)).sub(V(mwLocalToWorld(0, 0, 0))).normalize();
const byName = n => gm.entries.find(e => e.name === n || e.id === n);
function nearGalaxy(id, distD = 1.5, tilt = 0.6) {
  const e = byName(id); if (!e) return;
  const n = V(e.frame.n), u = V(e.frame.u);
  const dir = n.clone().multiplyScalar(Math.cos(tilt)).add(u.clone().multiplyScalar(Math.sin(tilt))).normalize();
  look(e.center.clone().addScaledVector(dir, distD * e.radiusLy * 2), e.center, V(e.frame.v));
}
const views = {
  Digit1: () => look(V(mwLocalToWorld(-20000, -60000, 120000)), V(mwLocalToWorld(0, 0, 0)), mwN),
  Digit2: () => look(V(mwLocalToWorld(-26670, 0, 65)), V(mwLocalToWorld(0, 0, 0)), mwN),
  Digit3: () => look(V(mwLocalToWorld(0, -150000, 8000)), V(mwLocalToWorld(0, 0, 0)), mwN),
  Digit4: () => nearGalaxy('gal/m31', 1.6, 0.9),
  Digit5: () => { const l = byName('gal/lmc'); look(V(mwLocalToWorld(-26670, 0, 65)).lerp(l.center, 0.55).add(V([0, 0, 0])), l.center, mwN); },
  Digit6: () => look(V([0, 0, 0]).addScaledVector(mwN, 5e6).add(V([2e6, 0, 0])), byName('gal/m31').center.clone().multiplyScalar(0.5), null),
  Digit7: () => { const v = gm.lss.structureBodies.find(b => /virgo cluster/i.test(b.name)); const c = v.data.center; look(c.clone().multiplyScalar(0.75).add(V([0, 8e6, 0])), c); },
  Digit8: () => look(V(gm.lss.lanCenter).add(V([0, 5e8, 0])), V(gm.lss.lanCenter), new THREE.Vector3(1, 0, 0)),
  Digit9: () => nearGalaxy('gal/m33', 1.5, 0.3),
};
window.views = views;
const q = new URLSearchParams(location.search).get('view'); if (q && views['Digit' + q]) views['Digit' + q](); else views.Digit1();
addEventListener('keydown', e => {
  if (views[e.code]) views[e.code]();
  if (e.code === 'KeyO') engine.settings.toggle('orbitGalactic');
  if (e.code === 'KeyL') engine.settings.toggle('labels');
  if (e.code === 'BracketRight') engine.settings.set('galaxyBrightness', engine.settings.get('galaxyBrightness') * 1.25);
  if (e.code === 'BracketLeft') engine.settings.set('galaxyBrightness', engine.settings.get('galaxyBrightness') * 0.8);
});
// speed follows proximity
engine.addModule({ update() { const n = engine.registry.nearestKm(engine.ctx); if (isFinite(n)) setSpeed(Math.max(1e6, n * 0.5)); } });

// pick
engine.renderer.domElement.addEventListener('click', ev => {
  const x = ev.clientX / innerWidth * 2 - 1, y = -(ev.clientY / innerHeight) * 2 + 1;
  const b = engine.registry.pick(engine.ctx, x, y); engine.select(b);
});
let sel = null; engine.events.on('select', b => sel = b);

// labels overlay + info
const lbl = document.getElementById('lbl'), pool = [], rel = new THREE.Vector3();
engine.addModule({
  postRender(ctx) {
    if (ctx.frame % 3) return;
    const labs = engine.settings.get('labels') ? engine.registry.labelProviders.flatMap(p => p.labels(ctx)) : [];
    labs.sort((a, b) => b.priority - a.priority);
    let k = 0;
    for (const L of labs.slice(0, 80)) {
      engine.relKm(L.upos, rel); rel.project(ctx.camera);
      if (rel.z > 1 || Math.abs(rel.x) > 1 || Math.abs(rel.y) > 1) continue;
      const d = pool[k] || (pool[k] = lbl.appendChild(document.createElement('div')));
      d.style.display = ''; d.textContent = L.text; d.style.color = L.color;
      d.style.left = ((rel.x + 1) / 2 * innerWidth) + 'px'; d.style.top = ((1 - rel.y) / 2 * innerHeight) + 'px'; k++;
    }
    for (let i = k; i < pool.length; i++) pool[i].style.display = 'none';
    const cl = engine.cam.toLy(new THREE.Vector3());
    const g = gm.galaxyAt(cl);
    const near = engine.registry.nearestKm(ctx) / KM_PER_LY;
    info.textContent = `inside: ${g ? g.name : '—'}   nearest ${near.toExponential(2)} ly\n|cam| ${(cl.length() / 1e6).toFixed(3)} Mly  LSS fade ${gm.lss.fade.toFixed(2)}\nslots: ${gm.slots.map(s => s.entry ? s.entry.name + ' ' + s.fade.toFixed(2) + (s.model.ready ? '' : '…') : '-').join(' | ')}\n` +
      (sel ? `\n${sel.name} [${sel.kind}] ${sel.real ? '' : '(procedural)'}\n${sel.data.subtitle || ''}\n${sel.facts.map(f => f.join(': ')).join('\n')}\n\n${sel.description}` : '');
  },
});
window.gpuTime = async (n = 10) => { const dev = engine.renderer.backend.device; engine.pipeline.render(); await dev.queue.onSubmittedWorkDone(); const t = performance.now(); for (let i = 0; i < n; i++) engine.pipeline.render(); await dev.queue.onSubmittedWorkDone(); return +((performance.now() - t) / n).toFixed(2); };
engine.start();
// test-only capture helper: renders frames synchronously and posts a JPEG to a local capture sink (if running)
const stepFrame = () => { const nf = engine.renderer._nodes?.nodeFrame; if (nf) { nf.update(); engine.renderer.info.frame = nf.frameId; } engine._frame(); }; // works even when rAF is paused
window.stepFrame = stepFrame;
window.cap = async (name = 'cap', frames = 4) => {
  for (let i = 0; i < frames; i++) stepFrame();
  const r = engine.renderer, w = engine.renderer.domElement.width, h = engine.renderer.domElement.height;
  const rt = window._capRT && window._capRT.width === w && window._capRT.height === h ? window._capRT : (window._capRT = new THREE.RenderTarget(w, h));
  r.setRenderTarget(rt); r._nodes?.nodeFrame?.update(); engine.pipeline.render(); r.setRenderTarget(null);
  const px = await r.readRenderTargetPixelsAsync(rt, 0, 0, w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  const img = g.createImageData(w, h);
  img.data.set(px.subarray(0, w * h * 4));
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  g.putImageData(img, 0, 0);
  const url = c.toDataURL('image/jpeg', 0.88);
  try { await fetch('http://127.0.0.1:5199/', { method: 'POST', body: name + ',' + url }); } catch (e) { return 'sink unavailable'; }
  return name + ' ' + url.length;
};
// ?caps=1,2,4 : after load, capture each view in turn (test automation)
const capsQ = new URLSearchParams(location.search).get('caps');
if (new URLSearchParams(location.search).has('orbit')) engine.settings.set('orbitGalactic', true);
if (capsQ) {
  (async () => {
    for (const k of capsQ.split(',')) {
      views['Digit' + k]?.();
      for (let i = 0; i < 500; i++) { stepFrame(); if (i % 8 === 7) await new Promise(r => setTimeout(r, 0)); if (i > 40 && gm.slots.every(s => !s.entry || (s.model.ready && Math.abs(s.fade - 1) < 0.01 || s.fade === 0 && !s.want))) break; }
      await cap('v' + k, 3);
    }
    await fetch('http://127.0.0.1:5199/', { method: 'POST', body: 'done,data:x;base64,' + btoa('done ' + Date.now()) }).catch(() => {});
  })();
}
