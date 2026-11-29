// Deep-sky objects: nebulae (emission, planetary, supernova remnant, reflection, dark) and star clusters
// (open, globular), rendered as volumetric clouds of instanced soft sprites + point-sprite stars.
//
// Precision: every object owns its sprites, stored in LIGHT-YEARS relative to the object's centre
// (world-frame axes). Each frame mesh.position = engine.relKm(centre) and the shader multiplies by
// KM_PER_LY, so f32 precision holds even when the camera is inside the object.
// Materials are shared across objects (per-object gains come from object.userData via onObjectUpdate).
import * as THREE from 'three/webgpu';
import {
  attribute, uniform, float, vec2, vec3, vec4, uv, texture, modelViewMatrix, varying,
  length, smoothstep, max, min, sqrt, exp, log2, cos, sin, floor, fract, dot,
} from 'three/tsl';
import { raDecToWorld, KM_PER_LY, teffToRGB } from '../core/frames.js';
import { UPos } from '../core/upos.js';
import { makeBody, normalizeName, score } from '../core/registry.js';
import { RNG, hashString } from '../procedural/rng.js';

// ---------------------------------------------------------------------------------------------
// Seeded 3D gradient noise
// ---------------------------------------------------------------------------------------------
export function makeNoise3(seed) {
  const rng = new RNG(seed);
  const p = new Array(256); for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512); for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (t, a, b) => a + t * (b - a);
  const grad = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : (h === 12 || h === 14 ? x : z); return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); };
  return (x, y, z) => {
    let X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    x -= X; y -= Y; z -= Z; X &= 255; Y &= 255; Z &= 255;
    const u = fade(x), v = fade(y), w = fade(z);
    const A = perm[X] + Y, AA = perm[A] + Z, AB = perm[A + 1] + Z, B = perm[X + 1] + Y, BA = perm[B] + Z, BB = perm[B + 1] + Z;
    return lerp(w,
      lerp(v, lerp(u, grad(perm[AA], x, y, z), grad(perm[BA], x - 1, y, z)), lerp(u, grad(perm[AB], x, y - 1, z), grad(perm[BB], x - 1, y - 1, z))),
      lerp(v, lerp(u, grad(perm[AA + 1], x, y, z - 1), grad(perm[BA + 1], x - 1, y, z - 1)), lerp(u, grad(perm[AB + 1], x, y - 1, z - 1), grad(perm[BB + 1], x - 1, y - 1, z - 1))));
  };
}
export function fbm(n, x, y, z, oct = 4) {
  let s = 0, a = 1, f = 1, t = 0;
  for (let i = 0; i < oct; i++) { s += a * n(x * f, y * f, z * f); t += a; a *= 0.5; f *= 2.03; }
  return s / t * 1.6; // ~[-1, 1]
}
export function ridged(n, x, y, z, oct = 4) {
  let s = 0, a = 1, f = 1, t = 0;
  for (let i = 0; i < oct; i++) { const r = 1 - Math.abs(n(x * f, y * f, z * f)); s += a * r * r; t += a; a *= 0.5; f *= 2.07; }
  return s / t; // [0, 1]
}
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const clamp01 = x => Math.min(1, Math.max(0, x));

// ---------------------------------------------------------------------------------------------
// Puff texture atlas (2x2 cells): 0 soft cloud, 1 lumpy clump, 2 wispy filament, 3 smooth gaussian
// ---------------------------------------------------------------------------------------------
let _atlas = null;
const PUFF_AVG = [0.25, 0.25, 0.25, 0.25];
const GAS_EXPOSURE = 0.16; // calibrated so the brightest lines of sight stay below ACES white
let _atlasData = null;
function atlasData() {
  if (_atlasData) return _atlasData;
  const C = 128, S = C * 2, data = new Uint8Array(S * S * 4);
  const n = makeNoise3(9127);
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * C, oy = Math.floor(v / 2) * C; let sum = 0;
    for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
      const x = (i + 0.5) / C * 2 - 1, y = (j + 0.5) / C * 2 - 1, r = Math.sqrt(x * x + y * y);
      const edge = 1 - sstep(0.7, 0.98, r);
      let val;
      if (v === 0) val = Math.exp(-r * r * 3.2) * (0.62 + 0.38 * fbm(n, x * 2.4, y * 2.4, 0.3, 4));
      else if (v === 1) val = Math.exp(-r * r * 2.6) * clamp01(0.3 + 0.95 * fbm(n, x * 3.3 + 7, y * 3.3, 1.7, 5)) * 1.25;
      else if (v === 2) { const yy = y + 0.25 * x * x; val = Math.exp(-(x * x * 1.6 + yy * yy * 14)) * clamp01(0.55 + 0.6 * fbm(n, x * 3 + 9, yy * 7, 2.2, 4)) * 1.3; }
      else val = Math.exp(-r * r * 4.5);
      val = clamp01(val * edge); sum += val;
      const k = ((oy + j) * S + ox + i) * 4; const b = Math.round(val * 255);
      data[k] = b; data[k + 1] = b; data[k + 2] = b; data[k + 3] = 255;
    }
    PUFF_AVG[v] = sum / (C * C);
  }
  _atlasData = { data, S }; return _atlasData;
}
export function getPuffAtlas() {
  if (_atlas) return _atlas;
  const { data, S } = atlasData();
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
  _atlas = t; return t;
}

// ---------------------------------------------------------------------------------------------
// Colour helpers (linear RGB arrays)
// ---------------------------------------------------------------------------------------------
const _col = new THREE.Color();
function hexLin(hex, fallback) { try { _col.set(hex || fallback); } catch { _col.set(fallback); } return [_col.r, _col.g, _col.b]; }
function normCol(c) { const m = Math.max(c[0], c[1], c[2], 1e-4); return [c[0] / m, c[1] / m, c[2] / m]; }
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
function starColor(teff) { const c = teffToRGB(teff); return normCol([Math.pow(c[0], 2.2), Math.pow(c[1], 2.2), Math.pow(c[2], 2.2)]); }
const WHITE = [1, 1, 1];

/** Assign catalogue colours to physical roles by hue (catalogue order varies between objects). */
const _hsl = {};
export function colorRoles(colors = []) {
  const L = [];
  for (const hex of colors) { try { _col.set(hex); } catch { continue; } _col.getHSL(_hsl, THREE.SRGBColorSpace); L.push({ hex, h: _hsl.h * 360, s: _hsl.s, l: _hsl.l }); }
  const used = new Set();
  const pick = (test) => { const x = L.find(c => !used.has(c.hex) && test(c)); if (x) { used.add(x.hex); return x.hex; } return null; };
  const lit = c => c.l > 0.32;
  const isRed = c => lit(c) && c.s > 0.35 && (c.h >= 320 || c.h < 20);
  const r = {};
  r.dust = pick(c => c.l <= 0.32);
  r.red = pick(c => isRed(c) && c.l < 0.75);
  r.teal = pick(c => lit(c) && c.s > 0.3 && c.h >= 140 && c.h < 200);
  r.blue = pick(c => lit(c) && c.s > 0.3 && c.h >= 200 && c.h < 265);
  r.warm = pick(c => lit(c) && c.s > 0.35 && c.h >= 20 && c.h < 70);
  r.violet = pick(c => lit(c) && c.s > 0.3 && c.h >= 265 && c.h < 320);
  r.pink = pick(c => isRed(c));
  r.white = pick(c => c.s <= 0.35 && c.l > 0.6);
  r.first = colors[0] || null;
  return r;
}

// ---------------------------------------------------------------------------------------------
// Sprite buffers
// ---------------------------------------------------------------------------------------------
class Buf {
  constructor() { this.p = []; this.c = []; this.m = []; }
  get n() { return this.m.length; }
  add(pos, s, col, k, a, misc) { this.p.push(pos[0], pos[1], pos[2], s); this.c.push(col[0] * k, col[1] * k, col[2] * k, a); this.m.push(misc); }
  /** Shuffle (so any prefix is a fair LOD subset) and pack into Float32Arrays. */
  pack(rng) {
    const n = this.n, idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i;
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); const t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
    const P = new Float32Array(n * 4), Cc = new Float32Array(n * 4), M = new Float32Array(n);
    for (let i = 0; i < n; i++) { const s = idx[i]; for (let k = 0; k < 4; k++) { P[i * 4 + k] = this.p[s * 4 + k]; Cc[i * 4 + k] = this.c[s * 4 + k]; } M[i] = this.m[s]; }
    return { P, C: Cc, M, n };
  }
}

/** Generation context for one object: local frame (unit = object radius) -> world-axis ly offsets. */
class Gen {
  constructor(def, centerWorld) {
    this.def = def;
    this.seed = hashString(def.id || def.name);
    this.rng = new RNG(this.seed);
    this.n1 = makeNoise3(this.seed ^ 0x1234); this.n2 = makeNoise3(this.seed ^ 0x9e37); this.n3 = makeNoise3(this.seed ^ 0x51ab);
    this.R = Math.max(1e-3, (def.sizeLy || 1) / 2);
    this.gas = new Buf(); this.dust = new Buf(); this.stars = new Buf();
    this.sunDir = new THREE.Vector3(-centerWorld[0], -centerWorld[1], -centerWorld[2]).normalize();
    this.setAxis(this.rng.unitVector(), this.rng.range(0, Math.PI * 2));
    this.scale = [1, 1, 1];
    this._o = [0, 0, 0];
  }
  /** Local +z axis = w (world unit vector); u,v perpendicular rotated by angle. */
  setAxis(w, ang) {
    const W = new THREE.Vector3(w[0] ?? w.x, w[1] ?? w.y, w[2] ?? w.z).normalize();
    const tmp = Math.abs(W.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const U = new THREE.Vector3().crossVectors(tmp, W).normalize(), V = new THREE.Vector3().crossVectors(W, U);
    const c = Math.cos(ang), s = Math.sin(ang);
    const U2 = U.clone().multiplyScalar(c).addScaledVector(V, s), V2 = V.clone().multiplyScalar(c).addScaledVector(U, -s);
    this.U = U2; this.V = V2; this.W = W;
  }
  /** local (units of R, before this.scale) -> world ly offset */
  P(x, y, z) {
    const R = this.R, sx = x * this.scale[0] * R, sy = y * this.scale[1] * R, sz = z * this.scale[2] * R, o = this._o;
    o[0] = this.U.x * sx + this.V.x * sy + this.W.x * sz;
    o[1] = this.U.y * sx + this.V.y * sy + this.W.y * sz;
    o[2] = this.U.z * sx + this.V.z * sy + this.W.z * sz;
    return o;
  }
  gasAdd(x, y, z, sizeR, col, k, variant) { this.gas.add(this.P(x, y, z), sizeR * this.R, col, k, 1, variant + this.rng.next() * 0.999); }
  dustAdd(x, y, z, sizeR, col, alpha, variant = 1) { this.dust.add(this.P(x, y, z), sizeR * this.R, col, 1, alpha, variant + this.rng.next() * 0.999); }
  starAdd(x, y, z, L, teff) { this.stars.add(this.P(x, y, z), L, starColor(teff), 1, 1, 0); }
  /** random point in unit ball */
  ball(out) { let x, y, z; do { x = this.rng.range(-1, 1); y = this.rng.range(-1, 1); z = this.rng.range(-1, 1); } while (x * x + y * y + z * z > 1); out[0] = x; out[1] = y; out[2] = z; return out; }
  gauss(s, out) { out[0] = this.rng.normal() * s; out[1] = this.rng.normal() * s; out[2] = this.rng.normal() * s; return out; }
  /** Normalise gas so its mean surface brightness over the object's disc = target. */
  normalizeGas(target, radiusR = 1) {
    const g = this.gas; let sb = 0;
    for (let i = 0; i < g.n; i++) {
      const s = g.p[i * 4 + 3], v = Math.floor(g.m[i]);
      sb += s * s * 0.785 * PUFF_AVG[v] * 1.27 * lum([g.c[i * 4], g.c[i * 4 + 1], g.c[i * 4 + 2]]);
    }
    const disc = Math.PI * (this.R * radiusR) ** 2;
    const k = sb > 0 ? GAS_EXPOSURE * target / (sb / disc) : 1;
    for (let i = 0; i < g.n; i++) { g.c[i * 4] *= k; g.c[i * 4 + 1] *= k; g.c[i * 4 + 2] *= k; }
  }
}
const _v = [0, 0, 0], _w = [0, 0, 0];

// --------------------------------- emission (H II regions) -----------------------------------
function* genEmission(g) {
  const { rng, n1, n2, n3, def } = g;
  const R = colorRoles(def.colors);
  const ha = normCol(hexLin(R.red || R.pink, '#ff4a6e')), o3 = normCol(hexLin(R.teal || '#46d6c8', '#46d6c8')), acc = normCol(hexLin(R.pink || R.warm || R.violet || R.blue, '#ff8ad0'));
  const pillarHeavy = /pillar|trunk|cone|horn/i.test(def.name);
  const big = def.sizeLy > 60;
  g.scale = [1, rng.range(0.7, 0.9), rng.range(0.6, 0.85)];
  const cx = rng.normal() * 0.08, cy = rng.normal() * 0.08, cz = rng.normal() * 0.08; // ionising cluster / cavity centre
  const bl = rng.unitVector([0, 0, 0]); // blister asymmetry: gas piles up on one side of the cavity
  const DUST = [0.025, 0.014, 0.009];
  const q = [0, 0, 0];
  // domain-warped density: irregular outline, cavity around the stars, clumpy detail
  const field = (x, y, z) => {
    q[0] = x + 0.4 * fbm(n1, x * 1.1, y * 1.1, z * 1.1, 3);
    q[1] = y + 0.4 * fbm(n1, x * 1.1 + 17, y * 1.1, z * 1.1, 3);
    q[2] = z + 0.4 * fbm(n1, x * 1.1, y * 1.1 + 31, z * 1.1, 3);
    const r = Math.hypot(q[0] - cx, q[1] - cy, q[2] - cz);
    const env = sstep(1.0, 0.5, r + 0.3 * fbm(n2, x * 0.9 + 5, y * 0.9, z * 0.9, 3));
    const side = 0.55 + 0.45 * ((q[0] * bl[0] + q[1] * bl[1] + q[2] * bl[2]) / Math.max(r, 1e-3));
    const shell = 0.12 + Math.exp(-(((r - 0.42) / 0.2) ** 2)) * side;
    const det = clamp01(0.45 + 0.9 * fbm(n1, q[0] * 2.6 + 3, q[1] * 2.6, q[2] * 2.6, 4));
    return { d: env * shell * det * det, r };
  };
  // 1) faint large-scale glow
  for (let c = 0, t = 0; c < 110 && t < 8000; t++) {
    if ((t & 255) === 255) yield;
    g.gauss(0.45, _v); const f = field(..._v); if (rng.next() > f.d * 2 + 0.15) continue; c++;
    g.gasAdd(_v[0], _v[1], _v[2], rng.range(0.25, 0.6), mix3(o3, ha, sstep(0.05, 0.45, f.r)), 0.3, rng.chance(0.5) ? 3 : 0);
  }
  // 2) clumpy body
  const NC = big ? 2000 : 1600;
  for (let c = 0, t = 0; c < NC && t < 100000; t++) {
    if ((t & 255) === 255) yield;
    g.ball(_v); const [x, y, z] = _v; const f = field(x, y, z);
    if (rng.next() > f.d * 1.6) continue;
    c++;
    const tt = clamp01((f.r - 0.05 + 0.25 * fbm(n2, x * 1.8, y * 1.8, z * 1.8, 3)) / 0.5);
    let col = mix3(o3, ha, sstep(0.2, 0.75, tt));
    const am = Math.max(0, fbm(n3, x * 1.4 + 3, y * 1.4, z * 1.4, 3)); col = mix3(col, acc, Math.min(0.6, am * 0.8));
    g.gasAdd(x, y, z, rng.logRange(0.035, 0.11), col, 0.3 + f.d, rng.chance(0.6) ? 1 : 0);
  }
  // 3) fine filaments / ionisation fronts (ridged noise sheets)
  const NF = big ? 2400 : 1900;
  for (let c = 0, t = 0; c < NF && t < 150000; t++) {
    if ((t & 255) === 255) yield;
    g.ball(_v); const [x, y, z] = _v; const f = field(x, y, z);
    const dens = Math.pow(ridged(n2, q[0] * 2.4 + 5, q[1] * 2.4, q[2] * 2.4, 4), 5) * Math.sqrt(f.d) * sstep(0.12, 0.3, f.r);
    if (rng.next() > dens * 2.2) continue;
    c++;
    const col = mix3(mix3(o3, ha, sstep(0.15, 0.5, f.r)), [1, 0.85, 0.75], rng.chance(0.12) ? 0.3 : 0.0);
    if (rng.chance(0.25)) { // filament chain along the ionisation-front sheet
      const nn = rng.int(5, 8); c += nn - 1;
      addChain(g, x, y, z, ridgeDir(n2, 2.4, q[0] + 5 / 2.4, q[1], q[2], rng, false, _t3), nn, rng.logRange(0.018, 0.045), col, 0.6 + 0.4 * rng.next());
    } else g.gasAdd(x, y, z, rng.logRange(0.025, 0.07), col, 0.45 + 0.5 * rng.next(), rng.chance(0.4) ? 2 : 1);
  }
  // 4) dark dust lanes (coherent large-scale sheets)
  for (let c = 0, t = 0; c < 900 && t < 80000; t++) {
    if ((t & 255) === 255) yield;
    g.ball(_v); const [x, y, z] = _v; const r = Math.hypot(x, y, z);
    const dn = fbm(n3, x * 1.3 + 5, y * 1.3 + 2, z * 1.3, 4);
    const dens = sstep(0.12, 0.4, dn) * sstep(1.1, 0.5, r) * sstep(0.15, 0.4, r);
    if (rng.next() > dens) continue;
    c++;
    g.dustAdd(x, y, z, rng.logRange(0.05, 0.14), mix3(DUST, ha, 0.03), rng.range(0.55, 0.95), rng.chance(0.5) ? 1 : 0);
  }
  // 5) dust pillars pointing at the ionising stars, with bright photo-evaporating rims
  const nP = pillarHeavy ? 3 : rng.int(2, 4);
  for (let k = 0; k < nP; k++) {
    rng.unitVector(_w); const bd = rng.range(0.6, 0.8);
    const bx = cx + _w[0] * bd, by = cy + _w[1] * bd, bz = cz + _w[2] * bd;
    const L = pillarHeavy ? rng.range(0.5, 0.75) : rng.range(0.22, 0.36), w0 = pillarHeavy ? rng.range(0.09, 0.14) : rng.range(0.04, 0.065);
    const dx = -_w[0] * L, dy = -_w[1] * L, dz = -_w[2] * L;
    const ix = -_w[0], iy = -_w[1], iz = -_w[2]; // towards stars
    for (let i = 0, ni = pillarHeavy ? 500 : 130; i < ni; i++) {
      const t = Math.pow(rng.next(), 0.8), w = w0 * (1 - 0.6 * t) * (0.8 + 0.3 * rng.next());
      g.gauss(w * 0.4, _v);
      g.dustAdd(bx + dx * t + _v[0], by + dy * t + _v[1], bz + dz * t + _v[2], w * rng.range(0.9, 1.6), DUST, 0.95, 1);
    }
    for (let i = 0, ni = pillarHeavy ? 350 : 70; i < ni; i++) {
      const t = rng.range(0.4, 1.03), w = w0 * (1 - 0.6 * t);
      g.gauss(w * 0.35, _v);
      const off = w * 0.5;
      g.gasAdd(bx + dx * t + ix * off + _v[0], by + dy * t + iy * off + _v[1], bz + dz * t + iz * off + _v[2], w * rng.range(0.35, 0.8),
        mix3(ha, [1, 0.8, 0.6], 0.3), 1.8, 2);
    }
  }
  // 6) embedded young stars: massive ionising core (Trapezium-like) + young cluster + scattered
  const nO = rng.int(4, 8);
  for (let i = 0; i < nO; i++) { g.gauss(0.02, _v); g.starAdd(cx + _v[0], cy + _v[1], cz + _v[2], rng.logRange(3e3, 2e5), rng.range(28000, 40000)); }
  for (let i = 0; i < 220; i++) {
    plummer(g.rng, 0.14, 1.0, _v);
    const L = rng.logRange(0.2, 400) * (rng.chance(0.85) ? 0.2 : 1);
    g.starAdd(cx + _v[0], cy + _v[1], cz + _v[2], L, Math.min(32000, 5200 * Math.pow(L, 0.16)));
  }
  for (let i = 0; i < 60; i++) { g.ball(_v); g.starAdd(_v[0], _v[1], _v[2], rng.logRange(1, 300), rng.range(9000, 26000)); }
  g.normalizeGas(def.sizeLy > 200 ? 0.3 : 0.38, 0.8);
}


/** Direction along a ridged-noise ridge at p (local units): cross(gradient, ref), projected to the sphere tangent if onSphere. */
function ridgeDir(n, freq, x, y, z, rng, onSphere, out) {
  const e = 0.01;
  const gx = ridged(n, (x + e) * freq, y * freq, z * freq, 3) - ridged(n, (x - e) * freq, y * freq, z * freq, 3);
  const gy = ridged(n, x * freq, (y + e) * freq, z * freq, 3) - ridged(n, x * freq, (y - e) * freq, z * freq, 3);
  const gz = ridged(n, x * freq, y * freq, (z + e) * freq, 3) - ridged(n, x * freq, y * freq, (z - e) * freq, 3);
  let rx, ry, rz;
  if (onSphere) { const l = Math.hypot(x, y, z) || 1; rx = x / l; ry = y / l; rz = z / l; } else { const v = rng.unitVector([0, 0, 0]); rx = v[0]; ry = v[1]; rz = v[2]; }
  let tx = gy * rz - gz * ry, ty = gz * rx - gx * rz, tz = gx * ry - gy * rx;
  let l = Math.hypot(tx, ty, tz);
  if (l < 1e-9) { const v = rng.unitVector([0, 0, 0]); tx = v[1] * rz - v[2] * ry; ty = v[2] * rx - v[0] * rz; tz = v[0] * ry - v[1] * rx; l = Math.hypot(tx, ty, tz) || 1; }
  out[0] = tx / l; out[1] = ty / l; out[2] = tz / l; return out;
}
/** Lay a gently curving chain of overlapping soft sprites (a filament) starting at p along t. */
function addChain(g, x, y, z, t, n, size, col, k, sphereR = 0, steer = null) {
  const rng = g.rng; let tx = t[0], ty = t[1], tz = t[2]; const sd = [0, 0, 0];
  const step = size * 0.45;
  for (let i = 0; i < n; i++) {
    const f = 1 - 0.55 * Math.abs((i / Math.max(1, n - 1)) * 2 - 1);
    g.gasAdd(x, y, z, size * (0.7 + 0.3 * f), col, k * f, rng.chance(0.7) ? 0 : 3);
    if (i % 3 === 1) g.gasAdd(x, y, z, size * 3.5, col, k * f * 0.07, 3); // soft glow around the thread
    if (steer && i % 3 === 2) { // follow the ridge
      steer(x, y, z, sd); const sg = sd[0] * tx + sd[1] * ty + sd[2] * tz < 0 ? -1 : 1;
      tx = tx * 0.4 + sd[0] * sg * 0.6; ty = ty * 0.4 + sd[1] * sg * 0.6; tz = tz * 0.4 + sd[2] * sg * 0.6;
    }
    tx += rng.normal() * 0.12; ty += rng.normal() * 0.12; tz += rng.normal() * 0.12;
    x += tx * step; y += ty * step; z += tz * step;
    if (sphereR) {
      const l = Math.hypot(x, y, z) || 1; x *= sphereR / l; y *= sphereR / l; z *= sphereR / l;
      const d = (tx * x + ty * y + tz * z) / (sphereR * sphereR); tx -= d * x; ty -= d * y; tz -= d * z;
    }
    const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
  }
}
const _t3 = [0, 0, 0];

function plummer(rng, a, rmax, out) {
  let r; do { const u = Math.max(1e-6, rng.next()); r = a / Math.sqrt(Math.pow(u, -2 / 3) - 1); } while (r > rmax);
  rng.unitVector(out); out[0] *= r; out[1] *= r; out[2] *= r; return out;
}

// ----------------------------------- planetary nebulae ---------------------------------------
function pnShape(def) {
  const s = `${def.name} ${(def.altNames || []).join(' ')} ${def.description || ''}`.toLowerCase();
  if (/dumbbell|butterfly|hourglass|bug nebula|\bant\b|minkowski|spider|twin jet|bipolar|boomerang|red rectangle|homunculus/.test(s)) return 'bipolar';
  if (/\bring\b|helix|pole-on|eskimo|owl/.test(s)) return 'ring';
  return 'shell';
}
function* genPlanetary(g, forceShape) {
  const { rng, n1, n2, def } = g;
  const R = colorRoles(def.colors);
  const outer = normCol(hexLin(R.red || R.pink || R.warm, '#ff4a4a')), inner = normCol(hexLin(R.teal || R.blue, '#3fe0d0')), mid = normCol(hexLin(R.warm || R.pink || '#d8ff8a', '#d8ff8a'));
  const shape = forceShape || pnShape(def);
  // orient relative to the line of sight from the Sun so the famous view is what you see from Earth
  const tilt = shape === 'ring' ? rng.range(0.1, 0.3) : shape === 'bipolar' ? rng.range(1.25, 1.5) : rng.range(0.4, 0.9);
  const los = g.sunDir, side = new THREE.Vector3().crossVectors(los, Math.abs(los.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
  const axis = los.clone().applyAxisAngle(side, tilt).applyAxisAngle(los, rng.range(0, 6.283));
  g.setAxis(axis, rng.range(0, 6.283));
  const DUST = [0.03, 0.018, 0.012];
  const colAt = (f) => f < 0.5 ? mix3(inner, mid, f * 2) : mix3(mid, outer, (f - 0.5) * 2); // f: 0 inner .. 1 outer rim
  if (shape === 'bipolar') {
    // two lobes + bright pinched waist
    for (let c = 0, t = 0; c < 3200 && t < 100000; t++) {
    if ((t & 255) === 255) yield;
      rng.unitVector(_v); const s = rng.chance(0.5) ? 1 : -1;
      const th = rng.range(0.82, 1.0);
      let x = _v[0] * 0.36 * th, y = _v[1] * 0.36 * th, z = s * (0.5 + _v[2] * 0.48 * th);
      const waist = Math.abs(z) < 0.12 ? 0.35 : 1;
      const nn = fbm(n1, x * 4, y * 4, z * 4, 3);
      if (rng.next() > waist * clamp01(0.55 + nn)) continue;
      c++;
      const f = clamp01(Math.abs(z) * 0.9 + (th - 0.8) * 1.5);
      g.gasAdd(x, y, z, rng.logRange(0.03, 0.09), colAt(f), 0.8 + 0.6 * f, rng.chance(0.5) ? 1 : 0);
    }
    for (let i = 0; i < 500; i++) { // inner fill
      g.ball(_v); g.gasAdd(_v[0] * 0.3, _v[1] * 0.3, _v[2] * 0.8, rng.range(0.12, 0.3), inner, 0.35, 3);
    }
    for (let i = 0; i < 400; i++) { // waist torus
      const a = rng.range(0, 6.283), rr = rng.range(0.12, 0.2);
      g.gasAdd(Math.cos(a) * rr, Math.sin(a) * rr, rng.normal() * 0.03, rng.logRange(0.02, 0.05), mix3(mid, outer, 0.6), 1.6, 1);
      if (i % 2) g.dustAdd(Math.cos(a) * rr * 0.9, Math.sin(a) * rr * 0.9, rng.normal() * 0.02, rng.range(0.03, 0.06), DUST, 0.5);
    }
  } else {
    const ring = shape === 'ring';
    const rs = ring ? 0.6 : 0.55, elong = ring ? 1.35 : rng.range(1.1, 1.4);
    for (let c = 0, t = 0; c < 3600 && t < 140000; t++) {
    if ((t & 255) === 255) yield;
      rng.unitVector(_v); const [ux, uy, uz] = _v;
      const eq = ring ? Math.exp(-(uz * uz) / 0.12) : 0.55 + 0.45 * Math.exp(-(uz * uz) / 0.25);
      const nn = fbm(n1, ux * 3.5, uy * 3.5, uz * 3.5, 4);
      const dens = eq * clamp01(0.5 + 0.9 * nn);
      if (rng.next() > dens) continue;
      c++;
      const th = rng.next(); // 0 inner edge .. 1 outer rim
      const rr = rs * (0.78 + 0.32 * th) * (1 + 0.08 * nn);
      const x = ux * rr, y = uy * rr, z = uz * rr * elong;
      g.gasAdd(x, y, z, rng.logRange(0.025, 0.08), colAt(sstep(0.0, 1.0, th * 0.85 + 0.15 * nn + 0.1)), 0.7 + 0.8 * th, rng.chance(0.55) ? 1 : 0);
    }
    for (let i = 0; i < 700; i++) { // ionised interior glow (teal / blue)
      g.ball(_v); const k = ring ? 0.85 : 1;
      g.gasAdd(_v[0] * rs * 0.8, _v[1] * rs * 0.8, _v[2] * rs * 0.8 * elong * k, rng.range(0.1, 0.22), mix3(inner, [0.5, 0.7, 1], 0.25), ring ? 0.16 : 0.3, 3);
    }
    for (let c = 0, t = 0; c < 700 && t < 60000; t++) {
    if ((t & 255) === 255) yield; // faint outer halo with loops
      rng.unitVector(_v); const r = rng.range(0.78, 1.0);
      if (rng.next() > Math.pow(ridged(n2, _v[0] * 2.5, _v[1] * 2.5, _v[2] * 2.5, 3), 3) * 1.5) continue;
      c++;
      g.gasAdd(_v[0] * r, _v[1] * r, _v[2] * r * 0.92, rng.logRange(0.03, 0.09), outer, 0.35, 2);
    }
    for (let i = 0; i < 220; i++) { // cometary knots on the inner rim
      rng.unitVector(_v); const r = rs * rng.range(0.75, 0.9);
      if (ring && Math.abs(_v[2]) > 0.5) continue;
      g.dustAdd(_v[0] * r, _v[1] * r, _v[2] * r * elong, rng.range(0.012, 0.03), DUST, 0.55, 3);
      g.gasAdd(_v[0] * r * 1.03, _v[1] * r * 1.03, _v[2] * r * elong * 1.03, rng.range(0.008, 0.016), mix3(outer, WHITE, 0.4), 3, 3);
    }
    if (!ring) for (const s of [1, -1]) for (let i = 0; i < 30; i++) { // ansae (FLIERs)
      g.gauss(0.03, _v); g.gasAdd(_v[0], _v[1], s * rs * elong * 1.15 + _v[2], rng.range(0.02, 0.05), mix3(outer, mid, 0.3), 2.2, 1);
    }
  }
  g.starAdd(0, 0, 0, rng.logRange(200, 3000), 60000); // hot central white dwarf
  g.normalizeGas(1.3, shape === 'bipolar' ? 0.75 : 0.65);
}

// ------------------------------------ supernova remnants -------------------------------------
function* genSNR(g) {
  const { rng, n1, n2, n3, def } = g;
  const s = `${def.name} ${(def.altNames || []).join(' ')} ${def.description || ''}`.toLowerCase();
  const crab = /crab|\bm1\b|pulsar wind|plerion/.test(s);
  if (crab) {
    const R = colorRoles(def.colors);
    const fil = normCol(hexLin(R.red || R.pink, '#ff6a3a')), syn = normCol(hexLin(R.blue || R.violet || R.teal, '#7fa8ff')), yel = normCol(hexLin(R.warm, '#ffc860'));
    g.scale = [1, 0.72, 0.68];
    for (let i = 0; i < 450; i++) { // synchrotron glow
      g.gauss(0.28, _v); if (Math.hypot(..._v) > 0.85) continue; g.gasAdd(_v[0], _v[1], _v[2], rng.range(0.15, 0.35), mix3(syn, WHITE, 0.15), 0.1, rng.chance(0.5) ? 3 : 0);
    }
    for (let i = 0; i < 160; i++) { g.gauss(0.12, _v); g.gasAdd(_v[0], _v[1], _v[2], rng.range(0.06, 0.14), mix3(syn, WHITE, 0.4), 0.22, 3); }
    for (let c = 0, t = 0; c < 3200 && t < 160000; t++) {
    if ((t & 255) === 255) yield; // filament cage
      g.ball(_v); const [x, y, z] = _v; const r = Math.hypot(x, y, z);
      if (r < 0.55) continue;
      const dens = Math.pow(ridged(n1, x * 3.0, y * 3.0, z * 3.0, 4), 4) * sstep(1.0, 0.85, r);
      if (rng.next() > dens * 1.6) continue;
      c++;
      const col = mix3(fil, yel, clamp01(0.5 + fbm(n2, x * 2, y * 2, z * 2, 2)));
      if (rng.chance(0.3)) { const nn = rng.int(5, 8); c += nn - 1; addChain(g, x, y, z, ridgeDir(n1, 3.0, x, y, z, rng, false, _t3), nn, rng.logRange(0.02, 0.045), col, 0.9 + 0.5 * rng.next()); }
      else g.gasAdd(x, y, z, rng.logRange(0.025, 0.06), col, 0.8 + 0.6 * rng.next(), rng.chance(0.5) ? 2 : 1);
    }
    for (let i = 0; i < 200; i++) { g.ball(_v); if (Math.hypot(..._v) < 0.6) continue; g.dustAdd(_v[0], _v[1], _v[2], rng.range(0.02, 0.05), [0.05, 0.025, 0.015], 0.35); }
    g.starAdd(0, 0, 0, 5e4, 30000); // pulsar (bright point in the synchrotron core)
    g.normalizeGas(0.5, 0.8);
    return;
  }
  // shell-type remnant (Veil, Cas A, ...)
  const R = colorRoles(def.colors);
  const ha = normCol(hexLin(R.red || R.pink || R.warm, '#ff4a62')), o3 = normCol(hexLin(R.teal || R.blue || R.violet || R.warm, '#3fd8e8'));
  yield* genShell(g, { ha, o3, o3frac: 0.5, partial: 0.25, sb: 0.55 });
}

/** Filamentary spherical shell (SNR shells, wind-blown bubbles, superbubble loops). */
function* genShell(g, { ha, o3, o3frac = 0.5, partial = 0.25, sb = 0.55, count = 4200, star = null, arc = false }) {
  const { rng, n1, n2, n3 } = g;
  let A = null;
  if (arc) { // arc axis perpendicular to our line of sight, so from Earth it reads as a loop
    const Aw = new THREE.Vector3(...rng.unitVector([0, 0, 0])).cross(g.sunDir).normalize();
    A = [Aw.dot(g.U), Aw.dot(g.V), Aw.dot(g.W)];
  }
  g.scale = [1, rng.range(0.85, 1), rng.range(0.8, 1)];
  const mlo = -partial, mhi = 0.5 - partial; // partial > 0.25 hides more of the shell
  for (let c = 0, t = 0; c < count && t < 220000; t++) {
    if ((t & 255) === 255) yield;
    rng.unitVector(_v); const [ux, uy, uz] = _v;
    let mask = partial > 0 ? sstep(mlo, mhi, fbm(n3, ux * 1.3 + 2, uy * 1.3, uz * 1.3, 3)) : 1;
    if (A) mask *= sstep(0.05, 0.6, ux * A[0] + uy * A[1] + uz * A[2]);
    const dens = Math.pow(ridged(n1, ux * 2.6, uy * 2.6, uz * 2.6, 4), 6) * mask;
    if (rng.next() > dens * 2.2) continue;
    c++;
    const r = rng.range(0.86, 1.0) * (1 + 0.05 * fbm(n2, ux * 5, uy * 5, uz * 5, 2));
    const t2 = sstep(-0.2, 0.2, fbm(n2, ux * 1.6 + 9, uy * 1.6, uz * 1.6, 3) + (0.5 - o3frac));
    const nn = rng.int(14, 26); c += nn - 1;
    addChain(g, ux * r, uy * r, uz * r, ridgeDir(n1, 2.6, ux, uy, uz, rng, true, _t3), nn, rng.logRange(0.012, 0.028), mix3(o3, ha, t2), 1.3, r,
      (x, y, z, o) => ridgeDir(n1, 2.6, x, y, z, rng, true, o));
  }
  for (let i = 0; i < 160; i++) { g.ball(_v); g.gasAdd(_v[0] * 0.85, _v[1] * 0.85, _v[2] * 0.85, rng.range(0.3, 0.55), mix3(o3, ha, 0.6), 0.012, 3); }
  if (star) g.starAdd(0, 0, 0, star[0], star[1]);
  g.normalizeGas(sb, 1.0);
}

// ---------------------------------------- reflection -----------------------------------------
function* genReflection(g, opts = {}) {
  const { rng, n1, n2, def } = g;
  const R = colorRoles(def.colors);
  const blue = normCol(hexLin(opts.color || R.blue || R.violet || R.first, '#6f9bff'));
  const pale = mix3(blue, WHITE, 0.45);
  const centres = opts.centres || [];
  if (!centres.length) {
    const ns = rng.int(1, 4);
    for (let i = 0; i < ns; i++) { g.gauss(0.18, _v); centres.push([..._v]); g.starAdd(_v[0], _v[1], _v[2], rng.logRange(300, 5000), rng.range(11000, 22000)); }
  }
  const count = opts.count || 1600;
  const streak = [rng.range(0.4, 1.0), rng.range(1.8, 3.2), rng.range(1.2, 2.0)];
  for (let c = 0, t = 0; c < count && t < 80000; t++) {
    if ((t & 255) === 255) yield;
    const cc = centres[rng.int(0, centres.length - 1)];
    g.gauss(opts.spread || 0.4, _v); const x = cc[0] + _v[0], y = cc[1] + _v[1], z = cc[2] + _v[2];
    if (Math.hypot(x, y, z) > 1.1) continue;
    const nn = fbm(n1, x * 1.9 * streak[0], y * 1.9 * streak[1], z * 1.9 * streak[2], 5);
    const dens = clamp01(0.35 + nn);
    if (rng.next() > dens * dens) continue;
    c++;
    const d = Math.hypot(_v[0], _v[1], _v[2]);
    const k = 0.5 + 0.5 / (1 + (d / 0.2) ** 2);
    g.gasAdd(x, y, z, rng.logRange(opts.minS || 0.05, opts.maxS || 0.2), mix3(blue, pale, clamp01(0.35 - d * 1.2)), k, rng.chance(0.5) ? 2 : 0);
  }
  if (!opts.noDust) for (let c = 0, t = 0; c < 280 && t < 20000; t++) {
    if ((t & 255) === 255) yield;
    g.ball(_v); const dn = fbm(n2, _v[0] * 1.6, _v[1] * 1.6, _v[2] * 1.6, 3);
    if (rng.next() > sstep(0.1, 0.4, dn)) continue;
    c++; g.dustAdd(_v[0], _v[1], _v[2], rng.logRange(0.06, 0.16), [0.035, 0.025, 0.02], rng.range(0.2, 0.45));
  }
  g.normalizeGas(opts.sb || 0.13, opts.discR || 0.9);
}

// ------------------------------------------- dark ---------------------------------------------
function* genDark(g) {
  const { rng, n1, n2, def } = g;
  const R = colorRoles(def.colors);
  const dcol = hexLin(R.dust, '#2a1810').map(v => Math.min(v, 0.05));
  g.scale = [1, rng.range(0.45, 0.7), rng.range(0.35, 0.6)];
  for (let c = 0, t = 0; c < 1700 && t < 90000; t++) {
    if ((t & 255) === 255) yield;
    g.ball(_v); const [x, y, z] = _v; const r = Math.hypot(x, y, z);
    const dn = fbm(n1, x * 2.0, y * 2.0, z * 2.0, 5);
    const dens = sstep(-0.15, 0.35, dn) * sstep(1.0, 0.45, r);
    if (rng.next() > dens) continue;
    c++; g.dustAdd(x, y, z, rng.logRange(0.05, 0.18), dcol, rng.range(0.35, 0.75), rng.chance(0.5) ? 1 : 0);
  }
  // bright background emission (e.g. IC 434 behind the Horsehead) when the catalogue gives a glowing colour
  const glowHex = R.red || R.pink;
  if (glowHex) {
    const glow = normCol(hexLin(glowHex, '#ff4a5a'));
    const back = g.sunDir.clone().negate(); // away from the Sun
    const scale = g.scale; g.scale = [1, 1, 1];
    const pU = g.U.clone(), pV = g.V.clone(), pW = g.W.clone();
    g.setAxis(back, rng.range(0, 6.283));
    for (let c = 0, t = 0; c < 1500 && t < 60000; t++) {
    if ((t & 255) === 255) yield;
      const x = rng.range(-1.6, 1.6), y = rng.range(-1.6, 1.6), z = 0.7 + rng.normal() * 0.15;
      const front = sstep(-0.3, 0.3, y + 0.25 * fbm(n2, x * 2, y * 2, 0, 3)); // ionisation front edge
      const dens = front * clamp01(0.4 + fbm(n2, x * 2.5 + 4, y * 2.5, z, 4)) * sstep(1.7, 1.0, Math.hypot(x, y));
      if (rng.next() > dens) continue;
      c++; g.gasAdd(x, y, z, rng.logRange(0.06, 0.2), glow, 0.6 + 0.8 * sstep(0.3, -0.2, y), rng.chance(0.5) ? 2 : 1);
    }
    g.U = pU; g.V = pV; g.W = pW; g.scale = scale;
    g.normalizeGas(0.45, 1.4);
  }
}

// ------------------------------------------ clusters -----------------------------------------
function factCount(def) {
  for (const [k, v] of def.facts || []) {
    if (!/star|member/i.test(k)) continue;
    const m = String(v).replace(/,/g, '').match(/([\d.]+)\s*(million|thousand|k)?/i);
    if (m) { let n = parseFloat(m[1]); if (/million/i.test(m[2] || '')) n *= 1e6; else if (/thousand|k/i.test(m[2] || '')) n *= 1e3; return n; }
  }
  return 0;
}
function salpeter(rng, m0, m1) { const a = -1.35, u = rng.next(); return Math.pow(Math.pow(m0, a) + u * (Math.pow(m1, a) - Math.pow(m0, a)), 1 / a); }

function* genOpen(g) {
  const { rng, def } = g;
  const s = `${def.name} ${(def.altNames || []).join(' ')} ${def.description || ''}`.toLowerCase();
  const pleiades = /pleiades|\bm45\b/.test(s) || /reflection|nebulosity/.test(s);
  let N = factCount(def) || 80 * def.sizeLy;
  N = Math.round(Math.min(1500, Math.max(50, N)));
  const young = pleiades || /young/.test(s) || rng.chance(0.6);
  const mMax = pleiades ? 4.2 : young ? rng.range(5, 9) : rng.range(2.2, 3.2);
  const bright = [];
  for (let i = 0; i < N; i++) {
    plummer(rng, 0.28, 1.25, _v);
    const m = salpeter(rng, 0.35, mMax);
    const L = m < 0.43 ? 0.23 * Math.pow(m, 2.3) : Math.pow(m, 3.6);
    const teff = Math.min(30000, 5772 * Math.pow(m, 0.6));
    g.starAdd(_v[0], _v[1], _v[2], L, teff);
    if (m > mMax * 0.55) bright.push([..._v]);
  }
  if (!young) for (let i = 0; i < rng.int(2, 5); i++) { plummer(rng, 0.2, 1, _v); g.starAdd(_v[0], _v[1], _v[2], rng.logRange(60, 400), rng.range(4200, 5000)); } // giants
  if (pleiades) {
    // reflection nebulosity streaming past the brightest stars (Merope-like haze)
    const sisters = [];
    for (let i = 0; i < 9; i++) { plummer(rng, 0.22, 0.6, _v); g.starAdd(_v[0], _v[1], _v[2], rng.logRange(200, 2400), rng.range(11000, 15000)); sisters.push([..._v]); }
    yield* genReflection(g, { centres: sisters, count: 1800, spread: 0.1, minS: 0.03, maxS: 0.11, sb: 0.07, discR: 0.7, noDust: true, color: def.colors?.[0] || '#9ab8ff' });
  }
}

function* genGlobular(g) {
  const { rng, def } = g;
  const N = Math.round(Math.min(30000, Math.max(5000, def.sizeLy * 150)));
  const a = 0.1;
  for (let i = 0; i < N; i++) {
    if ((i & 2047) === 2047) yield;
    plummer(rng, a, 1.0, _v);
    const u = rng.next(); let L, T;
    if (u < 0.62) { L = rng.logRange(0.08, 1.1); T = 4300 + 1500 * clamp01((Math.log10(L) + 1.1) / 1.15); } // main sequence
    else if (u < 0.82) { L = rng.logRange(1.5, 6); T = rng.range(5100, 5700); }                          // subgiants
    else if (u < 0.955) { L = 8 * Math.pow(1500 / 8, Math.pow(rng.next(), 1.7)); T = 4950 - 600 * clamp01(Math.log10(L / 8) / 2.3); } // red giants
    else if (u < 0.988) { L = rng.range(40, 60); T = rng.range(6500, 14000); }                            // horizontal branch
    else { L = rng.range(4, 20); T = rng.range(7500, 9800); }                                             // blue stragglers
    g.starAdd(_v[0], _v[1], _v[2], L, T);
  }
  // unresolved glow of the dense core
  const warm = normCol(hexLin(def.colors?.[0], '#ffd9a0'));
  for (let i = 0; i < 160; i++) { plummer(rng, a * 0.8, a * 2.5, _v); g.gasAdd(_v[0], _v[1], _v[2], rng.range(1.0, 2.2) * a, warm, 1, 3); }
  g.normalizeGas(0.12, a * 2.5);
  g.starBoost = 4;
}

function* generate(def, centerWorld) {
  const g = new Gen(def, centerWorld);
  yield;
  atlasData();
  switch (def.subtype) {
    case 'planetary': yield* genPlanetary(g); break;
    case 'emission': {
      if (/homunculus/i.test(def.name)) { yield* genPlanetary(g, 'bipolar'); break; }
      if (/\bloop\b|bubble|helmet/i.test(def.name)) {
        const R = colorRoles(def.colors);
        const ha = normCol(hexLin(R.red || R.pink, '#ff4a6e')), o3 = normCol(hexLin(R.teal || R.pink || R.warm, '#46d6c8'));
        const bubble = /bubble|helmet/i.test(def.name);
        yield* genShell(g, { ha, o3, o3frac: bubble ? 0.45 : 0.1, partial: bubble ? 0 : 0.15, sb: bubble ? 0.6 : 0.1, star: bubble ? [2e5, 38000] : null, arc: !bubble, count: bubble ? 4200 : 3000 });
        break;
      }
      yield* genEmission(g); break;
    }
    case 'supernova_remnant': yield* genSNR(g); break;
    case 'reflection': yield* genReflection(g); break;
    case 'dark': yield* genDark(g); break;
    case 'open': yield* genOpen(g); break;
    case 'globular': yield* genGlobular(g); break;
    case 'emission': default:
      if (def.kind === 'cluster') yield* genOpen(g); else yield* genEmission(g);
  }
  return g;
}

/** Run a generation job to completion and pack the buffers (transferable). */
function packGen(g) {
  const out = { gas: null, dust: null, stars: null, starBoost: g.starBoost || 0, totalL: 0 };
  if (g.gas.n) out.gas = g.gas.pack(g.rng);
  if (g.dust.n) out.dust = g.dust.pack(g.rng);
  if (g.stars.n) { out.stars = g.stars.pack(g.rng); out.stars.M = null; }
  for (let i = 0; i < g.stars.n; i++) out.totalL += g.stars.p[i * 4 + 3];
  return out;
}
function transferList(r) { const t = []; for (const k of ['gas', 'dust', 'stars']) if (r[k]) { t.push(r[k].P.buffer, r[k].C.buffer); if (r[k].M) t.push(r[k].M.buffer); } return t; }

// Web-worker entry: this same module doubles as the generation worker (see DeepSkyModule._initWorkers).
const IS_WORKER = typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope;
if (IS_WORKER) {
  self.onmessage = (ev) => {
    const { id, def, centerWorld } = ev.data;
    try {
      const it = generate(def, centerWorld); let r; while (!(r = it.next()).done);
      const res = packGen(r.value); res.id = id;
      self.postMessage(res, transferList(res));
    } catch (err) { self.postMessage({ id, error: String(err?.stack || err) }); }
  };
}

// ---------------------------------------------------------------------------------------------
// Shared materials
// ---------------------------------------------------------------------------------------------
const uPixelAngle = uniform(0.001);
const uGlobalGas = uniform(1.0);
const uGlobalStar = uniform(1.0);
const objGain = () => uniform(1).onObjectUpdate(({ object }) => object.userData.gain ?? 1);
const objSize = () => uniform(1).onObjectUpdate(({ object }) => object.userData.sizeScale ?? 1);
const KLY = float(KM_PER_LY);

let _quad = null;
function quadGeometry() {
  if (_quad) return _quad;
  const s = new THREE.Sprite(); _quad = s.geometry; return _quad;
}
function makeSpriteMesh(material, packed, renderOrder = 0) {
  const geo = new THREE.BufferGeometry();
  const q = quadGeometry();
  geo.setIndex(q.index); geo.setAttribute('position', q.attributes.position); geo.setAttribute('uv', q.attributes.uv);
  geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(packed.P, 4));
  geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(packed.C, 4));
  if (packed.M) geo.setAttribute('aMisc', new THREE.InstancedBufferAttribute(packed.M, 1));
  const s = new THREE.Sprite(material); s.geometry = geo; s.count = packed.n;
  s.frustumCulled = false; s.renderOrder = renderOrder; s.matrixAutoUpdate = true;
  s.userData.gain = 1; s.userData.sizeScale = 1; s.userData.N = packed.n;
  return s;
}

function puffNode(atlas) {
  const misc = attribute('aMisc', 'float');
  const rot = fract(misc).mul(6.2831853), variant = floor(misc);
  const c = uv().sub(0.5), cs = cos(rot), sn = sin(rot);
  const rc = vec2(c.x.mul(cs).sub(c.y.mul(sn)), c.x.mul(sn).add(c.y.mul(cs)));
  const cell = vec2(variant.mod(2), floor(variant.mul(0.5)));
  const tuv = rc.add(0.5).clamp(0.01, 0.99).add(cell).mul(0.5);
  return texture(atlas, tuv).r;
}

/** Common vertex logic for world-sized cloud sprites. Returns { px, fade } nodes. */
function cloudVertex(material, sizeScale) {
  const pos = attribute('aPos', 'vec4');
  const local = pos.xyz.mul(KLY);
  const viewP = modelViewMatrix.mul(vec4(local, 1)).xyz;
  const dist = length(viewP);
  const sizeKm = pos.w.mul(KLY).mul(sizeScale);
  const pxTrue = sizeKm.div(dist.mul(uPixelAngle));
  const px = max(pxTrue, float(1.5));
  const cover = pxTrue.div(px).pow(2);
  const nearFade = smoothstep(sizeKm.mul(0.3), sizeKm.mul(1.6), dist);
  material.positionNode = local;
  material.sizeNode = px;
  return cover.mul(nearFade);
}

function makeGasMaterial(atlas) {
  const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
  const fade = varying(cloudVertex(m, objSize()).mul(objGain()).mul(uGlobalGas));
  const col = attribute('aCol', 'vec4');
  m.colorNode = col.rgb.mul(puffNode(atlas)).mul(fade);
  return m;
}
function makeDustMaterial(atlas) {
  const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.NormalBlending, sizeAttenuation: false });
  const fade = varying(cloudVertex(m, objSize()).mul(objGain()));
  const col = attribute('aCol', 'vec4');
  m.colorNode = col.rgb;
  m.opacityNode = puffNode(atlas).mul(col.a).mul(fade).min(0.92);
  return m;
}
/** Point-sprite stars: aPos = (x,y,z ly, L Lsun), aCol = linear rgb. Brightness from L/d^2, min pixel size. */
function makeStarMaterial() {
  const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
  const pos = attribute('aPos', 'vec4');
  const local = pos.xyz.mul(KLY);
  const viewP = modelViewMatrix.mul(vec4(local, 1)).xyz;
  const dly = length(viewP).div(KLY);
  const flux = pos.w.div(dly.mul(dly).max(1e-12)).mul(objGain());
  const f = sqrt(flux.div(0.064)).mul(uGlobalStar);      // ~1 for Vega as seen from Earth
  const px = log2(f.add(1)).mul(2.6).add(1.4).clamp(1.4, 20.0);
  const amp = varying(min(f, float(10)).mul(smoothstep(0.0, 1.0, f.mul(60))));
  m.positionNode = local; m.sizeNode = px;
  const c = uv().sub(0.5), r2 = dot(c, c).mul(4);
  const prof = exp(r2.mul(-9)).add(exp(r2.mul(-2.5)).mul(0.1)).mul(float(1).sub(r2).max(0));
  m.colorNode = attribute('aCol', 'vec4').rgb.mul(amp).mul(prof);
  return m;
}
/** Far-away dots: aPos = camera-relative km (dynamic), aCol = rgb * intensity, w = px size. */
function makeDotMaterial() {
  const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
  const pos = attribute('aPos', 'vec4'), col = attribute('aCol', 'vec4');
  m.positionNode = pos.xyz; m.sizeNode = col.w.max(0.0);
  const c = uv().sub(0.5), r2 = dot(c, c).mul(4);
  m.colorNode = col.rgb.mul(exp(r2.mul(-5)).mul(float(1).sub(r2).max(0)));
  return m;
}

const SUBTITLE = {
  emission: 'Emission nebula', planetary: 'Planetary nebula', supernova_remnant: 'Supernova remnant', reflection: 'Reflection nebula',
  dark: 'Dark nebula', open: 'Open cluster', globular: 'Globular cluster',
};

// ---------------------------------------------------------------------------------------------
// Module
// ---------------------------------------------------------------------------------------------
export class DeepSkyModule {
  /**
   * @param engine
   * @param opts.catalog   optional DEEP_SKY array (defaults to src/data/deepSky.js)
   * @param opts.buildBudgetMs  per-frame time budget for lazy sprite generation
   */
  constructor(engine, { catalog = null, buildBudgetMs = 6, useWorkers = true } = {}) {
    this.engine = engine; this.catalog = catalog; this.buildBudgetMs = buildBudgetMs; this.useWorkers = useWorkers;
    this.entries = []; this.byId = new Map();
    this.uGas = uGlobalGas; this.uStar = uGlobalStar; // tweakables (.value)
    this._tmp = new THREE.Vector3();
    this.visible = true;
  }

  async load() {
    let list = this.catalog;
    if (!list) {
      // import.meta.glob: bundles the catalogue when present, and doesn't break the build if it isn't yet
      const loader = import.meta.glob('../data/deepSky.js')['../data/deepSky.js'];
      list = loader ? ((await loader()).DEEP_SKY || []) : [];
      if (!loader) console.warn('[deepSky] src/data/deepSky.js not found; no deep-sky objects loaded');
    }
    const atlas = getPuffAtlas();
    this.matGas = makeGasMaterial(atlas); this.matDust = makeDustMaterial(atlas); this.matStar = makeStarMaterial();
    const reg = this.engine.registry;
    for (const def of list) {
      const w = raDecToWorld(def.ra, def.dec, def.distLy);
      const center = new UPos(new THREE.Vector3(w[0], w[1], w[2]), new THREE.Vector3());
      const radiusKm = Math.max(def.sizeLy || 1, 1e-4) / 2 * KM_PER_LY;
      const names = [def.name, ...(def.altNames || [])].filter(Boolean);
      const facts = [...(def.facts || [])];
      const has = k => facts.some(f => f[0].toLowerCase().includes(k));
      if (!has('distance')) facts.push(['Distance', `${fmt(def.distLy)} ly`]);
      if (!has('size') && !has('diameter')) facts.push(['Diameter', `${fmt(def.sizeLy)} ly`]);
      if (!has('designation') && def.altNames?.length) facts.push(['Designations', def.altNames.join(', ')]);
      const body = makeBody({
        id: def.id, name: def.name, kind: def.kind === 'cluster' ? 'cluster' : 'nebula', upos: center.clone(), radiusKm,
        real: true, wiki: def.wiki ?? null, description: def.description || '', facts,
        color: (def.colors || []).find(h => lum(hexLin(h, '#000')) > 0.12) || '#b8a490',
        labelPriority: 6, viewDistanceKm: 1.2 * (def.sizeLy || 1) * KM_PER_LY, seed: hashString(def.id || def.name),
        data: { subtitle: [SUBTITLE[def.subtype] || def.kind, def.altNames?.[0]].filter(Boolean).join(' · '), subtype: def.subtype, deepSky: true, proximity: false },
      });
      reg.add(body);
      const e = { def, body, center, centerWorld: w, radiusKm, names, normNames: names.map(n => normalizeName(n)), built: false, meshes: [], D: 0, dist: Infinity, dot: -1, totalL: 0 };
      this.entries.push(e); this.byId.set(def.id, e);
    }
    this._makeDots();
    this._initWorkers();
    reg.addSearchProvider({ search: (q, limit) => this._search(q, limit) });
    reg.addLabelProvider({ labels: (ctx) => this._labels(ctx) });
    reg.addProximityProvider({ nearestKm: (ctx) => this._nearest(ctx) });
  }

  _makeDots() {
    const n = Math.max(1, this.entries.length);
    this.dotPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.dotCol = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.BufferGeometry(); const q = quadGeometry();
    geo.setIndex(q.index); geo.setAttribute('position', q.attributes.position); geo.setAttribute('uv', q.attributes.uv);
    geo.setAttribute('aPos', this.dotPos); geo.setAttribute('aCol', this.dotCol);
    this.dots = new THREE.Sprite(makeDotMaterial()); this.dots.geometry = geo; this.dots.count = n; this.dots.frustumCulled = false;
    this.engine.scene.add(this.dots);
  }

  /** Main-thread fallback: run (part of) the generation job for e; returns true when finished. */
  _step(e, deadline) {
    if (!e.job) e.job = generate(e.def, e.centerWorld);
    for (;;) {
      const r = e.job.next();
      if (r.done) { e.job = null; this._finish(e, packGen(r.value)); return true; }
      if (performance.now() > deadline) return false;
    }
  }
  _build(e) { e.job = null; this._step(e, Infinity); }
  _finish(e, res) {
    if (e.built) return;
    const scene = this.engine.scene;
    const add = (packed, mat, order) => {
      if (!packed) return null;
      const s = makeSpriteMesh(mat, packed, order); s.visible = false; scene.add(s); e.meshes.push(s); return s;
    };
    e.gas = add(res.gas, this.matGas, 1);
    e.stars = add(res.stars, this.matStar, 2);
    e.dust = add(res.dust, this.matDust, 3);
    e.starBoost = res.starBoost || (e.def.kind === 'cluster' ? 1.5 : 1);
    e.totalL = res.totalL; e.built = true; e.job = null; e.inFlight = false;
  }
  _initWorkers() {
    this.workers = [];
    if (this.useWorkers === false || typeof Worker === 'undefined') return;
    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < n; i++) {
      let w;
      try { w = new Worker(new URL('./deepSky.js', import.meta.url), { type: 'module' }); } catch (err) { console.warn('[deepSky] worker unavailable, generating on main thread', err); break; }
      const slot = { w, busy: null };
      w.onmessage = (ev) => {
        const r = ev.data, e = this.byId.get(r.id); slot.busy = null;
        if (r.error) { console.error('[deepSky] generation failed', r.id, r.error); if (e) { e.inFlight = false; e.failed = true; } return; }
        if (e) this._finish(e, r);
      };
      w.onerror = (err) => { console.warn('[deepSky] worker error; falling back to main thread', err.message || err); this.workers = this.workers.filter(x => x !== slot); if (slot.busy) slot.busy.inFlight = false; w.terminate(); };
      this.workers.push(slot);
    }
  }
  _dispatch(pending) {
    if (this.workers.length) {
      for (const slot of this.workers) {
        if (slot.busy) continue;
        const e = pending.find(x => !x.inFlight && !x.failed && !x.job); if (!e) break;
        e.inFlight = true; slot.busy = e;
        slot.w.postMessage({ id: e.def.id, def: e.def, centerWorld: e.centerWorld });
      }
      return;
    }
    const t0 = performance.now(), deadline = t0 + this.buildBudgetMs;
    for (const e of pending) { if (e.failed) continue; if (!this._step(e, deadline)) break; if (performance.now() > deadline) break; }
  }

  update(ctx) {
    const pa = ctx.pixelAngle; uPixelAngle.value = pa;
    const eng = this.engine, tmp = this._tmp;
    const dp = this.dotPos.array, dc = this.dotCol.array;
    const pending = [];
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      eng.relKm(e.center, tmp);
      const d = tmp.length(); e.dist = d;
      const D = d > e.radiusKm ? 2 * Math.asin(e.radiusKm / d) / pa : 1e9; e.D = D;
      const show = this.visible && D >= 1.5;
      if (show && !e.built) pending.push(e);
      // meshes
      if (e.built) {
        const vis = show;
        const frac = Math.min(1, (D / 260) ** 2);
        const fadeIn = sstep(1.5, 4, D);
        for (const m of e.meshes) {
          m.visible = vis; if (!vis) continue;
          m.position.copy(tmp);
          const N = m.userData.N, cnt = Math.min(N, Math.max(Math.min(N, m === e.stars ? 400 : 160), Math.ceil(N * frac)));
          m.count = cnt;
          if (m === e.stars) { m.userData.gain = N / cnt * fadeIn * e.starBoost; }
          else { m.userData.sizeScale = Math.sqrt(N / cnt); m.userData.gain = fadeIn; }
        }
      }
      // faint dot for objects below ~a few pixels (and placeholder while building)
      const k = i * 4;
      const dotW = this.visible ? (e.built ? 1 - sstep(1.5, 4, D) : (D < 4 ? 1 : 0.6)) : 0;
      if (dotW > 0.001 && e.def.subtype !== 'dark') {
        dp[k] = tmp.x; dp[k + 1] = tmp.y; dp[k + 2] = tmp.z;
        const c = hexLin(e.body.color, '#ffffff');
        let I;
        if (e.def.kind === 'cluster') {
          const L = e.totalL || (e.def.subtype === 'globular' ? 3e5 : 2e3); const dly = d / KM_PER_LY;
          I = Math.sqrt(L / (dly * dly) / 0.064) * 0.25 * uGlobalStar.value;
        } else I = 0.9 * Math.min(1, (Math.max(D, 0.3) / 3) ** 2) * uGlobalGas.value;
        I = Math.min(I, 3) * dotW;
        dc[k] = c[0] * I; dc[k + 1] = c[1] * I; dc[k + 2] = c[2] * I; dc[k + 3] = 2.0;
      } else { dc[k + 3] = 0; dc[k] = dc[k + 1] = dc[k + 2] = 0; dp[k] = dp[k + 1] = dp[k + 2] = 0; }
    }
    this.dotPos.needsUpdate = true; this.dotCol.needsUpdate = true;
    this.dots.visible = this.visible;
    // lazy generation, biggest-on-screen first, within a time budget
    if (pending.length) {
      pending.sort((a, b) => b.D - a.D);
      this._dispatch(pending);
    }
  }

  /** Build all objects now (e.g. for tests / preloading). */
  buildAll() { for (const e of this.entries) if (!e.built) this._build(e); }

  _search(q, limit) {
    const out = [], qs = q.replace(/ /g, '');
    for (const e of this.entries) {
      let best = 0, bestName = e.def.name;
      e.normNames.forEach((n, i) => {
        const s = Math.max(score(n, q), score(n.replace(/ /g, ''), qs) * 0.95);
        if (s > best) { best = s; bestName = e.names[i]; }
      });
      if (best > 0) out.push({ id: e.def.id, name: e.def.name, kind: e.body.kind, subtitle: bestName !== e.def.name ? `${SUBTITLE[e.def.subtype] || e.body.kind} · ${bestName}` : e.body.data.subtitle, score: best + 0.3, resolve: () => e.body });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit);
  }

  _labels() {
    const out = [];
    if (!this.visible) return out;
    for (const e of this.entries) {
      if (e.D > 10 || e.dist < e.radiusKm * 25) out.push({ id: e.def.id, text: e.def.name, upos: e.body.upos, kind: e.body.kind, priority: e.body.labelPriority, color: e.body.color });
    }
    return out;
  }

  _nearest() {
    let m = Infinity;
    for (const e of this.entries) { const v = Math.max(e.dist - e.radiusKm, e.radiusKm * 0.15); if (v < m) m = v; }
    return m;
  }

  dispose() {
    for (const e of this.entries) for (const m of e.meshes) { this.engine.scene.remove(m); m.geometry.dispose(); }
    this.engine.scene.remove(this.dots);
    for (const s of this.workers || []) s.w.terminate();
  }
}

function fmt(x) { if (x == null) return '?'; return x >= 100 ? Math.round(x).toLocaleString('en-US') : (+x.toPrecision(3)).toString(); }
