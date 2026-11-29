import { Vector3 } from 'three/webgpu';
import { UPos } from './upos.js';

/**
 * Body = anything the user can select, label, search, or fly to.
 * Kinds: star, planet, dwarf_planet, moon, asteroid, comet, galaxy, black_hole, neutron_star,
 *        white_dwarf, nebula, cluster, galaxy_group, supercluster, structure.
 */
export function makeBody(o) {
  return {
    id: o.id,                       // stable unique id, e.g. 'sol/earth', 'hip/32349', 'gal/M31', 'proc/123456'
    name: o.name,
    kind: o.kind,
    upos: o.upos || new UPos(),     // keep current every frame for moving bodies
    radiusKm: o.radiusKm ?? 1000,
    parentId: o.parentId ?? null,
    real: o.real ?? true,           // documented object vs procedurally generated
    wiki: o.wiki ?? null,           // Wikipedia article title (or full URL), null for procedural
    description: o.description ?? '',
    facts: o.facts || [],           // [[label, value], ...] for the info panel
    color: o.color || '#ffffff',    // UI accent colour
    labelPriority: o.labelPriority ?? 5, // 0..10, higher wins label declutter
    showLabel: o.showLabel ?? true,
    viewDistanceKm: o.viewDistanceKm ?? null, // preferred go-to distance (default radius*4)
    seed: o.seed ?? 0,
    star: o.star || null,           // for stars: {teffK, radiusSun, lumSun, massSun, spect, absMag, ci, exoplanets?}
    data: o.data || {},             // anything module-specific
  };
}

export class Registry {
  constructor(engine) {
    this.engine = engine;
    this.bodies = new Map();
    this.pickProviders = [];      // { pick(ray, ctx) -> {body, px} | null }   px = angular miss in pixels
    this.searchProviders = [];    // { search(query, limit) -> [{id, name, kind, subtitle, resolve: () => Body|Promise<Body>}] }
    this.labelProviders = [];     // { labels(ctx) -> [{id, text, upos, kind, priority, color}] }
    this.proximityProviders = []; // { nearestKm(ctx) -> distance (km) from camera to nearest surface/object of this provider }
    this.resolvers = [];          // { resolve(id) -> Body | Promise<Body> | null }
  }
  add(b) { this.bodies.set(b.id, b); this.engine.events.emit('body:add', b); return b; }
  remove(b) { const id = typeof b === 'string' ? b : b.id; const x = this.bodies.get(id); if (x) { this.bodies.delete(id); this.engine.events.emit('body:remove', x); } }
  get(id) { return this.bodies.get(id) || null; }
  addPickProvider(p) { this.pickProviders.push(p); }
  addSearchProvider(p) { this.searchProviders.push(p); }
  addLabelProvider(p) { this.labelProviders.push(p); }
  addProximityProvider(p) { this.proximityProviders.push(p); }
  addResolver(p) { this.resolvers.push(p); }

  /** Find a body by id across registry + resolvers. */
  async resolve(id) {
    const b = this.get(id); if (b) return b;
    for (const r of this.resolvers) { const x = await r.resolve(id); if (x) return x; }
    return null;
  }

  search(query, limit = 30) {
    const q = norm(query); if (!q) return [];
    const out = [], seen = new Set();
    const push = (r) => { if (!seen.has(r.id)) { seen.add(r.id); out.push(r); } };
    for (const b of this.bodies.values()) {
      const s = score(norm(b.name), q); if (s > 0 && b.real !== false) push({ id: b.id, name: b.name, kind: b.kind, subtitle: b.data.subtitle || '', score: s + 0.5, priority: b.labelPriority, resolve: () => b });
    }
    for (const p of this.searchProviders) {
      try { for (const r of p.search(q, limit)) push({ score: r.score ?? score(norm(r.name), q), ...r }); } catch (e) { console.error(e); }
    }
    out.sort((a, b) => b.score - a.score || (b.priority ?? 0) - (a.priority ?? 0) || a.name.length - b.name.length);
    return out.slice(0, limit);
  }

  /** Pick at normalized device coords. Returns Body or null. */
  pick(ctx, ndcX, ndcY) {
    const cam = ctx.camera;
    const dir = new Vector3(ndcX, ndcY, 0.5).unproject(cam).normalize(); // camera is at the origin
    const ray = { dir, cam: ctx.cam, pixelAngle: ctx.pixelAngle };
    let best = null, bestPx = 10; // accept within 10 px
    const rel = new Vector3();
    for (const b of this.bodies.values()) {
      if (b.data.pickable === false) continue;
      ctx.engine.relKm(b.upos, rel); const d = rel.length(); if (d <= 0) continue;
      const vol = VOLUMETRIC.has(b.kind);
      if (vol && d < b.radiusKm) continue; // inside a galaxy/nebula: don't let it swallow every click
      const ang = Math.acos(Math.min(1, rel.dot(dir) / d));
      const angRad = Math.asin(Math.min(1, b.radiusKm / d)) * (vol ? 0.5 : 1);
      const px = Math.max(0, ang - angRad) / ctx.pixelAngle - (b.labelPriority * 0.05);
      if (px < bestPx) { bestPx = px; best = b; }
    }
    for (const p of this.pickProviders) {
      try { const r = p.pick(ray, ctx); if (r && r.px < bestPx) { bestPx = r.px; best = r.body; } } catch (e) { console.error(e); }
    }
    return best;
  }

  nearestKm(ctx) {
    let m = Infinity; const rel = new Vector3();
    for (const b of this.bodies.values()) {
      if (b.data.proximity === false || (VOLUMETRIC.has(b.kind) && b.data.proximity !== true)) continue;
      const d = ctx.engine.relKm(b.upos, rel).length() - b.radiusKm; if (d < m) m = d;
    }
    for (const p of this.proximityProviders) { try { const d = p.nearestKm(ctx); if (d < m) m = d; } catch (e) { console.error(e); } }
    return m;
  }
}

export const VOLUMETRIC = new Set(['galaxy', 'nebula', 'cluster', 'galaxy_group', 'supercluster', 'structure', 'void']);

function norm(s) { return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9+*]+/g, ' ').trim(); }
export function score(name, q) {
  if (!name) return 0;
  if (name === q) return 10;
  if (name.startsWith(q)) return 6;
  if (name.split(' ').some(w => w.startsWith(q))) return 4;
  if (name.includes(q)) return 2;
  return 0;
}
export { norm as normalizeName };
