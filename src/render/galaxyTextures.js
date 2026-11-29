// Procedural galaxy impostor textures (canvas 2D, generated at startup) + shared colour palette / dust field.
// Pure JS (no three.js) except the atlas helper which only touches a canvas.
// Tiles are face-on projections of the SAME analytic model the particle renderer samples
// (sampleGalaxyPoint), so the far impostor and the near particle model crossfade seamlessly.
import { sampleGalaxyPoint } from '../procedural/galaxyModel.js';
import { RNG, hash32 } from '../procedural/rng.js';

/** Impostor quad half-size in units of params.radiusLy (texture covers [-h, h]). */
export const QUAD_SCALE = 1.3;

// ---------- palette (linear RGB) ----------
export const POP_COLORS = {
  bulge: [1.0, 0.6, 0.29],    // warm gold-orange (old, metal-rich)
  disk: [1.0, 0.84, 0.64],    // cream-white old disk
  young: [0.42, 0.6, 1.0],    // blue-white OB associations
  knot: [1.0, 0.24, 0.56],    // H-alpha pink/magenta HII regions
  knotO3: [0.45, 0.95, 0.95], // rare teal OIII-dominated knots
  dust: [0.045, 0.028, 0.018],
};

/** Colour for a sampled population with a little natural scatter. out = [r,g,b]. */
export function popColor(pop, rng, out = [0, 0, 0], rNorm = 0.5) {
  let c;
  if (pop === 2) c = POP_COLORS.bulge;
  else if (pop === 1) c = POP_COLORS.young;
  else c = POP_COLORS.disk;
  const j = rng.next();
  if (pop === 2) { // redder towards the very centre, a few yellow giants
    const t = 0.85 + 0.3 * j;
    out[0] = c[0]; out[1] = c[1] * t; out[2] = c[2] * (0.7 + 0.6 * j);
  } else if (pop === 1) {
    const t = rng.next();
    if (t < 0.18) { out[0] = 0.95; out[1] = 0.95; out[2] = 1.0; } // white
    else { out[0] = c[0] * (0.85 + 0.3 * j); out[1] = c[1]; out[2] = c[2]; }
  } else {
    // old disk: cream, warmer inside, a little bluer at large radii
    const w = Math.min(1, Math.max(0, rNorm));
    out[0] = c[0]; out[1] = c[1] * (0.95 + 0.1 * j); out[2] = c[2] * (0.88 + 0.25 * w + 0.12 * j);
  }
  return out;
}

// ---------- value noise ----------
function lat(ix, iy, seed) { return hash32((ix * 73856093) ^ (iy * 19349663) ^ seed) / 4294967296; }
export function noise2(x, y, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = lat(ix, iy, seed), b = lat(ix + 1, iy, seed), c = lat(ix, iy + 1, seed), d = lat(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
export function fbm2(x, y, seed = 0, oct = 3) {
  let s = 0, amp = 0.5, f = 1;
  for (let o = 0; o < oct; o++) { s += amp * noise2(x * f, y * f, seed + o * 131); f *= 2.03; amp *= 0.5; }
  return s / (1 - Math.pow(0.5, oct));
}

/**
 * sampleGalaxyPoint, minus the samples that pile up on its radial clamps (bulge at 0.5 R, ellipticals at 1.3 R),
 * which would otherwise draw visible shells.
 */
export function sampleClean(p, rng, out) {
  for (let k = 0; k < 8; k++) {
    sampleGalaxyPoint(p, rng, out);
    if (out[3] !== 2) return out;
    const isE = p.type === 'elliptical' || p.type === 'dwarf_sph';
    const q = isE ? 1 - (p.ellipticity || 0) : 0.6;
    const m = Math.hypot(out[0], out[1], out[2] / q), lim = p.radiusLy * (isE ? 1.3 : 0.5);
    if (Math.abs(m - lim) > lim * 1e-4) return out;
  }
  return out;
}

/** Flocculent clumpiness multiplier (~0.35..1.6) for disk light at local x,y: breaks up perfectly smooth arms. */
export function flocc(p, x, y) {
  if (p.type === 'elliptical' || p.type === 'dwarf_sph') return 1;
  const s = p.radiusLy * (p.type === 'irregular' || p.magellanic ? 0.09 : 0.05);
  const n = fbm2(x / s, y / s, (p.seed | 0) + 77, 3);
  return 0.3 + 1.4 * n * n * 1.6;
}

/** Soft outer-disk brightness taper (the analytic sampler cuts the disk off sharply at 1.15 R). */
export function edgeTaper(p, pt) {
  if (p.type === 'elliptical' || p.type === 'dwarf_sph') return 1;
  const r = Math.hypot(pt[0], pt[1]) / p.radiusLy;
  return 1 - 0.9 * smooth(0.7, 1.15, r);
}

/** Arm index (0..arms-1) of the arm nearest to local x,y. */
export function armIndex(p, x, y) {
  const r = Math.hypot(x, y) + 1; let th = Math.atan2(y, x);
  if (p.type === 'barred') th -= (p.barAngleDeg || 0) * Math.PI / 180;
  const b = Math.tan((p.pitchDeg || 12) * Math.PI / 180);
  const r0 = p.type === 'barred' ? (p.barLengthLy || p.radiusLy * 0.25) * 0.5 : p.radiusLy * 0.08;
  const raw = ((th - Math.log(r / r0) / b) * p.arms) / (2 * Math.PI);
  return ((Math.round(raw) % p.arms) + p.arms) % p.arms;
}

/** Brightness weight per arm: with 4+ arms, two "major" arms dominate (like the Milky Way). */
export function armWeight(p, x, y) {
  if (!p.arms || p.arms < 4) return 1;
  return armIndex(p, x, y) % 2 === 0 ? 1.35 : 0.65;
}

/** Fractional arm phase (0..1, 0 = arm centre) at local x,y; same formula as galaxyModel.armFactor. */
export function armPhase(p, x, y) {
  const r = Math.hypot(x, y) + 1; let th = Math.atan2(y, x);
  if (p.type === 'barred') th -= (p.barAngleDeg || 0) * Math.PI / 180;
  const b = Math.tan((p.pitchDeg || 12) * Math.PI / 180);
  const r0 = p.type === 'barred' ? (p.barLengthLy || p.radiusLy * 0.25) * 0.5 : p.radiusLy * 0.08;
  const phase = th - Math.log(r / r0) / b;
  let f = ((phase * p.arms) / (2 * Math.PI)) % 1; if (f < 0) f += 1;
  return f;
}

/**
 * Dust column density (0..~1.5) at local x,y (face-on), for spiral/barred/lenticular/irregular galaxies.
 * Lanes hug the inner (concave) edge of the arms, plus bar leading-edge lanes and a patchy fBm screen.
 */
export function dustField(p, x, y) {
  const R0 = p.radiusLy, R = Math.hypot(x, y);
  if (p.type === 'elliptical' || p.type === 'dwarf_sph') return 0;
  const seed = (p.seed | 0) * 7 + 3;
  const n = fbm2(x / (R0 * 0.06), y / (R0 * 0.06), seed, 4);
  if (p.type === 'irregular') {
    const env = Math.exp(-R / (R0 * 0.45));
    return env * Math.max(0, n - 0.48) * 3.0;
  }
  const h = p.scaleLengthLy || R0 / 5;
  const inner = p.bulgeRadiusLy || R0 * 0.07;
  const env = Math.exp(-R / (h * 1.8)) * smooth(inner * 0.6, inner * 1.6, R) * (1 - smooth(R0 * 0.85, R0 * 1.1, R));
  let d = 0;
  if (p.arms && p.type !== 'lenticular') {
    const f = armPhase(p, x, y);
    // arm centre at f=0; inner edge sits at small positive phase offset
    const off = 0.12 + 0.05 * (p.armWidth || 0.35);
    let df = f - off; df -= Math.round(df);
    const w = 0.055 + 0.06 * (p.armWidth || 0.35);
    d += Math.exp(-(df * df) / (w * w)) * (0.55 + 0.9 * n);
    d += 0.22 * Math.max(0, n - 0.35); // patchy inter-arm dust
  } else {
    // lenticular / armless: a dust ring + faint patches
    const rr = R0 * 0.55; d += Math.exp(-((R - rr) ** 2) / ((R0 * 0.06) ** 2)) * 0.6 * (0.6 + 0.8 * n);
  }
  if (p.type === 'barred') {
    const ang = (p.barAngleDeg || 0) * Math.PI / 180, c = Math.cos(ang), s = Math.sin(ang);
    const bx = x * c + y * s, by = -x * s + y * c, L = (p.barLengthLy || R0 * 0.3) / 2;
    const lane = Math.exp(-(((by - Math.sign(bx) * 0.16 * L) / (0.05 * L)) ** 2)) * Math.exp(-((bx / (L * 1.05)) ** 4));
    d += lane * 0.9 * (0.6 + 0.6 * n);
  }
  return d * env * 2.2;
}

function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

// ---------- tile rendering ----------
function boxBlur(src, tmp, W, r) { // separable box blur on 3-channel float image, in place (src)
  if (r < 1) return;
  const norm = 1 / (2 * r + 1);
  for (let y = 0; y < W; y++) { // horizontal src -> tmp
    const row = y * W * 3;
    for (let ch = 0; ch < 3; ch++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += src[row + Math.min(W - 1, Math.max(0, k)) * 3 + ch];
      for (let x = 0; x < W; x++) {
        tmp[row + x * 3 + ch] = acc * norm;
        const xa = Math.min(W - 1, x + r + 1), xr = Math.max(0, x - r);
        acc += src[row + xa * 3 + ch] - src[row + xr * 3 + ch];
      }
    }
  }
  for (let x = 0; x < W; x++) { // vertical tmp -> src
    for (let ch = 0; ch < 3; ch++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += tmp[Math.min(W - 1, Math.max(0, k)) * W * 3 + x * 3 + ch];
      for (let y = 0; y < W; y++) {
        src[y * W * 3 + x * 3 + ch] = acc * norm;
        const ya = Math.min(W - 1, y + r + 1), yr = Math.max(0, y - r);
        acc += tmp[ya * W * 3 + x * 3 + ch] - tmp[yr * W * 3 + x * 3 + ch];
      }
    }
  }
}

/**
 * Render a face-on tile for `params` into an RGBA Uint8ClampedArray (W*W*4), sRGB-encoded emission.
 * Local x -> right, local y -> up.
 */
const LUT_N = 4096, LUT_S = LUT_N / 10, SAT = 1.45;
const TONE_LUT = new Uint8Array(LUT_N);
for (let i = 0; i < LUT_N; i++) { const v = 1 - Math.exp(-i / LUT_S); TONE_LUT[i] = Math.round(Math.pow(v, 1 / 2.2) * 255); }

export function renderGalaxyTile(params, W = 512, samples = 100000) {
  const p = params, R0 = p.radiusLy, half = R0 * QUAD_SCALE, s = W / (2 * half);
  const N = W * W * 3;
  const fine = new Float32Array(N), smoothB = new Float32Array(N), knots = new Float32Array(N), tmp = new Float32Array(N);
  const rng = new RNG(hash32((p.seed | 0) + 911));
  const pt = [0, 0, 0, 0], col = [0, 0, 0];
  const isE = p.type === 'elliptical' || p.type === 'dwarf_sph';
  const splat = (buf, fx, fy, r, g, b) => {
    const ix = Math.floor(fx), iy = Math.floor(fy); if (ix < 0 || iy < 0 || ix >= W - 1 || iy >= W - 1) return;
    const tx = fx - ix, ty = fy - iy;
    const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
    let o = (iy * W + ix) * 3;
    buf[o] += r * w00; buf[o + 1] += g * w00; buf[o + 2] += b * w00;
    buf[o + 3] += r * w10; buf[o + 4] += g * w10; buf[o + 5] += b * w10;
    o += W * 3;
    buf[o] += r * w01; buf[o + 1] += g * w01; buf[o + 2] += b * w01;
    buf[o + 3] += r * w11; buf[o + 4] += g * w11; buf[o + 5] += b * w11;
  };
  for (let i = 0; i < samples; i++) {
    sampleClean(p, rng, pt);
    const fx = (pt[0] + half) * s - 0.5, fy = (half - pt[1]) * s - 0.5;
    const rN = Math.hypot(pt[0], pt[1]) / R0;
    popColor(pt[3], rng, col, rN);
    const L = (0.4 + rng.next() * rng.next() * 2.2) * (pt[3] === 1 ? 1.5 * armWeight(p, pt[0], pt[1]) : pt[3] === 2 ? 0.85 : 1) * edgeTaper(p, pt)
      * (pt[3] === 2 ? 1 : flocc(p, pt[0], pt[1]));
    splat(fine, fx, fy, col[0] * L, col[1] * L, col[2] * L);
    if (pt[3] === 1 && rng.chance(isE ? 0 : p.type === 'irregular' || p.magellanic ? 0.12 : 0.05)) {
      const k = rng.chance(0.12) ? POP_COLORS.knotO3 : POP_COLORS.knot; const kl = 1.5 + rng.next() * 4;
      splat(knots, fx, fy, k[0] * kl, k[1] * kl, k[2] * kl);
    }
  }
  smoothB.set(fine);
  boxBlur(fine, tmp, W, 1);
  for (let k = 0; k < 2; k++) boxBlur(smoothB, tmp, W, Math.max(2, Math.round(W / 64)));
  boxBlur(knots, tmp, W, 1); boxBlur(knots, tmp, W, 1);

  // normalisation from a robust high percentile of the smooth light
  const probe = [];
  for (let i = 0; i < 3000; i++) { const o = (Math.floor(rng.next() * W * W)) * 3; const v = smoothB[o] + smoothB[o + 1] + smoothB[o + 2]; if (v > 0) probe.push(v); }
  probe.sort((a, b) => a - b);
  const ref = probe.length ? probe[Math.floor(probe.length * 0.97)] : 1;
  const k = 0.95 / Math.max(ref, 1e-9);

  // dust extinction evaluated on a coarse grid, bilinearly upsampled (it is smooth on pixel scale)
  const dustAmt = isE ? 0 : (p.type === 'irregular' ? 0.9 : 2.0);
  const DW = (W >> 2) + 1, dg = new Float32Array(DW * DW), ds = (2 * half) / (DW - 1);
  if (dustAmt) for (let j = 0; j < DW; j++) for (let i = 0; i < DW; i++) dg[j * DW + i] = Math.exp(-dustField(p, -half + i * ds, half - j * ds) * dustAmt);
  else dg.fill(1);
  const lut = TONE_LUT;
  const out = new Uint8ClampedArray(W * W * 4);
  const dScale = (DW - 1) / W;
  for (let y = 0; y < W; y++) {
    const gy = (y + 0.5) * dScale, jy = Math.min(DW - 2, Math.floor(gy)), ty = gy - jy;
    const ny = ((y + 0.5) / W) * 2 - 1;
    for (let x = 0; x < W; x++) {
      const gx = (x + 0.5) * dScale, ix = Math.min(DW - 2, Math.floor(gx)), tx = gx - ix;
      const q = jy * DW + ix;
      const ext = (dg[q] * (1 - tx) + dg[q + 1] * tx) * (1 - ty) + (dg[q + DW] * (1 - tx) + dg[q + DW + 1] * tx) * ty;
      const nx = ((x + 0.5) / W) * 2 - 1, er = Math.min(1, Math.sqrt(nx * nx + ny * ny));
      const edge = er < 0.82 ? 1 : 1 - smooth(0.82, 1.0, er);
      const o = (y * W + x) * 3, o4 = (y * W + x) * 4;
      const kk = k * edge, ke = kk * ext, kn = kk * 0.9 * (0.4 + 0.6 * ext);
      let r = (fine[o] * 0.55 + smoothB[o] * 0.75) * ke + knots[o] * kn;
      let gg = (fine[o + 1] * 0.55 + smoothB[o + 1] * 0.75) * ke + knots[o + 1] * kn;
      let b = (fine[o + 2] * 0.55 + smoothB[o + 2] * 0.75) * ke + knots[o + 2] * kn;
      const l = (r + gg + b) * 0.3333; // saturation boost (additive mixing of populations greys colours out)
      r = Math.max(0, l + (r - l) * SAT); gg = Math.max(0, l + (gg - l) * SAT); b = Math.max(0, l + (b - l) * SAT);
      out[o4] = lut[Math.min(LUT_N - 1, (r * LUT_S) | 0)];
      out[o4 + 1] = lut[Math.min(LUT_N - 1, (gg * LUT_S) | 0)];
      out[o4 + 2] = lut[Math.min(LUT_N - 1, (b * LUT_S) | 0)];
      out[o4 + 3] = 255;
    }
  }
  return out;
}

// ---------- worker support: this same module doubles as the tile-rendering worker ----------
const IS_WORKER = typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope;
if (IS_WORKER) {
  self.onmessage = (ev) => {
    const { id, params, W, samples } = ev.data;
    const px = renderGalaxyTile(params, W, samples);
    self.postMessage({ id, px }, [px.buffer]);
  };
}

function makeWorkers(n) {
  const ws = [];
  try {
    for (let i = 0; i < n; i++) ws.push(new Worker(new URL('./galaxyTextures.js', import.meta.url), { type: 'module' }));
  } catch (e) { for (const w of ws) w.terminate(); return []; }
  return ws;
}

/**
 * Build an atlas canvas from a list of { key, params } (tiles rendered in parallel web workers when available).
 * Returns { canvas, grid, tile, index: Map(key -> tileIndex) }.
 */
export async function buildGalaxyAtlas(list, { tile = 512, samples, onProgress } = {}) {
  const grid = Math.max(1, Math.ceil(Math.sqrt(list.length)));
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = grid * tile;
  const g = canvas.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
  const index = new Map();
  list.forEach((t, i) => index.set(t.key, i));
  let done = 0;
  const put = (i, px) => {
    g.putImageData(new ImageData(px, tile, tile), (i % grid) * tile, Math.floor(i / grid) * tile);
    done++; onProgress?.(done / list.length);
  };
  const nW = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1, list.length));
  const workers = makeWorkers(nW);
  if (workers.length) {
    try {
      await new Promise((resolve, reject) => {
        let next = 0;
        const feed = (w) => {
          if (next >= list.length) { if (done === list.length) resolve(); return; }
          const i = next++;
          w.postMessage({ id: i, params: list[i].params, W: tile, samples });
        };
        for (const w of workers) {
          w.onmessage = (ev) => { put(ev.data.id, ev.data.px); if (done === list.length) resolve(); else feed(w); };
          w.onerror = (e) => reject(e);
          feed(w);
        }
      });
      for (const w of workers) w.terminate();
      return { canvas, grid, tile, index };
    } catch (e) {
      console.warn('[galaxyTextures] worker path failed, rendering on main thread', e);
      for (const w of workers) w.terminate();
      done = 0;
    }
  }
  for (let i = 0; i < list.length; i++) {
    put(i, renderGalaxyTile(list[i].params, tile, samples));
    await new Promise(r => setTimeout(r, 0));
  }
  return { canvas, grid, tile, index };
}
