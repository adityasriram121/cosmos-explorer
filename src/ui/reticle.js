// Selection reticle (corner brackets) + off-screen edge arrow.
import { Vector3 } from 'three/webgpu';
import { el, setText } from './dom.js';
import { kindColor } from './kinds.js';
import { projectRel, pixelRadius } from './project.js';
import { formatDistance } from './format.js';

const CORNER = 11;

export class Reticle {
  constructor(engine, parent) {
    this.engine = engine;
    this.c = ['tl', 'tr', 'bl', 'br'].map(k => el(`div.rc.${k}`));
    this.name = el('span.rt-name'); this.dist = el('span.rt-dist');
    this.tag = el('div.rt-tag', null, el('div.rt-tag-in', null, this.name, this.dist));
    this.root = el('div.cx-reticle', null, ...this.c, this.tag);
    this.arrowName = el('span.oa-name');
    this.arrowIcon = el('div.oa-ico', { html: '<svg viewBox="0 0 24 24"><path d="M4 12h13M12 5.5l7 6.5-7 6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
    this.arrow = el('div.cx-offarrow', null, this.arrowIcon, this.arrowName);
    parent.append(this.root, this.arrow);
    this.rel = new Vector3(); this.P = {};
    this.body = null; this.t0 = 0; this.lastText = 0;
    this.mode = '';
    this.arrow.addEventListener('click', () => this.body && engine.nav?.lookAt?.(this.body));
  }

  setBody(body) {
    this.body = body; this.t0 = performance.now(); this.lastText = 0;
    if (body) {
      const col = kindColor(body.kind);
      this.root.style.setProperty('--c', col); this.arrow.style.setProperty('--c', col);
      setText(this.name, body.name || ''); setText(this.arrowName, body.name || '');
    }
    this._mode(body ? this.mode : '');
  }

  _mode(m) {
    if (m === this._m) return; this._m = m;
    this.root.classList.toggle('on', m === 'on');
    this.arrow.classList.toggle('on', m === 'off');
  }

  update(ctx) {
    const b = this.body, engine = this.engine;
    if (!b || !b.upos) { this._mode(''); return; }
    const cam = ctx.camera || engine.camera;
    const W = ctx.width || innerWidth, H = ctx.height || innerHeight, pa = ctx.pixelAngle || (Math.PI / 3) / H;
    const rel = engine.relKm(b.upos, this.rel), d = rel.length();
    const now = performance.now();
    if (now - this.lastText > 100) {
      this.lastText = now;
      setText(this.dist, formatDistance(d - (b.radiusKm || 0)));
    }
    if (!(d > (b.radiusKm || 0) * 1.001)) { this._mode(''); return; }
    const P = this.P, front = projectRel(cam, rel, W, H, P);
    const m = 30;
    if (front && P.x > -m && P.x < W + m && P.y > -m && P.y < H + m) {
      const pr = pixelRadius(b.radiusKm || 0, d, pa);
      let h = Math.max(15, pr * 1.12 + 7);
      if (h > Math.min(W, H) * 0.47) { this._mode(''); return; }
      const t = Math.min(1, (now - this.t0) / 450), e = 1 - Math.pow(1 - t, 3);
      h *= 1 + 1.4 * (1 - e);
      const x = P.x, y = P.y, s = CORNER;
      this.root.style.opacity = (0.25 + 0.75 * e).toFixed(3);
      this.c[0].style.transform = `translate3d(${x - h}px,${y - h}px,0)`;
      this.c[1].style.transform = `translate3d(${x + h - s}px,${y - h}px,0)`;
      this.c[2].style.transform = `translate3d(${x - h}px,${y + h - s}px,0)`;
      this.c[3].style.transform = `translate3d(${x + h - s}px,${y + h - s}px,0)`;
      this.tag.style.transform = `translate3d(${x}px,${y + h + 7}px,0)`;
      this._mode('on');
    } else {
      // Off-screen: point an arrow from the screen centre toward the object.
      let dx = P.vx, dy = -P.vy;
      const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      // inset rectangle that keeps clear of the top panels and the bottom toolbar
      const L = 40, R = W - 40, T = 80, B = H - 135;
      const cx = (L + R) / 2, cy = (T + B) / 2;
      const tt = Math.min((dx > 0 ? R - cx : cx - L) / Math.max(1e-6, Math.abs(dx)), (dy > 0 ? B - cy : cy - T) / Math.max(1e-6, Math.abs(dy)));
      const x = cx + dx * tt, y = cy + dy * tt;
      const ang = Math.atan2(dy, dx);
      this.arrow.style.transform = `translate3d(${x}px,${y}px,0)`;
      this.arrowIcon.style.transform = `translate(-50%,-50%) rotate(${ang}rad)`;
      // place the name toward the inside of the screen
      const lx = -dx * 30, ly = -dy * 22;
      this.arrowName.style.transform = `translate(${lx}px,${ly}px) translate(${dx > 0.3 ? '-100%' : dx < -0.3 ? '0%' : '-50%'},-50%)`;
      this._mode('off');
    }
  }
}
