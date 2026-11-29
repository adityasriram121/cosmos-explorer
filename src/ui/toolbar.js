// Bottom toolbar: home / zoom ladder, layer toggles & sliders, time controls, help.
import { el, setText } from './dom.js';
import { icon } from './icons.js';
import { formatRate, formatUTC } from './format.js';

export const RATES = [
  [1, 'Real-time'], [60, '1 min/s'], [3600, '1 h/s'], [86400, '1 day/s'], [2629800, '1 month/s'], [31557600, '1 yr/s'],
];

const TOGGLES = [
  ['Display', [['labels', 'Labels', 'L'], ['bloom', 'Bloom', 'B'], ['lensing', 'Gravitational lensing']]],
  ['Orbits', [['orbitsPlanets', 'Planet orbits', 'O'], ['orbitsMoons', 'Moon orbits', 'O'], ['orbitsDwarf', 'Dwarf & comet orbits'], ['orbitGalactic', 'Galactic orbit']]],
  ['Structures', [['belts', 'Asteroid & Kuiper belts'], ['oortCloud', 'Oort cloud'], ['procedural', 'Procedural universe']]],
  ['Controls', [['wheelZoom', 'Scroll wheel zooms (off: sets speed)'], ['invertLook', 'Invert look up/down'], ['touchOrbit', 'Touch drag orbits the focused object']]],
];
const SLIDERS = [
  ['starBrightness', 'Star brightness', 0, 3, 0.05],
  ['galaxyBrightness', 'Galaxy brightness', 0, 3, 0.05],
  ['exposure', 'Exposure', 0.1, 4, 0.05],
];

export class Toolbar {
  constructor(engine, parent, { openHelp, toast } = {}) {
    this.engine = engine; this.toast = toast;
    const S = engine.settings, nav = () => engine.nav;
    this.switches = new Map();

    // ── navigation group
    const homeBtn = this.btn('home', 'Home — Earth (H)', () => nav()?.goHome ? nav().goHome() : toast?.('Navigation unavailable'));
    const zoomBtn = this.btn('zoomOut', 'Zoom out one level (Z)', () => nav()?.zoomOut ? nav().zoomOut() : toast?.('Navigation unavailable'));
    this.ladderList = el('div.ld-list');
    const ladderPop = el('div.pop.pop-ladder', null, el('div.pop-title', { text: 'Scale ladder' }), this.ladderList);
    const ladderBtn = this.btn('ladder', 'Scale ladder', () => this.togglePop(ladderPop, ladderBtn));
    this.ladderBtn = ladderBtn;
    this.ladderList.addEventListener('click', e => {
      const b = e.target.closest('[data-level]'); if (!b) return;
      const n = nav(); if (n?.zoomTo) n.zoomTo(b.dataset.level); this.closePops();
    });

    // ── layers group
    const colA = el('div.pop-col'), colB = el('div.pop-col');
    TOGGLES.forEach(([title, items], i) => {
      const col = i < 2 ? colA : colB;
      col.appendChild(el('div.pop-sec', { text: title }));
      for (const [key, label, kbd] of items) col.appendChild(this.switchRow(key, label, kbd));
    });
    colB.appendChild(el('div.pop-sec', { text: 'Brightness' }));
    for (const [key, label, min, max, step] of SLIDERS) colB.appendChild(this.sliderRow(key, label, min, max, step));
    colB.appendChild(this.sliderRow('lookSensitivity', 'Look sensitivity', 0.2, 3, 0.05));
    const layerBody = el('div.pop-body', null, colA, colB);
    const layersPop = el('div.pop.pop-layers', null, el('div.pop-title', { text: 'Layers & rendering' }), layerBody);
    const layersBtn = this.btn('layers', 'Layers & rendering', () => this.togglePop(layersPop, layersBtn));
    this.labelsBtn = this.btn('labels', 'Labels (L)', () => S.toggle('labels'));
    this.orbitsBtn = this.btn('orbits', 'Orbits (O)', () => toggleOrbits(engine));
    const syncQuick = () => {
      this.labelsBtn.classList.toggle('active', !!S.get('labels'));
      this.orbitsBtn.classList.toggle('active', !!(S.get('orbitsPlanets') || S.get('orbitsMoons')));
    };
    S.on('change', syncQuick); syncQuick();

    // ── time group
    this.revBtn = this.btn('reverse', 'Reverse time', () => { const t = engine.time; t.scale = -t.scale; this.tick(true); });
    const slowerBtn = this.btn('slower', 'Slower', () => this.stepRate(-1));
    this.playBtn = this.btn('pause', 'Pause / play time (T)', () => { engine.time.paused = !engine.time.paused; this.tick(true); });
    const fasterBtn = this.btn('faster', 'Faster', () => this.stepRate(1));
    this.rateLabel = el('button.tb-rate', { title: 'Choose time rate' });
    const rateList = el('div.rate-list');
    for (const sign of [1, -1]) for (const [v, label] of RATES) {
      rateList.appendChild(el('button.rate-opt', { dataset: { rate: String(v * sign) }, text: sign < 0 ? `− ${label === 'Real-time' ? 'Reverse real-time' : label}` : label }));
    }
    const ratePop = el('div.pop.pop-rate', null, el('div.pop-title', { text: 'Time rate' }), rateList);
    this.rateLabel.addEventListener('click', () => this.togglePop(ratePop, this.rateLabel));
    rateList.addEventListener('click', e => {
      const b = e.target.closest('[data-rate]'); if (!b) return;
      engine.time.scale = +b.dataset.rate; engine.time.paused = false; this.tick(true); this.closePops();
    });
    this.rateList = rateList;
    const nowBtn = el('button.tb-now', { title: 'Jump to the current date', text: 'Now', onclick: () => { engine.time.setNow?.(); engine.time.scale = 1; engine.time.paused = false; this.tick(true); toast?.('Time synced to now', { key: 'time' }); } });
    this.dateEl = el('span.tb-date'); this.timeEl = el('span.tb-time');
    const clock = el('div.tb-clock', { title: 'Simulation time (UTC)' }, this.dateEl, el('span.tb-tz', null, this.timeEl, ' UTC'));

    const helpBtn = this.btn('help', 'Help (?)', () => openHelp?.());

    this.root = el('div.cx-toolbar',
      el('div.tb.glass',
        el('div.tb-g', homeBtn, zoomBtn, el('div.tb-popwrap', ladderBtn, ladderPop)),
        el('div.tb-sep'),
        el('div.tb-g', this.labelsBtn, this.orbitsBtn, el('div.tb-popwrap', layersBtn, layersPop)),
        el('div.tb-sep'),
        el('div.tb-g.tb-time', this.revBtn, slowerBtn, this.playBtn, fasterBtn, el('div.tb-popwrap', this.rateLabel, ratePop), nowBtn, clock),
        el('div.tb-sep'),
        el('div.tb-g', helpBtn),
      ));
    parent.appendChild(this.root);

    document.addEventListener('pointerdown', e => { if (!e.target.closest('.tb-popwrap')) this.closePops(); });
    this.buildLadder();
    this.tick(true);
  }

  btn(ic, title, onclick) {
    return el('button.ib.tb-b', { title, 'aria-label': title, html: icon(ic), onclick });
  }

  switchRow(key, label, kbd) {
    const S = this.engine.settings;
    const sw = el('button.sw', { role: 'switch', 'aria-label': label });
    const row = el('label.sw-row', { onclick: e => { e.preventDefault(); S.toggle(key); } },
      el('span.sw-l', null, label, kbd ? el('kbd', { text: kbd }) : null), sw);
    const sync = v => { sw.setAttribute('aria-checked', String(!!v)); sw.classList.toggle('on', !!v); };
    S.on(key, sync); sync(S.get(key));
    return row;
  }

  sliderRow(key, label, min, max, step) {
    const S = this.engine.settings;
    const val = el('span.sl-v');
    const input = el('input.sl', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label });
    const sync = v => {
      v = +v; if (!isFinite(v)) v = 1;
      if (document.activeElement !== input) input.value = String(v);
      setText(val, v.toFixed(2));
      input.style.setProperty('--p', `${((v - min) / (max - min)) * 100}%`);
    };
    input.addEventListener('input', () => S.set(key, +input.value));
    input.addEventListener('dblclick', () => S.set(key, 1));
    S.on(key, sync); sync(S.get(key) ?? 1);
    return el('div.sl-row', { title: 'Double-click to reset' }, el('div.sl-top', null, el('span', { text: label }), val), input);
  }

  togglePop(pop, btn) {
    const open = !pop.classList.contains('open');
    this.closePops();
    if (open) {
      pop.classList.add('open'); btn.classList.add('pressed');
      if (pop.classList.contains('pop-ladder')) this.buildLadder();
    }
  }
  closePops() {
    for (const p of this.root.querySelectorAll('.pop.open')) p.classList.remove('open');
    for (const b of this.root.querySelectorAll('.pressed')) b.classList.remove('pressed');
  }

  buildLadder() {
    const levels = this.engine.nav?.levels;
    this.ladderBtn.disabled = !(levels && levels.length);
    if (!levels || !levels.length) {
      if (this._ladderSig !== 'none') { this._ladderSig = 'none'; this.ladderList.innerHTML = '<div class="ld-empty">Unavailable</div>'; }
      return;
    }
    const sig = levels.map(l => l.id).join('|');
    if (sig === this._ladderSig) return; this._ladderSig = sig;
    this.ladderList.innerHTML = '';
    const n = levels.length;
    [...levels].reverse().forEach((l, i) => {
      this.ladderList.appendChild(el('button.ld-step', { dataset: { level: l.id }, style: { '--w': `${40 + 60 * (n - 1 - i) / Math.max(1, n - 1)}%` } },
        el('span.ld-bar2'), el('span.ld-name', { text: l.name || l.id })));
    });
    this._lv = undefined;
  }

  stepRate(dir) {
    const t = this.engine.time, a = Math.abs(t.scale) || 1, sign = t.scale < 0 ? -1 : 1;
    let idx = RATES.findIndex(([v]) => v >= a * 0.999);
    if (idx < 0) idx = RATES.length - 1;
    if (dir > 0 && RATES[idx][0] <= a * 1.001) idx++;
    if (dir < 0) idx--;
    idx = Math.max(0, Math.min(RATES.length - 1, idx));
    t.scale = sign * RATES[idx][0]; t.paused = false;
    this.tick(true);
    this.toast?.(`Time: ${formatRate(t.scale, false)}`, { key: 'time' });
  }

  /** ~10 Hz */
  tick(force = false) {
    const t = this.engine.time; if (!t) return;
    if (this._ladderSig === 'none' && this.engine.nav?.levels?.length) this.buildLadder();
    const { date, time } = formatUTC(t.date);
    setText(this.dateEl, date); setText(this.timeEl, time);
    const key = `${t.paused}|${t.scale}`;
    if (!force && key === this._tk) return; this._tk = key;
    this.playBtn.innerHTML = icon(t.paused ? 'play' : 'pause');
    this.playBtn.classList.toggle('active', !!t.paused);
    this.revBtn.classList.toggle('active', t.scale < 0);
    setText(this.rateLabel, formatRate(t.scale, t.paused));
    this.rateLabel.classList.toggle('paused', !!t.paused);
    for (const b of this.rateList.children) b.classList.toggle('active', +b.dataset.rate === t.scale);
    // highlight current ladder level if navigation exposes it
    const lv = this.engine.nav?.level?.id ?? this.engine.nav?.level ?? this.engine.nav?.levelId;
    if (lv !== this._lv) { this._lv = lv; for (const b of this.ladderList.children) b.classList?.toggle('active', b.dataset?.level === lv); }
  }
}

export function toggleOrbits(engine) {
  const S = engine.settings; const v = !(S.get('orbitsPlanets') || S.get('orbitsMoons'));
  S.set('orbitsPlanets', v); S.set('orbitsMoons', v);
  return v;
}
