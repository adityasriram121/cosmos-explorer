// LabelManager: decluttered DOM labels for registry bodies + label providers.
import { Vector3 } from 'three/webgpu';
import { el } from './dom.js';
import { kindColor } from './kinds.js';
import { projectRel, pixelRadius } from './project.js';

const MAX_LABELS = 120;
const MAX_NODES = 360;
const CELL = 64;
const LABEL_H = 16;
const CHAR_W = 6.4;

export class LabelManager {
  constructor(engine, parent, { onSelect, onGo } = {}) {
    this.engine = engine;
    this.onSelect = onSelect; this.onGo = onGo;
    this.layer = el('div.cx-labels');
    parent.appendChild(this.layer);
    this.nodes = new Map();       // key -> node
    this.cands = [];              // pooled candidate records
    this.placed = [];             // placed candidates this frame
    this.grid = [];               // per-cell arrays of placed rects
    this.rel = new Vector3();
    this.proj = {};
    this.frame = 0;
    this.enabled = engine.settings.get('labels') !== false;
    engine.settings.on('labels', v => { this.enabled = !!v; this.layer.classList.toggle('off', !v); });
    this.layer.classList.toggle('off', !this.enabled);

    this.layer.addEventListener('click', e => this._click(e, false));
    this.layer.addEventListener('dblclick', e => this._click(e, true));
    this.layer.addEventListener('pointerdown', e => e.stopPropagation());
  }

  async _click(e, dbl) {
    const n = e.target.closest('.cx-label'); if (!n || !n._ref) return;
    e.preventDefault(); e.stopPropagation();
    let body = n._ref.body;
    if (!body && n._ref.pid) {
      try { body = await this.engine.registry.resolve(n._ref.pid); } catch (err) { console.warn('label resolve failed', err); }
    }
    if (!body) return;
    if (dbl) this.onGo?.(body); else this.onSelect?.(body);
  }

  _cand(i) { let c = this.cands[i]; if (!c) { c = this.cands[i] = { flip: false, key: '', text: '', kind: '', color: '', dot: '', score: 0, prio: 0, x: 0, y: 0, ox: 0, pr: 0, w: 0, body: null, pid: null, edge: 0 }; } return c; }

  update(ctx) {
    this.frame++;
    if (!this.enabled) return;
    const engine = this.engine, reg = engine.registry, cam = ctx.camera || engine.camera;
    if (!reg || !cam) return;
    const W = ctx.width || innerWidth, H = ctx.height || innerHeight, pa = ctx.pixelAngle || (Math.PI / 3) / H;
    const sel = engine.selected, rel = this.rel, P = this.proj;
    let n = 0;
    const consider = (key, text, kind, color, prio, upos, radiusKm, body, pid) => {
      if (!upos || !text) return;
      engine.relKm(upos, rel);
      const d = rel.length();
      if (!(d > 0) || d < radiusKm * 1.02) return;          // inside / at the object
      if (!projectRel(cam, rel, W, H, P)) return;
      if (P.x < -40 || P.x > W + 40 || P.y < -20 || P.y > H + 20) return;
      const pr = radiusKm > 0 ? pixelRadius(radiusKm, d, pa) : 0;
      if (pr > Math.max(W, H) * 0.6) return;                  // fills the view — no label
      const c = this._cand(n++);
      const node = this.nodes.get(key);
      c.key = key; c.text = text; c.kind = kind; c.body = body; c.pid = pid;
      c.color = kindColor(kind);
      c.dot = color && color !== '#ffffff' && color !== '#fff' ? color : c.color;
      c.prio = prio;
      // Priority, bigger apparent size, hysteresis for labels already shown (reduces flicker).
      c.score = prio + Math.min(3, pr * 0.08) + (node && node._on ? 0.75 : 0);
      c.pr = pr; c.x = P.x; c.y = P.y;
      c.ox = pr > 4 ? pr * 0.72 + 5 : 0;
      c.w = text.length * CHAR_W + 14;
      c.flip = P.x + c.ox + c.w > W - 6;                     // near the right edge: text on the left
      c.edge = Math.max(Math.abs(P.ndcX), Math.abs(P.ndcY));
    };

    for (const b of reg.bodies.values()) {
      if (b.showLabel === false || b === sel) continue;
      consider(b.id, b.name, b.kind, b.color, b.labelPriority ?? 5, b.upos, b.radiusKm || 0, b, null);
    }
    for (const p of reg.labelProviders) {
      let arr; try { arr = p.labels(ctx); } catch (e) { if (!p._err) console.error('label provider', e); p._err = true; continue; }
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const it = arr[i]; if (sel && it.id === sel.id) continue;
        if (it.id && reg.bodies.has(it.id)) continue;            // already labelled as a body
        consider('p:' + it.id, it.text, it.kind, it.color, it.priority ?? 3, it.upos, it.radiusKm || 0, null, it.id);
      }
    }

    // Sort by score (desc) and place with a coarse screen grid overlap test.
    const cands = this.cands;
    const list = this._list || (this._list = []); list.length = 0;
    for (let i = 0; i < n; i++) list.push(cands[i]);
    list.sort((a, b) => b.score - a.score);
    const cols = Math.ceil(W / CELL) + 1, rows = Math.ceil(H / CELL) + 1, grid = this.grid;
    const cellCount = cols * rows;
    for (let i = 0; i < Math.max(grid.length, cellCount); i++) { if (!grid[i]) grid[i] = []; else grid[i].length = 0; }
    const placed = this.placed; placed.length = 0;
    for (let i = 0; i < list.length && placed.length < MAX_LABELS; i++) {
      const c = list[i];
      const x0 = c.flip ? c.x - c.ox - c.w : c.x + c.ox - 5, x1 = c.flip ? c.x - c.ox + 5 : c.x + c.ox + c.w, y0 = c.y - LABEL_H / 2 - 1, y1 = c.y + LABEL_H / 2 + 1;
      const cx0 = Math.max(0, Math.floor(x0 / CELL)), cx1 = Math.min(cols - 1, Math.floor(x1 / CELL));
      const cy0 = Math.max(0, Math.floor(y0 / CELL)), cy1 = Math.min(rows - 1, Math.floor(y1 / CELL));
      let hit = false;
      for (let gy = cy0; gy <= cy1 && !hit; gy++) for (let gx = cx0; gx <= cx1 && !hit; gx++) {
        const cell = grid[gy * cols + gx];
        for (let k = 0; k < cell.length; k++) { const r = cell[k]; if (x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0) { hit = true; break; } }
      }
      if (hit) continue;
      c.x0 = x0; c.x1 = x1; c.y0 = y0; c.y1 = y1;
      for (let gy = cy0; gy <= cy1; gy++) for (let gx = cx0; gx <= cx1; gx++) grid[gy * cols + gx].push(c);
      placed.push(c);
    }

    // Write to DOM.
    const f = this.frame;
    for (let i = 0; i < placed.length; i++) {
      const c = placed[i];
      let node = this.nodes.get(c.key);
      if (!node) node = this._makeNode(c.key);
      node._used = f;
      node._ref.body = c.body; node._ref.pid = c.pid;
      if (node._text !== c.text) { node._text = c.text; node._txt.textContent = c.text; }
      if (node._color !== c.color) { node._color = c.color; node.style.setProperty('--c', c.color); }
      if (node._dotc !== c.dot) { node._dotc = c.dot; node.style.setProperty('--d', c.dot); }
      const nodot = c.ox > 0;
      if (node._nodot !== nodot) { node._nodot = nodot; node.classList.toggle('nodot', nodot); }
      if (node._flip !== c.flip) { node._flip = c.flip; node.classList.toggle('flip', c.flip); }
      // fade by priority and toward the screen edges
      let op = 0.5 + 0.05 * Math.min(10, Math.max(0, c.prio));
      if (c.edge > 0.82) op *= Math.max(0.15, 1 - (c.edge - 0.82) / 0.18);
      op = Math.round(op * 20) / 20;
      if (node._op !== op) { node._op = op; node._in.style.opacity = op; }
      const tx = Math.round((c.flip ? c.x - c.ox : c.x + c.ox) * 2) / 2, ty = Math.round(c.y * 2) / 2;
      if (node._x !== tx || node._y !== ty) { node._x = tx; node._y = ty; node.style.transform = `translate3d(${tx}px,${ty}px,0)`; }
      if (!node._on) { node._on = true; node.classList.add('on'); }
    }
    let excess = this.nodes.size - MAX_NODES;
    for (const [key, node] of this.nodes) {
      if (node._used === f) continue;
      if (node._on) { node._on = false; node.classList.remove('on'); node._ref.body = null; }
      if (excess > 0 && f - node._used > 60) { node.remove(); this.nodes.delete(key); excess--; }
    }
  }

  _makeNode(key) {
    const txt = el('span.lb-t');
    const inner = el('div.lb-in', null, el('span.lb-d'), txt);
    const node = el('div.cx-label', null, inner);
    node._txt = txt; node._in = inner; node._ref = { body: null, pid: null }; node._on = false; node._used = 0;
    this.layer.appendChild(node);
    this.nodes.set(key, node);
    return node;
  }
}
