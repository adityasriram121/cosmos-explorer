// Procedural stars: deterministic hierarchical cells around the camera, inside whatever galaxy the camera is in.
//
// Each level holds a disjoint absolute-magnitude slice of the stellar population, so every procedural star
// lives in exactly one level; brighter slices use bigger cells and bigger load radii (visible from farther).
// Star i of cell (galaxy, level, cx, cy, cz) is generated from hashInts(galaxyHash, level, cx, cy, cz, i), so
// the same star is always at the same place with the same properties.
//
// The pure generation part (population model, generateCell, procStarBody) has no GPU code and runs in Node.
// ProcStarField manages the cell cache + instance slots; the GPU attributes are created by starfield.js.
import { RNG, hashInts, hashString } from './rng.js';
import { MILKY_WAY, milkyWayFrame, densityAt, armFactor } from './galaxyModel.js';
import { procStarName } from './names.js';
import { LY_PER_PC, R_SUN_KM, teffToRGB } from '../core/frames.js';
import { UPos } from '../core/upos.js';
import { makeBody } from '../core/registry.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const LOG10 = Math.log10;

// ------------------------------------------------------------------ stellar astrophysics
/** Bolometric correction (V) from Teff, Torres (2010) fit of Flower (1996). */
export function bolometricCorrection(teff) {
  const x = clamp(Math.log10(Math.max(teff, 1000)), 3.35, 4.75);
  if (x < 3.7) return -0.190537291496456e5 + x * (0.155144866764412e5 + x * (-0.421278819301717e4 + x * 0.381476328422343e3));
  if (x < 3.9) return -0.370510203809015e5 + x * (0.385672629965804e5 + x * (-0.150651486316025e5 + x * (0.261724637119416e4 + x * -0.170623810323864e3)));
  return -0.118115450538963e6 + x * (0.137145973583929e6 + x * (-0.636233812100225e5 + x * (0.147412923562646e5 + x * (-0.170587278406872e4 + x * 0.788731721804990e2))));
}
export function lumToAbsMagV(lum, teff) { return 4.74 - 2.5 * LOG10(Math.max(lum, 1e-12)) - bolometricCorrection(teff); }
export function absMagVToLum(absMag, teff) { return Math.pow(10, 0.4 * (4.74 - absMag - bolometricCorrection(teff))); }
/** Rough B-V from Teff (inverse of Ballesteros). */
export function teffToBV(t) {
  // solve 4600*(1/(0.92bv+1.7)+1/(0.92bv+0.62)) = t by bisection
  let lo = -0.4, hi = 2.0;
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; const tm = 4600 * (1 / (0.92 * m + 1.7) + 1 / (0.92 * m + 0.62)); if (tm > t) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
/** Spectral type string from Teff and luminosity class. */
export function spectralType(teff, lumClass = 'V') {
  if (lumClass === 'D') { const n = clamp(50400 / teff, 1, 12); return `DA${(+n.toFixed(1))}`; }
  if (lumClass === 'NS') return 'Neutron star';
  if (lumClass === 'BH') return 'Black hole';
  const B = [[50000, 'O', 30000], [30000, 'B', 10000], [10000, 'A', 7500], [7500, 'F', 6000], [6000, 'G', 5200], [5200, 'K', 3700], [3700, 'M', 2300]];
  for (const [hot, c, cool] of B) {
    if (teff >= cool || c === 'M') {
      let sub = clamp((hot - teff) / (hot - cool) * 10, 0, 9.5);
      if (c === 'O') sub = clamp(2 + sub * 0.75, 2, 9.5);
      return `${c}${(Math.round(sub * 2) / 2)}${lumClass}`;
    }
  }
  return `M9${lumClass}`;
}

// Population classes: true number fractions (present-day disk population)
const CLASSES = [
  // name,       p_true,  q_sample
  ['ms',          0.9145, 0.38],
  ['subgiant',    0.0150, 0.08],
  ['giant',       0.0070, 0.12],
  ['brightgiant', 0.00015, 0.10],
  ['supergiant',  0.00002, 0.12],
  ['wd',          0.0600, 0.10],
  ['ns',          0.0030, 0.05],
  ['bh',          0.0004, 0.05],
];
export const KIND_STAR = 0, KIND_WD = 1, KIND_NS = 2, KIND_BH = 3;
export const KIND_NAMES = ['star', 'white_dwarf', 'neutron_star', 'black_hole'];

const M_MIN = 0.08, M_MAX = 60;
function kroupaPDMF(m) {
  const imf = m < 0.5 ? Math.pow(m / 0.5, -1.3) : Math.pow(m / 0.5, -2.3);
  const surv = m > 1 ? Math.pow(m, -2.5) : 1;
  return imf * surv;
}
let _Zms = 0; { const N = 4000; const a = Math.log(M_MIN), b = Math.log(M_MAX); for (let k = 0; k < N; k++) { const m = Math.exp(a + (b - a) * (k + 0.5) / N); _Zms += kroupaPDMF(m) * m * (b - a) / N; } }

function msProps(m, rng) {
  let L = m < 0.43 ? 0.23 * Math.pow(m, 2.3) : m < 2 ? Math.pow(m, 4) : m < 55 ? 1.4 * Math.pow(m, 3.5) : 32000 * m;
  let R = m < 1 ? Math.pow(m, 0.8) : Math.pow(m, 0.57);
  if (m > 0.7) { const age = rng.next(); L *= 1 + 0.9 * age * age; R *= 1 + 0.35 * age * age; } // main-sequence brightening
  const T = clamp(5772 * Math.pow(L / (R * R), 0.25), 2300, 50000);
  return { L, R, T };
}

/** Draw one population member (importance-sampled). Returns object with weight w. */
function drawStar(rng) {
  let u = rng.next(), ci = 0;
  for (; ci < CLASSES.length - 1; ci++) { if (u < CLASSES[ci][2]) break; u -= CLASSES[ci][2]; }
  const [cls, pt, qs] = CLASSES[ci];
  let w = pt / qs, kind = KIND_STAR, T, L, R, M, lc = 'V', absMag = null, young = false;
  if (cls === 'ms') {
    const a = Math.log(M_MIN), b = Math.log(M_MAX);
    M = Math.exp(a + (b - a) * rng.next());
    w *= (kroupaPDMF(M) / _Zms) * M * (b - a);
    ({ L, R, T } = msProps(M, rng)); young = M > 6;
  } else if (cls === 'subgiant') {
    M = rng.range(1.0, 2.0); T = rng.range(5000, 6600); L = rng.logRange(2, 14); lc = 'IV';
  } else if (cls === 'giant') {
    M = rng.range(0.9, 2.8); lc = 'III';
    if (rng.chance(0.5)) { L = rng.logRange(40, 75); T = rng.range(4550, 5050); }
    else { const lg = 1 + 2.4 * Math.pow(rng.next(), 1.6); L = Math.pow(10, lg); T = clamp(5100 - 1500 * (lg - 1) / 2.4 + rng.normal() * 120, 3200, 5300); }
  } else if (cls === 'brightgiant') {
    M = rng.range(4, 12); T = rng.logRange(3500, 20000); L = rng.logRange(800, 20000); lc = 'II'; young = true;
  } else if (cls === 'supergiant') {
    M = rng.range(10, 30); const r = rng.next();
    T = r < 0.5 ? rng.range(3400, 4300) : r < 0.8 ? rng.range(9000, 30000) : rng.range(5000, 8000);
    L = rng.logRange(2e4, 4e5); lc = rng.chance(0.4) ? 'Ia' : 'Ib'; young = true;
  } else if (cls === 'wd') {
    kind = KIND_WD; M = rng.range(0.5, 0.9); T = 4500 * Math.pow(30000 / 4500, Math.pow(rng.next(), 1.6)); R = rng.range(0.009, 0.015); L = R * R * Math.pow(T / 5772, 4); lc = 'D';
  } else if (cls === 'ns') {
    kind = KIND_NS; M = rng.range(1.2, 2.1); T = rng.logRange(3e5, 2e6); R = 12 / R_SUN_KM; L = R * R * Math.pow(T / 5772, 4); absMag = rng.range(19, 23); lc = 'NS';
  } else {
    kind = KIND_BH; M = rng.logRange(5, 25); T = 0; R = 2.953 * M / R_SUN_KM; L = 0; absMag = 99; lc = 'BH';
  }
  if (R == null) R = Math.sqrt(L) / Math.pow(T / 5772, 2);
  if (absMag == null) absMag = lumToAbsMagV(L, T);
  return { w, kind, T, L, R, M, lc, absMag, young };
}

/**
 * Levels: disjoint absolute-magnitude slices. cell = cell size (ly), R = load radius (ly) at normal density,
 * budget = max instances for the level (radius shrinks in dense regions to respect it).
 */
export const LEVELS = [
  { cell: 20, R: 55, mBright: 6.0, mFaint: Infinity, budget: 14000 },
  { cell: 60, R: 170, mBright: 3.5, mFaint: 6.0, budget: 30000 },
  { cell: 180, R: 520, mBright: 1.0, mFaint: 3.5, budget: 40000 },
  { cell: 540, R: 1650, mBright: -1.5, mFaint: 1.0, budget: 44000 },
  { cell: 1620, R: 5200, mBright: -4.0, mFaint: -1.5, budget: 40000 },
  { cell: 4860, R: 16000, mBright: -Infinity, mFaint: -4.0, budget: 24000 },
];

// Build per-level template tables (deterministic).
const POP = (() => {
  const rng = new RNG(0xC0FFEE);
  const N = 90000, buckets = LEVELS.map(() => []);
  let wTot = 0;
  for (let k = 0; k < N; k++) {
    const s = drawStar(rng); wTot += s.w;
    const lv = LEVELS.findIndex(l => s.absMag >= l.mBright && s.absMag < l.mFaint);
    buckets[lv >= 0 ? lv : 0].push(s);
  }
  return buckets.map((b, lv) => {
    let acc = 0; const cdf = new Float64Array(b.length);
    b.forEach((s, k) => { acc += s.w; cdf[k] = acc; });
    return { stars: b, cdf, total: acc, frac: acc / wTot, level: lv };
  });
})();
/** Number fraction of the stellar population in each level's magnitude slice. */
export const LEVEL_FRACTIONS = POP.map(p => p.frac);
export function populationSummary() {
  return POP.map((p, lv) => {
    const kinds = [0, 0, 0, 0]; let young = 0;
    p.stars.forEach((s, k) => { const w = s.w; kinds[s.kind] += w; if (s.young) young += w; });
    return { level: lv, frac: p.frac, samples: p.stars.length, kindFrac: kinds.map(v => v / p.total), youngFrac: young / p.total };
  });
}
function pickTemplate(lv, u) {
  const p = POP[lv], x = u * p.total; let lo = 0, hi = p.cdf.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (p.cdf[m] < x) lo = m + 1; else hi = m; }
  return p.stars[lo];
}

// ------------------------------------------------------------------ galaxy context
const _mwFrame = milkyWayFrame();
export const MW_CONTEXT = { id: 'gal/milky-way', params: MILKY_WAY, frame: _mwFrame };
/** {id, params, frame} for a world position; uses engine.galaxies.galaxyAt when available. */
export function galaxyContextAt(engine, worldLy) {
  const g = engine?.galaxies?.galaxyAt?.(worldLy);
  if (g && g.params && g.frame) return g;
  if (engine?.galaxies?.galaxyAt && g === null) {
    // outside every galaxy known to the galaxy module: still use MW model (density decays to ~0 far away)
  }
  return MW_CONTEXT;
}

function youngFactor(params, lx, ly, lz) {
  if (params.type === 'elliptical' || params.type === 'dwarf_sph') return 0.02;
  const R = Math.hypot(lx, ly), a = params.bulgeRadiusLy || params.radiusLy * 0.07;
  const thin = Math.exp(-Math.abs(lz) * (1 / 260 - 1 / (params.scaleHeightLy || 1000)));
  const arm = params.type === 'irregular' ? 0.8 : 0.12 + armFactor(params, lx, ly);
  return clamp(thin * arm * (1 - Math.exp(-((R / a) ** 2))), 0, 1);
}

export const MAX_CANDIDATES = 3200;
const SUN_REJECT_MAG = 8.5;

/**
 * Generate a cell. Returns { key, level, cx, cy, cz, galaxyId, origin:[x,y,z] (f32-exact world ly), n,
 *   local: Float32Array(n*3) (ly from origin), absMag, teff, radius, mass, lum: Float32Array(n), kind: Uint8Array, cand: Int32Array, lc: [] }
 */
export function generateCell(gal, level, cx, cy, cz) {
  const job = beginCell(gal, level, cx, cy, cz);
  stepCell(job, Infinity);
  return finishCell(job);
}

/** Resumable cell generation (time-slicing): beginCell -> stepCell(job, deadlineMs) until true -> finishCell. */
export function beginCell(gal, level, cx, cy, cz) {
  const L = LEVELS[level], C = L.cell, params = gal.params, frame = gal.frame;
  const gh = hashString(gal.id);
  const ox = Math.fround((cx + 0.5) * C), oy = Math.fround((cy + 0.5) * C), oz = Math.fround((cz + 0.5) * C);
  // density bound: corners, centre, the point of the box closest to the galaxy centre, and closest to the disk plane
  const p = [0, 0, 0], loc = [0, 0, 0];
  let rmax = 0;
  const probe = (x, y, z) => { p[0] = x; p[1] = y; p[2] = z; frame.worldToLocal(p, loc); const d = densityAt(params, loc[0], loc[1], loc[2]); if (d > rmax) rmax = d; };
  const h = C / 2;
  probe(ox, oy, oz);
  for (let k = 0; k < 8; k++) probe(ox + (k & 1 ? h : -h), oy + (k & 2 ? h : -h), oz + (k & 4 ? h : -h));
  const gc = frame.center; probe(clamp(gc[0], ox - h, ox + h), clamp(gc[1], oy - h, oy + h), clamp(gc[2], oz - h, oz + h));
  { p[0] = ox; p[1] = oy; p[2] = oz; frame.worldToLocal(p, loc); const n = frame.n; const t = clamp(-loc[2], -h * 1.7, h * 1.7); probe(clamp(ox + n[0] * t, ox - h, ox + h), clamp(oy + n[1] * t, oy - h, oy + h), clamp(oz + n[2] * t, oz - h, oz + h)); }
  rmax *= 1.25;
  const crng = new RNG(hashInts(gh, level, cx, cy, cz, 0x63656c6c));
  const lambda = rmax * C * C * C * POP[level].frac;
  const N = Math.min(crng.poisson(lambda), Math.max(MAX_CANDIDATES, Math.floor(L.budget / 5)));
  return { gal, gh, level, cx, cy, cz, ox, oy, oz, rmax, lambda, N, i: 0, tmp: [] };
}
export function stepCell(job, deadline) {
  const { gal, gh, level, cx, cy, cz, ox, oy, oz, rmax, N, tmp } = job;
  while (job.i < N) {
    const s = candidate(gal, gh, level, cx, cy, cz, job.i, ox, oy, oz, rmax);
    if (s) tmp.push(s);
    job.i++;
    if ((job.i & 127) === 0 && performance.now() > deadline) return job.i >= N;
  }
  return true;
}
export function finishCell(job) {
  const { tmp, gh, level, cx, cy, cz } = job;
  const n = tmp.length;
  const cell = {
    key: cellKey(gh, level, cx, cy, cz), level, cx, cy, cz, galaxyId: job.gal.id, origin: [job.ox, job.oy, job.oz], n, lambda: job.lambda,
    local: new Float32Array(n * 3), absMag: new Float32Array(n), teff: new Float32Array(n), radius: new Float32Array(n),
    mass: new Float32Array(n), lum: new Float32Array(n), kind: new Uint8Array(n), cand: new Int32Array(n), lc: new Array(n),
  };
  for (let j = 0; j < n; j++) {
    const s = tmp[j];
    cell.local[j * 3] = s.x; cell.local[j * 3 + 1] = s.y; cell.local[j * 3 + 2] = s.z;
    cell.absMag[j] = s.absMag; cell.teff[j] = s.T; cell.radius[j] = s.R; cell.mass[j] = s.M; cell.lum[j] = s.L; cell.kind[j] = s.kind; cell.cand[j] = s.i; cell.lc[j] = s.lc;
  }
  return cell;
}
export function cellKey(gh, level, cx, cy, cz) { return `${gh}:${level}:${cx},${cy},${cz}`; }

const _p = [0, 0, 0], _l = [0, 0, 0];
function candidate(gal, gh, level, cx, cy, cz, i, ox, oy, oz, rmax) {
  const C = LEVELS[level].cell;
  const r = new RNG(hashInts(gh, level, cx, cy, cz, i));
  const x = (r.next() - 0.5) * C, y = (r.next() - 0.5) * C, z = (r.next() - 0.5) * C;
  const accept = r.next(), tu = r.next(), j1 = r.next(), j2 = r.next();
  _p[0] = ox + x; _p[1] = oy + y; _p[2] = oz + z;
  gal.frame.worldToLocal(_p, _l);
  let dens = densityAt(gal.params, _l[0], _l[1], _l[2]);
  if (accept * rmax >= dens) return null;
  const t = pickTemplate(level, tu);
  if (t.young && accept * rmax >= dens * youngFactor(gal.params, _l[0], _l[1], _l[2])) return null;
  const lv = LEVELS[level];
  let absMag = t.absMag, T = t.T, L = t.L, R = t.R;
  if (t.kind !== KIND_BH && t.kind !== KIND_NS) {
    const dm = (j1 - 0.5) * 0.3;
    absMag = clamp(absMag + dm, lv.mBright === -Infinity ? -12 : lv.mBright, lv.mFaint === Infinity ? 30 : lv.mFaint - 1e-3);
    const fl = Math.pow(10, -0.4 * (absMag - t.absMag));
    T = t.T * (1 + (j2 - 0.5) * 0.05); L = t.L * fl; R = Math.sqrt(L) / Math.pow(T / 5772, 2);
  }
  // avoid duplicating catalogue stars: reject stars that would be brighter than ~8.5 mag from the Sun
  const dSun = Math.hypot(_p[0], _p[1], _p[2]);
  if (t.kind !== KIND_BH && absMag + 5 * LOG10(Math.max(dSun, 1e-6) / LY_PER_PC) - 5 < SUN_REJECT_MAG) return null;
  return { i, x, y, z, absMag, T, L, R, M: t.M, kind: t.kind, lc: t.lc };
}

/** Linear-RGB colour (vivid) for a star of temperature T, written into out[0..2]. Shared with the catalogue. */
export function starColor(T, out = [1, 1, 1]) {
  if (!(T > 0)) { out[0] = out[1] = out[2] = 0; return out; }
  teffToRGB(T, out);
  // sRGB -> linear
  for (let k = 0; k < 3; k++) out[k] = Math.pow(out[k], 1.9);
  // saturation boost around luminance (strong for red dwarfs and hot O/B stars, gentle for solar types)
  const lum = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
  const sat = T < 3700 ? 1.35 : T < 5400 ? 1.0 : T < 9000 ? 1.1 : 1.5;
  for (let k = 0; k < 3; k++) out[k] = Math.max(0, lum + (out[k] - lum) * sat);
  if (T < 3600) { out[1] *= 0.92; out[2] *= 0.7; }      // ember red dwarfs
  if (T > 12000) { out[0] *= 0.85; }                    // ice-blue O/B
  const m = Math.max(out[0], out[1], out[2]) || 1;
  for (let k = 0; k < 3; k++) out[k] /= m;
  return out;
}
const hex2 = v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0');
export function starColorHex(T) { const c = starColor(T); return '#' + hex2(Math.pow(c[0], 1 / 2.2)) + hex2(Math.pow(c[1], 1 / 2.2)) + hex2(Math.pow(c[2], 1 / 2.2)); }

// ------------------------------------------------------------------ bodies
const fmt = (x, d = 2) => (+x.toFixed(d)).toLocaleString('en-US');
const fmtSci = x => (x >= 1e4 || x < 1e-2) ? x.toExponential(2) : fmt(x, x < 1 ? 3 : 2);
export function procStarId(galaxyId, level, cx, cy, cz, i) { return `proc/${galaxyId}/${level}/${cx}_${cy}_${cz}/${i}`; }
export function parseProcStarId(id) {
  if (!id || !id.startsWith('proc/')) return null;
  const parts = id.split('/'); if (parts.length < 5) return null;
  const i = +parts.at(-1), cell = parts.at(-2).split('_').map(Number), level = +parts.at(-3);
  const galaxyId = parts.slice(1, -3).join('/');
  if (!Number.isFinite(i) || cell.length !== 3 || cell.some(v => !Number.isFinite(v)) || !(level >= 0 && level < LEVELS.length)) return null;
  return { galaxyId, level, cx: cell[0], cy: cell[1], cz: cell[2], i };
}

const CLASS_DESC = { O: 'blue', B: 'blue-white', A: 'white', F: 'yellow-white', G: 'yellow', K: 'orange', M: 'red' };
const LC_DESC = { V: 'main-sequence star', IV: 'subgiant', III: 'giant', II: 'bright giant', Ia: 'supergiant', Ib: 'supergiant' };

/** Body for star j of a generated cell. */
export function procStarBody(cell, j, gal) {
  const i = cell.cand[j], id = procStarId(cell.galaxyId, cell.level, cell.cx, cell.cy, cell.cz, i);
  const gh = hashString(cell.galaxyId);
  const seed = hashInts(gh, cell.level, cell.cx, cell.cy, cell.cz, i, 0x5354);
  const kindCode = cell.kind[j], kind = KIND_NAMES[kindCode];
  const T = cell.teff[j], R = cell.radius[j], M = cell.mass[j], L = cell.lum[j], absMag = cell.absMag[j], lc = cell.lc[j];
  const nm = procStarName(seed, kind);
  const x = cell.origin[0] + cell.local[j * 3], y = cell.origin[1] + cell.local[j * 3 + 1], z = cell.origin[2] + cell.local[j * 3 + 2];
  const upos = UPos.ly(x, y, z);
  const spect = spectralType(T, lc);
  const dSun = Math.hypot(x, y, z);
  const facts = [];
  let description;
  if (kind === 'black_hole') {
    facts.push(['Type', 'Stellar-mass black hole'], ['Mass', `${fmt(M, 1)} M☉`], ['Event horizon radius', `${fmt(2.953 * M, 1)} km`]);
    description = `${nm.name} is an isolated stellar-mass black hole of about ${fmt(M, 1)} solar masses, the collapsed core of a massive star. Procedurally generated.`;
  } else if (kind === 'neutron_star') {
    facts.push(['Type', 'Neutron star (pulsar)'], ['Mass', `${fmt(M, 2)} M☉`], ['Radius', '≈12 km'], ['Surface temperature', `${fmt(T / 1e6, 2)} million K`]);
    description = `${nm.name} is a neutron star: a city-sized remnant of a supernova, denser than an atomic nucleus. Procedurally generated.`;
  } else {
    const cls = spect[0];
    const what = kind === 'white_dwarf' ? 'white dwarf' : `${CLASS_DESC[cls] || ''} ${LC_DESC[lc] || 'star'}`.trim();
    description = `${nm.proper ? `${nm.name} (${nm.designation})` : nm.name} is ${/^[aeiou]/.test(what) ? 'an' : 'a'} ${what} of spectral type ${spect}, about ${fmtSci(L)} times as luminous as the Sun. Procedurally generated.`;
    facts.push(['Spectral class', spect], ['Temperature', `${Math.round(T).toLocaleString('en-US')} K`], ['Radius', `${fmtSci(R)} R☉`], ['Luminosity', `${fmtSci(L)} L☉`], ['Mass', `${fmt(M, 2)} M☉ (est.)`], ['Absolute magnitude', fmt(absMag, 2)]);
  }
  facts.push(['Distance from Sun', dSun < 1e5 ? `${fmt(dSun, 1)} ly` : `${(dSun / 1e6).toFixed(3)} Mly`]);
  if (nm.proper) facts.push(['Designation', nm.designation]);
  facts.push(['Galaxy', gal?.name || (cell.galaxyId === 'gal/milky-way' ? 'Milky Way' : cell.galaxyId)]);
  const radiusKm = kind === 'black_hole' ? 2.953 * M : R * R_SUN_KM;
  return makeBody({
    id, name: nm.name, kind, upos, radiusKm, real: false, wiki: null, description, facts,
    color: kind === 'black_hole' ? '#ffb060' : starColorHex(T || 5000), labelPriority: 3, seed,
    star: kind === 'black_hole' ? null : { teffK: T, radiusSun: R, lumSun: L, massSun: M, spect, absMag, ci: teffToBV(T || 5000), exoplanets: [] },
    data: { proc: true, galaxyId: cell.galaxyId, level: cell.level, massSun: M, designation: nm.designation, subtitle: `${kind === 'star' ? 'Star' : kind.replace('_', ' ')} · ${spect} (procedural)` },
  });
}

/** Regenerate a procedural star from its id. gal = {id, params, frame}. */
export function resolveProcStar(id, gal) {
  const p = parseProcStarId(id); if (!p || !gal || gal.id !== p.galaxyId) return null;
  const cell = generateCell(gal, p.level, p.cx, p.cy, p.cz);
  for (let j = 0; j < cell.n; j++) if (cell.cand[j] === p.i) return procStarBody(cell, j, gal);
  return null;
}

// ------------------------------------------------------------------ cell manager / instance slots
export const BLOCK = 32;
const SHELL_DIRS = (() => { const d = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]; const k = 1 / Math.sqrt(3); for (let i = 0; i < 8; i++) d.push([i & 1 ? k : -k, i & 2 ? k : -k, i & 4 ? k : -k]); return d; })();
const HIDDEN_MAG = 99;

/**
 * Manages procedural cells around the camera and writes their stars into instance arrays:
 *   pos  (vec4: local xyz ly from cell origin, absMag)
 *   orig (vec4: cell origin world ly (f32 exact), level)
 *   col  (vec4: linear rgb, kind code)
 * onRange(start, count) is called for each instance range that must be re-uploaded.
 */
export class ProcStarField {
  constructor({ capacity = 200000, budgetMs = 3, onRange = () => {} } = {}) {
    this.capacity = Math.floor(capacity / BLOCK) * BLOCK;
    this.pos = new Float32Array(this.capacity * 4);
    this.orig = new Float32Array(this.capacity * 4);
    this.col = new Float32Array(this.capacity * 4);
    for (let k = 0; k < this.capacity; k++) this.pos[k * 4 + 3] = HIDDEN_MAG;
    const nb = this.capacity / BLOCK;
    this.freeBlocks = []; for (let b = nb - 1; b >= 0; b--) this.freeBlocks.push(b);
    this.usedTop = 0;           // highest used block + 1 (sprite.count = usedTop*BLOCK)
    this.cells = new Map();     // key -> cell (with .blocks)
    this.queue = [];            // [{level, cx, cy, cz, key, pri}]
    this.queued = new Set();
    this.budgetMs = budgetMs;
    this.onRange = onRange;
    this.gal = null; this.galHash = 0;
    this.levelR = LEVELS.map(l => l.R);
    this.levelCount = LEVELS.map(() => 0);
    this._camCell = LEVELS.map(() => [NaN, NaN, NaN]);
    this.stats = { cells: 0, stars: 0, queued: 0, genMs: 0 };
    this.enabled = true;
  }

  /** Effective load radius for each level given the stellar density at the camera. */
  /** Mean stellar density inside a sphere around the camera (shell sampling along 14 directions). */
  _meanDensity(camLy, R) {
    const g = this.gal, p = [0, 0, 0], loc = [0, 0, 0];
    let sum = 0, wsum = 0;
    for (let s = 0; s < 4; s++) {
      const r = R * (s + 0.5) / 4, w = (s + 0.5) ** 2;
      for (const d of SHELL_DIRS) {
        p[0] = camLy.x + d[0] * r; p[1] = camLy.y + d[1] * r; p[2] = camLy.z + d[2] * r;
        g.frame.worldToLocal(p, loc); sum += w * densityAt(g.params, loc[0], loc[1], loc[2]); wsum += w;
      }
    }
    return sum / wsum;
  }

  /**
   * Load radius per level. After a jump (or first frame) it is estimated from the mean density; afterwards a
   * feedback loop on the actual loaded count keeps each level near its budget.
   */
  _updateRadii(camLy, jumped) {
    let changed = false;
    const pending = LEVELS.map(() => 0);
    for (const q of this.queue) pending[q.lv]++;
    LEVELS.forEach((L, lv) => {
      let R = this.levelR[lv];
      if (jumped) {
        R = L.R;
        for (let it = 0; it < 6; it++) {
          const Re = R + 0.6 * L.cell;
          const expected = this._meanDensity(camLy, Re) * POP[lv].frac * (4 / 3) * Math.PI * Re ** 3;
          if (expected <= L.budget) break;
          R *= Math.max(0.35, Math.cbrt(L.budget / expected));
        }
      } else {
        if (pending[lv]) return;
        const ratio = this.levelCount[lv] / L.budget;
        if (ratio > 1.02) R *= Math.max(0.7, Math.cbrt(0.92 / ratio));
        else if (ratio < 0.5 && R < L.R) R *= Math.min(1.3, Math.cbrt(0.8 / Math.max(ratio, 0.05)));
        else return;
      }
      R = clamp(R, L.cell * 0.5, L.R);
      if (Math.abs(R - this.levelR[lv]) > 1e-3 * R) { this.levelR[lv] = R; changed = true; }
    });
    return changed;
  }

  update(camLy, gal) {
    if (!this.enabled) return;
    const t0 = performance.now();
    if (!this.gal || this.gal.id !== gal.id) { this.gal = gal; this.galHash = hashString(gal.id); this._camCell.forEach(c => c[0] = NaN); }
    this._frame = (this._frame || 0) + 1;
    const lj = this._lastJump;
    // a "jump" = large displacement in one frame or galaxy change
    let radiiChanged = false;
    if (!lj || lj[4] !== gal.id || Math.hypot(camLy.x - lj[0], camLy.y - lj[1], camLy.z - lj[2]) > Math.max(300, this.levelR[0] * 4)) radiiChanged = this._updateRadii(camLy, true) || true;
    else if (this._frame % 20 === 0) radiiChanged = this._updateRadii(camLy, false);
    this._lastJump = [camLy.x, camLy.y, camLy.z, this._frame, gal.id];
    // desired set per level (recomputed when the camera changes cell)
    let anyChanged = false;
    for (let lv = 0; lv < LEVELS.length; lv++) {
      const C = LEVELS[lv].cell;
      const ccx = Math.floor(camLy.x / C), ccy = Math.floor(camLy.y / C), ccz = Math.floor(camLy.z / C);
      const cc = this._camCell[lv];
      if (!radiiChanged && cc[0] === ccx && cc[1] === ccy && cc[2] === ccz) continue;
      cc[0] = ccx; cc[1] = ccy; cc[2] = ccz; anyChanged = true;
      const R = this.levelR[lv], n = Math.ceil(R / C) + 1;
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (let k = -n; k <= n; k++) {
        const cx = ccx + i, cy = ccy + j, cz = ccz + k;
        const d = this._boxDist(camLy, lv, cx, cy, cz);
        if (d > R) continue;
        const key = cellKey(this.galHash, lv, cx, cy, cz);
        if (this.cells.has(key) || this.queued.has(key)) continue;
        this.queued.add(key); this.queue.push({ lv, cx, cy, cz, key, gal });
      }
    }
    if (anyChanged) {
      // evict cells that are out of range (hysteresis) or belong to another galaxy
      for (const [key, c] of this.cells) {
        if (c.galaxyId !== gal.id || this._boxDist(camLy, c.level, c.cx, c.cy, c.cz) > this.levelR[c.level] * 1.15 + LEVELS[c.level].cell * 0.25) this._evict(key, c);
      }
      // drop stale queue entries and sort by priority (relative distance)
      this.queue = this.queue.filter(q => {
        const keep = q.gal.id === gal.id && this._boxDist(camLy, q.lv, q.cx, q.cy, q.cz) <= this.levelR[q.lv];
        if (!keep) this.queued.delete(q.key); return keep;
      });
      for (const q of this.queue) q.pri = this._boxDist(camLy, q.lv, q.cx, q.cy, q.cz) / this.levelR[q.lv] - (q.lv === 0 ? 0.3 : 0);
      this.queue.sort((a, b) => b.pri - a.pri); // pop from the end = nearest first
    }
    // time-sliced generation (a big cell may span several frames)
    const deadline = t0 + this.budgetMs;
    while ((this.job || this.queue.length) && performance.now() < deadline) {
      if (!this.job) { const q = this.queue.pop(); this.queued.delete(q.key); this.job = beginCell(q.gal, q.lv, q.cx, q.cy, q.cz); this.job.q = q; }
      const job = this.job;
      if (job.gal.id !== gal.id) { this.job = null; continue; }
      if (!stepCell(job, deadline)) break;
      this.job = null;
      const cell = finishCell(job);
      if (!this._place(cell)) { // out of slots: evict the farthest-relative cell and retry once
        const far = this._farthestCell(camLy);
        const pri = this._boxDist(camLy, cell.level, cell.cx, cell.cy, cell.cz) / this.levelR[cell.level];
        if (far && far.rel > pri + 0.05) { this._evict(far.key, far.cell); if (!this._place(cell)) continue; }
        else continue;
      }
      this.cells.set(cell.key, cell);
    }
    this.stats.cells = this.cells.size; this.stats.queued = this.queue.length; this.stats.genMs = performance.now() - t0;
  }

  _boxDist(camLy, lv, cx, cy, cz) {
    const C = LEVELS[lv].cell;
    const dx = Math.max(cx * C - camLy.x, 0, camLy.x - (cx + 1) * C);
    const dy = Math.max(cy * C - camLy.y, 0, camLy.y - (cy + 1) * C);
    const dz = Math.max(cz * C - camLy.z, 0, camLy.z - (cz + 1) * C);
    return Math.hypot(dx, dy, dz);
  }
  _farthestCell(camLy) {
    let best = null;
    for (const [key, c] of this.cells) { const rel = this._boxDist(camLy, c.level, c.cx, c.cy, c.cz) / this.levelR[c.level]; if (!best || rel > best.rel) best = { key, cell: c, rel }; }
    return best;
  }

  _place(cell) {
    const nb = Math.ceil(cell.n / BLOCK);
    if (nb > this.freeBlocks.length) return false;
    cell.blocks = [];
    for (let b = 0; b < nb; b++) { const blk = this.freeBlocks.pop(); cell.blocks.push(blk); if (blk + 1 > this.usedTop) this.usedTop = blk + 1; }
    const c = [0, 0, 0];
    for (let b = 0; b < nb; b++) {
      const base = cell.blocks[b] * BLOCK;
      for (let s = 0; s < BLOCK; s++) {
        const j = b * BLOCK + s, o = (base + s) * 4;
        if (j < cell.n) {
          this.pos[o] = cell.local[j * 3]; this.pos[o + 1] = cell.local[j * 3 + 1]; this.pos[o + 2] = cell.local[j * 3 + 2];
          this.pos[o + 3] = cell.kind[j] === KIND_BH ? HIDDEN_MAG : cell.absMag[j];
          this.orig[o] = cell.origin[0]; this.orig[o + 1] = cell.origin[1]; this.orig[o + 2] = cell.origin[2]; this.orig[o + 3] = cell.level;
          starColor(cell.teff[j], c);
          this.col[o] = c[0]; this.col[o + 1] = c[1]; this.col[o + 2] = c[2]; this.col[o + 3] = cell.kind[j];
        } else { this.pos[o + 3] = HIDDEN_MAG; }
      }
      this.onRange(base, BLOCK, true);
    }
    this.stats.stars += cell.n; this.levelCount[cell.level] += cell.n;
    return true;
  }

  _evict(key, cell) {
    for (const blk of cell.blocks || []) {
      const base = blk * BLOCK;
      for (let s = 0; s < BLOCK; s++) this.pos[(base + s) * 4 + 3] = HIDDEN_MAG;
      this.onRange(base, BLOCK, false);
      this.freeBlocks.push(blk);
    }
    this.stats.stars -= cell.n; this.levelCount[cell.level] -= cell.n;
    this.cells.delete(key);
    // shrink usedTop lazily
    if (this.cells.size === 0) this.usedTop = 0;
  }

  clear() { for (const [key, c] of [...this.cells]) this._evict(key, c); this.queue.length = 0; this.queued.clear(); this.job = null; this._camCell.forEach(c => c[0] = NaN); }

  /** Iterate loaded stars: fn(cell, j, worldX, worldY, worldZ). Stops if fn returns true. */
  forEachStar(fn, levelMax = LEVELS.length - 1) {
    for (const c of this.cells.values()) {
      if (c.level > levelMax) continue;
      const o = c.origin, l = c.local;
      for (let j = 0; j < c.n; j++) if (fn(c, j, o[0] + l[j * 3], o[1] + l[j * 3 + 1], o[2] + l[j * 3 + 2])) return;
    }
  }
}
