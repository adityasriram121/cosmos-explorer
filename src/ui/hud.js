// HUD (top-left): brand, location, speed, nearest distance, backend, FPS, autopilot.
import { el, setText } from './dom.js';
import { icon } from './icons.js';
import { formatSpeed, formatDistance } from './format.js';

export class Hud {
  constructor(engine, parent) {
    this.engine = engine;
    this.loc = el('div.hud-loc', { text: '—' });
    this.speed = el('span.hud-v'); this.near = el('span.hud-v');
    this.backend = el('span.badge.hud-backend');
    this.fps = el('span.hud-fps');
    this.auto = el('span.hud-auto', { text: 'Autopilot' });
    this.brand = el('button.hud-brand', { title: 'Collapse HUD', 'aria-label': 'Toggle HUD details' },
      el('span.brand-word', { text: 'COSMOS' }), el('span.brand-sub', { text: 'EXPLORER' }), el('span.hud-chev', { html: icon('chevron') }));
    this.brand.addEventListener('click', () => this.root.classList.toggle('collapsed'));
    this.root = el('div.cx-hud.glass',
      this.brand,
      el('div.hud-body',
        el('div.hud-cap', { text: 'Location' }), this.loc,
        el('div.hud-grid',
          el('span.hud-k', { text: 'Speed' }), this.speed,
          el('span.hud-k', { text: 'Nearest' }), this.near),
        el('div.hud-foot', this.backend, this.fps, this.auto)));
    parent.appendChild(this.root);
    this.frames = 0; this.acc = 0; this.fpsVal = 0;
  }

  /** every frame: accumulate FPS */
  frame(dt) { this.frames++; this.acc += dt; }

  /** ~10 Hz */
  tick() {
    const e = this.engine, nav = e.nav;
    if (this.acc >= 0.5) { this.fpsVal = this.frames / this.acc; this.frames = 0; this.acc = 0; }
    setText(this.fps, this.fpsVal ? `${Math.round(this.fpsVal)} fps` : '— fps');
    setText(this.backend, e.backend || '…');
    if (e.backend !== this._be) { this._be = e.backend; this.backend.classList.toggle('webgpu', e.backend === 'WebGPU'); }
    setText(this.loc, nav?.locationName || 'Deep space');
    setText(this.speed, nav ? formatSpeed(nav.speedKmS) : '—');
    let near = nav?.nearestKm;
    if (near == null && e.ctx && e.registry) { try { near = e.registry.nearestKm(e.ctx); } catch { near = null; } }
    setText(this.near, near == null ? '—' : formatDistance(near));
    const ap = !!nav?.autopilot;
    if (ap !== this._ap) { this._ap = ap; this.auto.classList.toggle('on', ap); }
  }
}
