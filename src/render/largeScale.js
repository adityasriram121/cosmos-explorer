// Large-scale structure: ~150k procedural galaxies out to ~600 Mly forming a cosmic web anchored on the real
// STRUCTURES (clusters / superclusters / walls / voids), shaped like the Laniakea basin; plus faint
// volumetric glows for superclusters and Laniakea flow lines. Also registers STRUCTURES as Bodies.
import * as THREE from 'three/webgpu';
import {
  instancedBufferAttribute, uniform, float, vec3, uv, dot, exp, clamp, min, max, length, smoothstep, varying,
  instanceIndex, int, select, attribute,
} from 'three/tsl';
import { KM_PER_LY, raDecToWorld, supergalacticXYZToWorld, OBLIQUITY } from '../core/frames.js';
import { UPos } from '../core/upos.js';
import { makeBody } from '../core/registry.js';
import { makeGalaxyFrame } from '../procedural/galaxyModel.js';
import { RNG, hashInts, hashString } from '../procedural/rng.js';
import { uPixelAngle, uGalaxyBright, smoothstepJS } from './milkyWay.js';

const MLY = 1e6;
const TYPES = ['elliptical', 'lenticular', 'spiral', 'irregular'];
const ENV = ['cluster core', 'cluster', 'filament', 'wall', 'field'];
const KIND_COLORS = { galaxy_group: '#a8c8ff', cluster: '#ffd49a', supercluster: '#ffb870', structure: '#d0a8ff', void: '#7f8fb0' };
const CE = Math.cos(OBLIQUITY), SE = Math.sin(OBLIQUITY);

/** World (ly) -> [raDeg, decDeg, dist]. */
export function worldToRaDec(x, y, z) {
  const ex = x, ey = -z, ez = y;
  const qx = ex, qy = CE * ey - SE * ez, qz = SE * ey + CE * ez;
  const r = Math.hypot(qx, qy, qz) || 1;
  let ra = Math.atan2(qy, qx) * 180 / Math.PI; if (ra < 0) ra += 360;
  return [ra, Math.asin(qz / r) * 180 / Math.PI, r];
}
function pgxName(x, y, z) {
  const [ra, dec] = worldToRaDec(x, y, z);
  const h = Math.floor(ra / 15), m = Math.floor((ra / 15 - h) * 60);
  const s = dec < 0 ? '-' : '+', ad = Math.abs(dec), dd = Math.floor(ad), dm = Math.floor((ad - dd) * 60);
  const p2 = n => String(n).padStart(2, '0');
  return `PGX ${p2(h)}${p2(m)}${s}${p2(dd)}${p2(dm)}`;
}
const fmtMly = ly => ly >= 1e9 ? `${(ly / 1e9).toFixed(2)} billion ly` : ly >= 1e6 ? `${(ly / 1e6).toFixed(ly >= 1e8 ? 0 : 1)} million ly` : `${Math.round(ly).toLocaleString('en-US')} ly`;

export class LargeScale {
  constructor(engine, galaxyModule, structures = [], opts = {}) {
    this.engine = engine; this.gm = galaxyModule;
    this.structures = structures || [];
    this.N = opts.count ?? 150000;
    this.maxR = opts.radiusLy ?? 600 * MLY;
    this.cell = 2 * MLY;
    this.entryCache = new Map();
    this.bodyCache = new Map();
    this.structureBodies = [];
    this.fade = 0;
    this.uFade = uniform(0);
    this.uCamLy = uniform(new THREE.Vector3());
    this.uNear = [0, 1].map(() => ({ idx: uniform(-1, 'int'), fade: uniform(0), i: -1 }));
    this.originUPos = new UPos();
    this._v = new THREE.Vector3();
  }

  build() {
    this._registerStructures();
    this._generate();
    this._buildGalaxySprites();
    this._buildWebGlow();
    this._buildSuperclusterGlow();
    this._buildFlowLines();
  }

  // ------------------------------------------------------------------ structures as bodies
  _registerStructures() {
    const R = this.engine.registry;
    for (const s of this.structures) {
      if (s.ra == null || s.dec == null) continue;
      const p = raDecToWorld(s.ra, s.dec, s.distLy || 0);
      const r = s.radiusLy || 1e6;
      const facts = (s.facts || []).slice();
      const has = re => facts.some(f => re.test(String(f[0])));
      if (!has(/dist/i) && s.distLy) facts.push(['Distance', fmtMly(s.distLy)]);
      if (!has(/diam|size|radius/i)) facts.push(['Diameter', fmtMly(2 * r)]);
      if (s.members && !has(/member/i)) facts.push(['Members', String(s.members)]);
      const sub = { galaxy_group: 'Galaxy group', cluster: 'Galaxy cluster', supercluster: 'Supercluster', structure: 'Large-scale structure', void: 'Cosmic void' }[s.kind] || 'Structure';
      const body = makeBody({
        id: s.id, name: s.name, kind: s.kind || 'structure', upos: UPos.ly(p[0], p[1], p[2]), radiusKm: r * KM_PER_LY,
        real: true, wiki: s.wiki ?? s.name, description: s.description || '', facts, color: KIND_COLORS[s.kind] || '#d0c0ff',
        labelPriority: Math.round(Math.min(9, Math.max(3, 3 + Math.log10(r / 1e6) * 2.4))), showLabel: false,
        viewDistanceKm: r * 2.6 * KM_PER_LY,
        data: { pickable: false, proximity: false, subtitle: sub, altNames: s.altNames || [], structure: s, provider: 'galaxies', center: new THREE.Vector3(...p), radiusLy: r },
      });
      this.structureBodies.push(body);
      R.add(body);
    }
  }

  // ------------------------------------------------------------------ cosmic web generation
  _generate() {
    const rng = new RNG(hashString('cosmic-web-v1'));
    const nodes = [], voids = [];
    let lanCenter = null, lanR = 260 * MLY;
    const inR = (p) => { const r = Math.hypot(p[0], p[1], p[2]); return r > 7 * MLY && r < this.maxR * 1.05; };
    for (const b of this.structureBodies) {
      const s = b.data.structure, c = b.data.center, r = b.data.radiusLy;
      const P = [c.x, c.y, c.z];
      if (/laniakea/i.test(s.name)) { lanCenter = P; lanR = r; continue; }
      // voids: only real, bounded underdensities inside our volume (skip e.g. the 2-Gly KBC "void" around us)
      if (s.kind === 'void') { if (r < 400 * MLY && c.length() > r) voids.push({ p: P, r }); continue; }
      if (c.length() < 7 * MLY) continue; // Local Group: real catalog only
      if (c.length() - r > this.maxR) continue; // beyond the simulated volume (e.g. Sloan / Hercules–CrB walls)
      if (s.kind === 'cluster') { if (inR(P)) nodes.push({ p: P, m: Math.min(6, Math.max(0.8, Math.pow(r / 4e6, 1.4) * 2.2)), rc: Math.max(0.7 * MLY, r * 0.14), real: true }); }
      else if (s.kind === 'galaxy_group') nodes.push({ p: P, m: 0.3, rc: Math.max(0.3 * MLY, r * 0.3), real: true });
      else if (s.kind === 'supercluster') {
        const n = Math.min(14, Math.max(2, Math.round(r / 18e6)));
        for (let i = 0; i < n; i++) { const q = [P[0] + rng.normal() * r * 0.42, P[1] + rng.normal() * r * 0.42, P[2] + rng.normal() * r * 0.42]; if (inR(q)) nodes.push({ p: q, m: 0.6 + rng.next() * 2, rc: 0.8 * MLY, real: false }); }
      } else if (s.kind === 'structure') { // wall / filament: chain of nodes
        const dir = rng.unitVector(); const n = Math.min(12, Math.max(3, Math.round(r / 25e6)));
        for (let i = 0; i < n; i++) { const t = (i / (n - 1) - 0.5) * 2 * Math.min(r, 150 * MLY); const q = [P[0] + dir[0] * t + rng.normal() * r * 0.08, P[1] + dir[1] * t + rng.normal() * r * 0.08, P[2] + dir[2] * t + rng.normal() * r * 0.08]; if (inR(q)) nodes.push({ p: q, m: 0.5 + rng.next() * 1.5, rc: 0.8 * MLY, real: false }); }
      }
    }
    if (!lanCenter) lanCenter = raDecToWorld(243, -60, 250 * MLY);
    this.lanCenter = lanCenter; this.lanR = lanR;
    const inVoid = (x, y, z, k = 0.92) => voids.some(v => (x - v.p[0]) ** 2 + (y - v.p[1]) ** 2 + (z - v.p[2]) ** 2 < (v.r * k) ** 2);
    const okNode = (p) => { const r = Math.hypot(p[0], p[1], p[2]); return r > 16 * MLY && r < this.maxR && !inVoid(p[0], p[1], p[2], 1.0); };
    const mass = () => Math.min(5, 0.22 / Math.pow(Math.max(0.02, rng.next()), 0.62));
    // Laniakea basin: nodes flattened along the supergalactic plane around the basin centre
    const tmp = [0, 0, 0];
    for (let i = 0; i < 300; i++) {
      supergalacticXYZToWorld(rng.normal() * lanR * 0.4, rng.normal() * lanR * 0.4, rng.normal() * lanR * 0.14, tmp);
      const p = [lanCenter[0] + tmp[0], lanCenter[1] + tmp[1], lanCenter[2] + tmp[2]];
      if (okNode(p)) nodes.push({ p, m: mass(), rc: 0.7 * MLY, real: false });
    }
    // clustered field of nodes through the whole volume
    for (let i = 0; i < 170; i++) {
      const v = rng.unitVector(), r = this.maxR * Math.cbrt(rng.next());
      const c = [v[0] * r, v[1] * r, v[2] * r];
      const k = 1 + rng.poisson(2.6);
      for (let j = 0; j < k; j++) {
        const p = [c[0] + rng.normal() * 38 * MLY, c[1] + rng.normal() * 38 * MLY, c[2] + rng.normal() * 38 * MLY];
        if (okNode(p)) nodes.push({ p, m: mass(), rc: 0.7 * MLY, real: false });
      }
    }
    for (const n of nodes) n.rc *= Math.sqrt(Math.max(0.3, n.m));
    this.nodes = nodes;

    // filaments: k nearest neighbours
    const edges = [], seen = new Set(), NN = nodes.length;
    for (let i = 0; i < NN; i++) {
      const a = nodes[i].p, best = [];
      for (let j = 0; j < NN; j++) {
        if (j === i) continue; const b = nodes[j].p;
        const d2 = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
        if (best.length < 3 || d2 < best[best.length - 1][0]) { best.push([d2, j]); best.sort((x, y) => x[0] - y[0]); if (best.length > 3) best.length = 3; }
      }
      for (const [d2, j] of best) {
        if (d2 > (125 * MLY) ** 2) continue;
        const key = i < j ? i * 100000 + j : j * 100000 + i;
        if (seen.has(key)) continue; seen.add(key);
        edges.push({ a: i, b: j, len: Math.sqrt(d2) });
      }
    }
    this.edges = edges;
    // walls: triangles of mutually connected nodes
    const adj = nodes.map(() => new Set()); for (const e of edges) { adj[e.a].add(e.b); adj[e.b].add(e.a); }
    const tris = [];
    for (const e of edges) for (const k of adj[e.a]) if (k !== e.b && adj[e.b].has(k) && k > e.a && k > e.b) tris.push([e.a, e.b, k]);

    // --- emit galaxies
    const N = this.N;
    const P = this.P = new Float32Array(N * 4), C = this.C = new Float32Array(N * 4);
    const T = this.T = new Uint8Array(N), ENVI = this.ENV = new Uint8Array(N);
    let n = 0;
    const emit = (x, y, z, env, r2rc) => {
      if (n >= N) return false;
      const rr = x * x + y * y + z * z;
      if (rr < (6 * MLY) ** 2 || rr > (this.maxR * 1.08) ** 2) return true;
      if (env >= 2 && inVoid(x, y, z)) return true;
      let t;
      const u = rng.next();
      if (env === 0) t = u < 0.7 ? 0 : u < 0.9 ? 1 : 2;
      else if (env === 1) t = u < 0.38 ? 0 : u < 0.62 ? 1 : u < 0.93 ? 2 : 3;
      else if (env === 4) t = u < 0.08 ? 0 : u < 0.14 ? 1 : u < 0.72 ? 2 : 3;
      else t = u < 0.09 ? 0 : u < 0.2 ? 1 : u < 0.86 ? 2 : 3;
      let D;
      if (t === 0) D = 55000 * Math.exp(rng.normal() * 0.45) * (env === 0 && r2rc < 0.02 ? 3.5 : 1);
      else if (t === 1) D = 60000 * Math.exp(rng.normal() * 0.3);
      else if (t === 2) D = 80000 * Math.exp(rng.normal() * 0.35);
      else D = 22000 * Math.exp(rng.normal() * 0.4);
      D = Math.min(400000, Math.max(6000, D));
      const o = n * 4;
      P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = D;
      const v = rng.next();
      let r, g, b;
      if (t === 0) { r = 1.0; g = 0.58 + 0.1 * v; b = 0.34 + 0.08 * v; }
      else if (t === 1) { r = 1.0; g = 0.78 + 0.08 * v; b = 0.58 + 0.08 * v; }
      else if (t === 2) { r = 0.6 + 0.25 * v; g = 0.74 + 0.12 * v; b = 1.0; }
      else { r = 0.5 + 0.1 * v; g = 0.68 + 0.08 * v; b = 1.0; }
      const I = Math.pow(D / 100000, 1.5) * (t === 3 ? 0.7 : 1);
      C[o] = r; C[o + 1] = g; C[o + 2] = b; C[o + 3] = I;
      T[n] = t; ENVI[n] = env;
      n++;
      return true;
    };
    const totalM = nodes.reduce((s, nd) => s + nd.m, 0);
    const nClusterTot = N * 0.32;
    // clusters
    for (const nd of nodes) {
      const k = Math.round(nClusterTot * nd.m / totalM * (nd.real ? 1.6 : 1));
      emit(nd.p[0], nd.p[1], nd.p[2], 0, 0); // central dominant galaxy
      for (let i = 0; i < k; i++) {
        const uu = Math.min(0.985, rng.next());
        const r = nd.rc * Math.sqrt(uu / (1 - uu)) * 0.8;
        const v = rng.unitVector();
        if (!emit(nd.p[0] + v[0] * r, nd.p[1] + v[1] * r, nd.p[2] + v[2] * r, r < nd.rc * 0.8 ? 0 : 1, r / nd.rc)) break;
      }
    }
    // filaments
    const wF = edges.map(e => e.len * Math.sqrt(nodes[e.a].m + nodes[e.b].m));
    const sumF = wF.reduce((a, b) => a + b, 0) || 1, nFil = N * 0.45;
    this.filaments = [];
    edges.forEach((e, ei) => {
      const A = nodes[e.a].p, B = nodes[e.b].p;
      const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
      const off = rng.unitVector(), bend = e.len * (0.1 + 0.25 * rng.next());
      const Cc = [mid[0] + off[0] * bend, mid[1] + off[1] * bend, mid[2] + off[2] * bend];
      const sig = (1.3 + 2.6 * rng.next()) * MLY;
      const wob = rng.unitVector(), wob2 = rng.unitVector(), fw = 1.5 + rng.next() * 2.5, amp = sig * 1.6;
      this.filaments.push({ A, B, C: Cc, sig, len: e.len });
      const k = Math.round(nFil * wF[ei] / sumF);
      for (let i = 0; i < k; i++) {
        const t = rng.next(), s = 1 - t;
        const x = s * s * A[0] + 2 * s * t * Cc[0] + t * t * B[0];
        const y = s * s * A[1] + 2 * s * t * Cc[1] + t * t * B[1];
        const z = s * s * A[2] + 2 * s * t * Cc[2] + t * t * B[2];
        const w = sig * (0.5 + 0.9 * Math.sin(Math.PI * t)) * (0.6 + 0.8 * Math.abs(Math.sin(t * 7.3 + fw)));
        const ww = Math.sin(t * Math.PI * fw) * amp, ww2 = Math.cos(t * Math.PI * fw * 1.7) * amp * 0.6; // organic wobble
        if (!emit(x + wob[0] * ww + wob2[0] * ww2 + rng.normal() * w, y + wob[1] * ww + wob2[1] * ww2 + rng.normal() * w, z + wob[2] * ww + wob2[2] * ww2 + rng.normal() * w, 2, 1)) break;
      }
    });
    // walls
    const nWall = N * 0.17;
    for (let i = 0; i < nWall && tris.length; i++) {
      const tr = tris[Math.floor(rng.next() * tris.length)];
      let a = rng.next(), b = rng.next(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
      const p0 = nodes[tr[0]].p, p1 = nodes[tr[1]].p, p2 = nodes[tr[2]].p;
      const x = p0[0] + a * (p1[0] - p0[0]) + b * (p2[0] - p0[0]);
      const y = p0[1] + a * (p1[1] - p0[1]) + b * (p2[1] - p0[1]);
      const z = p0[2] + a * (p1[2] - p0[2]) + b * (p2[2] - p0[2]);
      emit(x + rng.normal() * 2.5 * MLY, y + rng.normal() * 2.5 * MLY, z + rng.normal() * 2.5 * MLY, 3, 1);
    }
    // field: near nodes only (keeps voids empty), fill the rest
    let guard = 0;
    while (n < N && guard++ < N * 4) {
      const nd = nodes[Math.floor(rng.next() * nodes.length)];
      const v = rng.unitVector(), r = (8 + rng.next() * 30) * MLY;
      emit(nd.p[0] + v[0] * r, nd.p[1] + v[1] * r, nd.p[2] + v[2] * r, 4, 1);
    }
    this.count = n;

    // spatial grid
    const grid = this.grid = new Map(), cs = this.cell;
    for (let i = 0; i < n; i++) {
      const k = this._key(Math.floor(P[i * 4] / cs), Math.floor(P[i * 4 + 1] / cs), Math.floor(P[i * 4 + 2] / cs));
      let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i);
    }
  }
  _key(ix, iy, iz) { return ((ix + 1024) * 2048 + (iy + 1024)) * 2048 + (iz + 1024); }
  _forNear(x, y, z, fn) {
    const cs = this.cell, ix = Math.floor(x / cs), iy = Math.floor(y / cs), iz = Math.floor(z / cs);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const arr = this.grid.get(this._key(ix + a, iy + b, iz + c)); if (!arr) continue;
      for (let k = 0; k < arr.length; k++) fn(arr[k]);
    }
  }

  // ------------------------------------------------------------------ rendering
  _buildGalaxySprites() {
    const n = Math.max(2, this.count);
    const A = instancedBufferAttribute(new THREE.InstancedBufferAttribute(this.P, 4));
    const B = instancedBufferAttribute(new THREE.InstancedBufferAttribute(this.C, 4));
    const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
    m.positionNode = A.xyz.mul(KM_PER_LY);
    const d = max(length(A.xyz.sub(this.uCamLy)), 1);
    const truePx = A.w.div(d.mul(uPixelAngle));
    const px = clamp(truePx, 1.5, 60);
    m.sizeNode = px;
    const f = min(truePx.div(px), 1);
    const ii = int(instanceIndex);
    const hide = select(ii.equal(this.uNear[0].idx), this.uNear[0].fade, float(0)).add(select(ii.equal(this.uNear[1].idx), this.uNear[1].fade, float(0)));
    this.uGain = uniform(2.0);
    const I = B.w.mul(f.pow(0.35)).mul(this.uFade).mul(uGalaxyBright).mul(this.uGain).mul(float(1).sub(hide));
    const vCol = varying(B.xyz.mul(I));
    const q = uv().sub(0.5).mul(2), r2 = dot(q, q);
    m.colorNode = vCol.mul(exp(r2.mul(-5)).mul(clamp(float(1).sub(r2), 0, 1)).add(exp(r2.mul(-60)).mul(0.8)));
    m.opacityNode = float(1);
    const s = new THREE.Sprite(m); s.count = this.count; s.frustumCulled = false; s.renderOrder = -40;
    this.sprites = s;
    this.engine.scene.add(s);
  }

  _buildWebGlow() {
    // large faint sprites tracing clusters & filaments: a soft volumetric cosmic-web haze
    const rng = new RNG(99);
    const items = [];
    for (const nd of this.nodes) items.push([...nd.p, nd.rc * 9, 1.0, 0.72, 0.45, 0.5 * nd.m]);
    for (const f of this.filaments) {
      const k = Math.max(1, Math.round(f.len / (5 * MLY)));
      for (let i = 0; i < k; i++) {
        const t = (i + rng.next()) / k, s = 1 - t;
        const x = s * s * f.A[0] + 2 * s * t * f.C[0] + t * t * f.B[0];
        const y = s * s * f.A[1] + 2 * s * t * f.C[1] + t * t * f.B[1];
        const z = s * s * f.A[2] + 2 * s * t * f.C[2] + t * t * f.B[2];
        items.push([x, y, z, f.sig * 6 + 3 * MLY, 0.55, 0.62, 1.0, 0.35]);
      }
    }
    const n = Math.max(2, items.length), A = new Float32Array(n * 4), B = new Float32Array(n * 4);
    items.forEach((it, i) => { A.set(it.slice(0, 4), i * 4); B.set(it.slice(4, 8), i * 4); });
    const a = instancedBufferAttribute(new THREE.InstancedBufferAttribute(A, 4)), b = instancedBufferAttribute(new THREE.InstancedBufferAttribute(B, 4));
    const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
    m.positionNode = a.xyz.mul(KM_PER_LY);
    const d = max(length(a.xyz.sub(this.uCamLy)), 1);
    const truePx = a.w.div(d.mul(uPixelAngle));
    const px = clamp(truePx, 2, 260);
    m.sizeNode = px;
    const f = min(truePx.div(px), 1).pow(2);
    const near = smoothstep(a.w.mul(1.5), a.w.mul(6), d);
    this.uWebGain = uniform(0.045);
    const vCol = varying(b.xyz.mul(b.w.mul(f).mul(near).mul(this.uFade).mul(uGalaxyBright).mul(this.uWebGain)));
    const q = uv().sub(0.5).mul(2), r2 = dot(q, q);
    m.colorNode = vCol.mul(exp(r2.mul(-3)).mul(clamp(float(1).sub(r2), 0, 1)));
    m.opacityNode = float(1);
    const s = new THREE.Sprite(m); s.count = items.length; s.frustumCulled = false; s.renderOrder = -42;
    this.webGlow = s; this.engine.scene.add(s);
  }

  _buildSuperclusterGlow() {
    const list = this.structureBodies.filter(b => b.kind === 'supercluster' || (b.kind === 'structure' && b.data.radiusLy > 50 * MLY));
    const n = Math.max(2, list.length), A = new Float32Array(n * 4), B = new Float32Array(n * 4);
    list.forEach((b, i) => {
      const c = b.data.center, lan = /laniakea/i.test(b.name);
      A.set([c.x, c.y, c.z, b.data.radiusLy * 2.2], i * 4);
      B.set(lan ? [1.0, 0.72, 0.38, 1.0] : [0.62, 0.55, 1.0, 0.6], i * 4);
    });
    const a = instancedBufferAttribute(new THREE.InstancedBufferAttribute(A, 4)), b = instancedBufferAttribute(new THREE.InstancedBufferAttribute(B, 4));
    const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
    m.positionNode = a.xyz.mul(KM_PER_LY);
    const d = max(length(a.xyz.sub(this.uCamLy)), 1);
    const truePx = a.w.div(d.mul(uPixelAngle));
    m.sizeNode = clamp(truePx, 2, 4000);
    const outside = smoothstep(a.w.mul(0.45), a.w.mul(0.9), d);
    this.uSCGain = uniform(0.05);
    const vCol = varying(b.xyz.mul(b.w.mul(outside).mul(this.uFade).mul(uGalaxyBright).mul(this.uSCGain).mul(min(truePx.div(40), 1))));
    const q = uv().sub(0.5).mul(2), r2 = dot(q, q);
    m.colorNode = vCol.mul(exp(r2.mul(-2.5)).mul(clamp(float(1).sub(r2), 0, 1)));
    m.opacityNode = float(1);
    const s = new THREE.Sprite(m); s.count = list.length; s.frustumCulled = false; s.renderOrder = -44;
    s.visible = list.length > 0;
    this.scGlow = s; this.engine.scene.add(s);
  }

  _buildFlowLines() {
    // Laniakea-style velocity-flow streamlines converging on the Great Attractor region
    const rng = new RNG(4242);
    const nodes = this.nodes, Lc = this.lanCenter, LR = this.lanR;
    const basin = nodes.filter(nd => Math.hypot(nd.p[0] - Lc[0], nd.p[1] - Lc[1], nd.p[2] - Lc[2]) < LR * 1.1);
    // attractor: the Great Attractor / Norma if present, else the basin centre
    const ga = this.structureBodies.find(b => /norma|great attractor/i.test(b.name));
    const A = ga ? [ga.data.center.x, ga.data.center.y, ga.data.center.z] : Lc;
    const pos = [], col = [];
    const field = (p, out) => {
      let vx = 0, vy = 0, vz = 0;
      const soft = (20 * MLY) ** 2;
      for (const nd of basin) {
        const dx = nd.p[0] - p[0], dy = nd.p[1] - p[1], dz = nd.p[2] - p[2], r2 = dx * dx + dy * dy + dz * dz + soft;
        const w = nd.m / (r2 * Math.sqrt(r2)); vx += dx * w; vy += dy * w; vz += dz * w;
      }
      const dx = A[0] - p[0], dy = A[1] - p[1], dz = A[2] - p[2], r2 = dx * dx + dy * dy + dz * dz + soft;
      const w = 6 / (r2 * Math.sqrt(r2)) * 0.6 * basin.length / 10; vx += dx * w; vy += dy * w; vz += dz * w;
      const l = Math.hypot(vx, vy, vz) || 1; out[0] = vx / l; out[1] = vy / l; out[2] = vz / l; return out;
    };
    const v = [0, 0, 0], tmp = [0, 0, 0];
    for (let s = 0; s < 340; s++) {
      supergalacticXYZToWorld(rng.normal() * LR * 0.45, rng.normal() * LR * 0.45, rng.normal() * LR * 0.2, tmp);
      let p = [Lc[0] + tmp[0], Lc[1] + tmp[1], Lc[2] + tmp[2]];
      const steps = 60, h = 4.5 * MLY;
      let prev = p.slice();
      for (let i = 0; i < steps; i++) {
        field(p, v);
        const q = [p[0] + v[0] * h, p[1] + v[1] * h, p[2] + v[2] * h];
        const t = i / steps;
        const aIn = Math.min(1, i / 6) * Math.pow(1 - t, 1.5);
        // tail blue-white -> head warm gold
        const c0 = [0.45 + 0.55 * t, 0.65 + 0.15 * t, 1.0 - 0.55 * t];
        pos.push(prev[0], prev[1], prev[2], q[0], q[1], q[2]);
        col.push(c0[0] * aIn, c0[1] * aIn, c0[2] * aIn, c0[0] * aIn, c0[1] * aIn, c0[2] * aIn);
        prev = q; p = q;
        if (Math.hypot(A[0] - p[0], A[1] - p[1], A[2] - p[2]) < 10 * MLY) break;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
    const m = new THREE.LineBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.uFlow = uniform(0);
    m.colorNode = attribute('color', 'vec3').mul(this.uFlow).mul(uGalaxyBright);
    m.opacityNode = float(1);
    const ls = new THREE.LineSegments(g, m);
    ls.scale.setScalar(KM_PER_LY); ls.frustumCulled = false; ls.renderOrder = -43;
    this.flow = ls; this.engine.scene.add(ls);
  }

  // ------------------------------------------------------------------ per frame
  update(ctx, camLy) {
    const E = this.engine;
    const r = camLy.length();
    this.fade = smoothstepJS(3.5 * MLY, 11 * MLY, r);
    this.uFade.value = this.fade;
    this.uCamLy.value.copy(camLy);
    const vis = this.fade > 0.001;
    E.relKm(this.originUPos, this._v);
    for (const o of [this.sprites, this.webGlow, this.scGlow, this.flow]) { o.visible = vis && o.count !== 0; o.position.copy(this._v); }
    const flow = smoothstepJS(70 * MLY, 220 * MLY, r) * 0.03;
    this.uFlow.value = flow;
    this.flow.visible = vis && flow > 0.001;
  }

  setHide(i, v) {
    let slot = this.uNear.find(s => s.i === i) || this.uNear.find(s => s.i === -1 || s.fade.value <= 0);
    if (!slot) return;
    slot.i = v > 0 ? i : -1; slot.idx.value = v > 0 ? i : -1; slot.fade.value = v;
  }

  // ------------------------------------------------------------------ procedural galaxy entries / bodies
  entry(i) {
    let e = this.entryCache.get(i);
    if (e) return e;
    const P = this.P, o = i * 4, t = this.T[i], D = P[o + 3];
    const rng = new RNG(hashInts(i, 4242));
    let model = TYPES[t];
    if (model === 'spiral' && rng.chance(0.45)) model = 'barred';
    const morph = model === 'elliptical' ? `E${rng.int(0, 6)}` : model === 'lenticular' ? 'S0' : model === 'irregular' ? 'IBm' : (model === 'barred' ? 'SB' : 'SA') + '(s)' + rng.pick(['a', 'ab', 'b', 'bc', 'c', 'cd']);
    const absMag = -20.8 - 5 * Math.log10(D / 100000) + rng.normal() * 0.3;
    const cat = { id: `pgx/${i}`, model, morph, diameterLy: D, absMag, arms: rng.chance(0.7) ? 2 : rng.int(3, 4) };
    const params = this.gm.paramsFor(cat);
    params.seed = hashInts(i, 777);
    const center = new THREE.Vector3(P[o], P[o + 1], P[o + 2]);
    const nrm = rng.unitVector(), maj = rng.unitVector();
    const frame = makeGalaxyFrame([center.x, center.y, center.z], nrm, maj);
    e = { id: cat.id, name: pgxName(center.x, center.y, center.z), cat, params, frame, center, radiusLy: D / 2, type: model, lssIndex: i, env: ENV[this.ENV[i]] };
    this.entryCache.set(i, e);
    return e;
  }

  materialize(i) {
    if (!(i >= 0 && i < this.count)) return null;
    let b = this.bodyCache.get(i);
    if (b) return b;
    const e = this.entry(i), D = e.radiusLy * 2, dist = e.center.length();
    const z = 70 * (dist / 3.2616e6) / 299792.458;
    const tn = { elliptical: 'elliptical galaxy', lenticular: 'lenticular galaxy', spiral: 'spiral galaxy', barred: 'barred spiral galaxy', irregular: 'irregular galaxy' }[e.type];
    b = makeBody({
      id: e.id, name: e.name, kind: 'galaxy', upos: UPos.ly(e.center.x, e.center.y, e.center.z), radiusKm: e.radiusLy * KM_PER_LY,
      real: false, wiki: null,
      description: `A procedurally generated ${tn} in a ${e.env} of the cosmic web, about ${fmtMly(dist)} from Earth. Its position follows the large-scale distribution of matter around the real superclusters nearby.`,
      facts: [['Type', `${e.cat.morph} (${tn})`], ['Distance', fmtMly(dist)], ['Diameter', fmtMly(D)], ['Redshift z', z.toFixed(4)], ['Environment', e.env], ['Absolute magnitude', e.cat.absMag.toFixed(1)]],
      color: e.type === 'elliptical' ? '#ffc890' : '#bcd4ff', labelPriority: 3, showLabel: false, viewDistanceKm: 1.5 * D * KM_PER_LY,
      seed: e.params.seed,
      data: { pickable: false, proximity: false, subtitle: 'Procedural ' + tn, galaxy: e, lssIndex: i, provider: 'galaxies' },
    });
    e.body = b;
    this.bodyCache.set(i, b);
    this.engine.registry.add(b);
    return b;
  }

  resolve(id) { const m = /^pgx\/(\d+)$/.exec(id || ''); return m ? this.materialize(+m[1]) : null; }

  nearCandidates(camLy, out) {
    if (!this.count) return;
    const P = this.P;
    this._forNear(camLy.x, camLy.y, camLy.z, (i) => {
      const o = i * 4, D = P[o + 3];
      const d = Math.hypot(P[o] - camLy.x, P[o + 1] - camLy.y, P[o + 2] - camLy.z);
      if (d < 4 * D) out.push({ e: this.entry(i), s: d / D, d, D });
    });
  }

  galaxyAt(p) {
    if (!this.count) return null;
    let best = null;
    const P = this.P, loc = [0, 0, 0];
    this._forNear(p[0], p[1], p[2], (i) => {
      const o = i * 4, R = P[o + 3] / 2;
      const dx = p[0] - P[o], dy = p[1] - P[o + 1], dz = p[2] - P[o + 2];
      if (dx * dx + dy * dy + dz * dz > R * R * 1.3) return;
      if (best && best.radiusLy < R) return;
      const e = this.entry(i), pr = e.params;
      e.frame.worldToLocal(p, loc);
      let inside;
      if (pr.type === 'elliptical' || pr.type === 'dwarf_sph') inside = Math.hypot(loc[0], loc[1], loc[2] / (1 - (pr.ellipticity || 0))) < R;
      else inside = Math.hypot(loc[0], loc[1]) < R * 1.1 && Math.abs(loc[2]) < (pr.type === 'irregular' ? R * 0.3 : Math.max(pr.scaleHeightLy * 5, R * 0.06));
      if (inside) { if (!e.body) this.materialize(i); best = e; }
    });
    return best;
  }

  nearestLy(camLy) {
    if (!this.count) return Infinity;
    let m = Infinity; const P = this.P;
    this._forNear(camLy.x, camLy.y, camLy.z, (i) => {
      const o = i * 4;
      const d = Math.hypot(P[o] - camLy.x, P[o + 1] - camLy.y, P[o + 2] - camLy.z) - P[o + 3] * 0.5;
      if (d < m) m = d;
    });
    if (m === Infinity) {
      for (const nd of this.nodes) { const d = Math.hypot(nd.p[0] - camLy.x, nd.p[1] - camLy.y, nd.p[2] - camLy.z) - nd.rc * 3; if (d < m) m = d; }
      m = Math.max(m, this.cell);
    }
    return Math.max(m, 300);
  }

  pick(ray, camLy) {
    if (this.fade < 0.05 || !this.count) return null;
    const P = this.P, dx = ray.dir.x, dy = ray.dir.y, dz = ray.dir.z, pa = ray.pixelAngle;
    const cosLim = Math.cos(pa * 14);
    let best = -1, bestPx = 6;
    for (let i = 0; i < this.count; i++) {
      const o = i * 4;
      const rx = P[o] - camLy.x, ry = P[o + 1] - camLy.y, rz = P[o + 2] - camLy.z;
      const d = Math.hypot(rx, ry, rz); if (d < P[o + 3]) continue;
      const c = (rx * dx + ry * dy + rz * dz) / d; if (c < cosLim) continue;
      const ang = Math.acos(Math.min(1, c));
      const angR = Math.max(P[o + 3] * 0.4 / d, 2 * pa);
      const px = Math.max(0, ang - angR) / pa + d * 1e-10; // slight preference for nearer
      if (px < bestPx) { bestPx = px; best = i; }
    }
    return best >= 0 ? { body: this.materialize(best), px: bestPx + 0.5 } : null;
  }

  pickStructure(ray, camLy) {
    let best = null, bestPx = Infinity;
    const v = this._v;
    for (const b of this.structureBodies) {
      if (b.kind === 'void') continue;
      v.subVectors(b.data.center, camLy); const d = v.length(), r = b.data.radiusLy;
      if (d < r * 2) continue;
      const c = v.dot(ray.dir) / d; if (c < 0.9) continue;
      const px = Math.max(0, Math.acos(Math.min(1, c)) / ray.pixelAngle - 8) + 2.5;
      if (px < bestPx) { bestPx = px; best = b; }
    }
    return best ? { body: best, px: bestPx } : null;
  }

  labels(ctx, camLy, fwd, out) {
    const v = this._v, H = ctx.height;
    for (const b of this.structureBodies) {
      v.subVectors(b.data.center, camLy); const d = v.length(), r = b.data.radiusLy;
      if (v.dot(fwd) <= 0) continue;
      const k = b.kind;
      if (k === 'void' ? d < r * 1.05 : d < r * (k === 'supercluster' || k === 'structure' ? 1.4 : 2)) continue;
      const px = r / d / ctx.pixelAngle;
      if (px < (k === 'galaxy_group' ? 6 : 10) || px > H * 1.6) continue;
      if (k !== 'galaxy_group' && this.fade < 0.15) continue;
      out.push({ id: b.id, text: b.name, upos: b.upos, kind: k, priority: b.labelPriority + (k === 'void' ? -2 : 0), color: b.color });
    }
    // materialized procedural galaxies near the camera
    for (const b of this.bodyCache.values()) {
      v.subVectors(b.data.galaxy.center, camLy); const d = v.length();
      if (v.dot(fwd) <= 0 || d < b.data.galaxy.radiusLy * 1.2) continue;
      if (b.data.galaxy.radiusLy / d / ctx.pixelAngle > 3) out.push({ id: b.id, text: b.name, upos: b.upos, kind: 'galaxy', priority: 3, color: b.color });
    }
  }
}
