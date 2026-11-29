// Shared analytic galaxy model: used by the galaxy renderer (particles) AND the procedural star generator.
// Local galaxy frame (light-years): x,y in the disk plane, z along the disk normal, origin = galaxy centre.
import { GALACTIC_NORTH, galacticXYZToWorld } from '../core/frames.js';
import { RNG } from './rng.js';

/**
 * params: {
 *   type: 'spiral'|'barred'|'lenticular'|'elliptical'|'irregular'|'dwarf_sph',
 *   radiusLy, scaleLengthLy, scaleHeightLy, bulgeRadiusLy, bulgeFrac (0..1),
 *   arms, pitchDeg, armWidth (0..1 fraction of arm spacing), barLengthLy, barAngleDeg,
 *   ellipticity (elliptical 0..0.7), seed,
 *   localDensity: normalisation in stars per ly^3 (MW: 0.004 => density at the Sun ~0.004)
 * }
 */
export const MILKY_WAY = {
  type: 'barred', radiusLy: 52000, scaleLengthLy: 8500, scaleHeightLy: 1000, bulgeRadiusLy: 3500,
  bulgeFrac: 0.18, arms: 4, pitchDeg: 12.5, armWidth: 0.38, barLengthLy: 15000, barAngleDeg: 27,
  ellipticity: 0, seed: 1, localDensity: 0.004,
};

// MW local frame = galactic cartesian frame centred on the Galactic Centre
// (x: Sun->GC direction, z: north galactic pole). The Sun sits at:
export const SUN_IN_MW_LOCAL = [-26670, 0, 65];

/** Convert Milky Way local coords (ly) to world (ly, Sun at origin). */
export function mwLocalToWorld(x, y, z, out = [0, 0, 0]) {
  return galacticXYZToWorld(x - SUN_IN_MW_LOCAL[0], y - SUN_IN_MW_LOCAL[1], z - SUN_IN_MW_LOCAL[2], out);
}

/** Generic orthonormal frame for any galaxy given world centre, world normal and a world in-plane major axis. */
export function makeGalaxyFrame(center, normal, major) {
  const n = normalize(normal);
  let u = sub(major, scale(n, dot(major, n))); if (len(u) < 1e-6) u = perp(n); u = normalize(u);
  const v = cross(n, u);
  return {
    center, u, v, n,
    localToWorld(x, y, z, out = [0, 0, 0]) { for (let k = 0; k < 3; k++) out[k] = center[k] + u[k] * x + v[k] * y + n[k] * z; return out; },
    worldToLocal(p, out = [0, 0, 0]) { const d = [p[0] - center[0], p[1] - center[1], p[2] - center[2]]; out[0] = dot(d, u); out[1] = dot(d, v); out[2] = dot(d, n); return out; },
  };
}

/** Milky Way frame in world ly. */
export function milkyWayFrame() {
  const o = mwLocalToWorld(0, 0, 0), gx = mwLocalToWorld(1, 0, 0);
  return makeGalaxyFrame(o, GALACTIC_NORTH, [gx[0] - o[0], gx[1] - o[1], gx[2] - o[2]]);
}

/** Galaxy frame from sky orientation: centre world ly, inclination (0 = face-on) & position angle (deg, N through E). */
export function frameFromSky(centerWorld, inclinationDeg, positionAngleDeg, raDeg, decDeg, raDecToWorldFn) {
  // line of sight from Sun to galaxy
  const los = normalize(centerWorld);
  // local sky basis at (ra,dec): north and east directions in world
  const p0 = raDecToWorldFn(raDeg, decDeg, 1), pn = raDecToWorldFn(raDeg, decDeg + 0.01, 1), pe = raDecToWorldFn(raDeg + 0.01 / Math.max(0.05, Math.cos(decDeg * Math.PI / 180)), decDeg, 1);
  const north = normalize(sub(pn, p0)), east = normalize(sub(pe, p0));
  const pa = positionAngleDeg * Math.PI / 180, inc = inclinationDeg * Math.PI / 180;
  const major = add(scale(north, Math.cos(pa)), scale(east, Math.sin(pa)));
  const minorSky = cross(los, major);
  // normal: tilt from line of sight about the major axis by inclination
  const normal = add(scale(los, -Math.cos(inc)), scale(minorSky, Math.sin(inc)));
  return makeGalaxyFrame(centerWorld, normal, major);
}

/** Spiral arm strength 0..1 at local (x,y). */
export function armFactor(p, x, y) {
  if (!p.arms) return 0;
  const r = Math.hypot(x, y) + 1; let th = Math.atan2(y, x);
  if (p.type === 'barred') th -= (p.barAngleDeg || 0) * Math.PI / 180;
  const b = Math.tan((p.pitchDeg || 12) * Math.PI / 180);
  const r0 = p.type === 'barred' ? (p.barLengthLy || p.radiusLy * 0.25) * 0.5 : p.radiusLy * 0.08;
  const phase = th - Math.log(r / r0) / b;
  let f = ((phase * p.arms) / (2 * Math.PI)) % 1; if (f < 0) f += 1;
  const d = Math.min(f, 1 - f); // 0..0.5
  const w = (p.armWidth || 0.35) * 0.5;
  return Math.exp(-(d * d) / (w * w));
}

const _irrCache = new Map();
function irrClumps(p) {
  const key = (p.seed || 7) + ':' + p.radiusLy;
  let cs = _irrCache.get(key);
  if (!cs) {
    const r2 = new RNG(p.seed || 7); cs = [];
    for (let i = 0; i < 6; i++) cs.push([r2.normal() * p.radiusLy * 0.35, r2.normal() * p.radiusLy * 0.35, r2.normal() * p.radiusLy * 0.1, p.radiusLy * r2.range(0.15, 0.35)]);
    _irrCache.set(key, cs);
  }
  return cs;
}

/** Stellar density (stars / ly^3) at local coords. */
export function densityAt(p, x, y, z) {
  const R = Math.hypot(x, y), r = Math.hypot(R, z);
  const k = p.localDensity ?? 0.004;
  if (p.type === 'elliptical' || p.type === 'dwarf_sph') {
    const q = 1 - (p.ellipticity || 0);
    const m = Math.hypot(x, y, z / q);
    const a = p.radiusLy * 0.12;
    return k * 40 * (a / (m + a * 0.05)) / Math.pow(1 + m / a, 3);
  }
  if (p.type === 'irregular') {
    let s = 0;
    for (const c of irrClumps(p)) s += Math.exp(-((x - c[0]) ** 2 + (y - c[1]) ** 2 + ((z - c[2]) * 3) ** 2) / (c[3] * c[3]));
    return k * 2 * s;
  }
  const h = p.scaleLengthLy || p.radiusLy / 6, hz = p.scaleHeightLy || 1000;
  const edge = R > p.radiusLy ? Math.exp(-(R - p.radiusLy) / (h * 0.3)) : 1;
  let disk = Math.exp(-(R - 26670) / h) * Math.exp(-Math.abs(z) / hz) * edge; // =1 at the solar circle for the MW
  if (p.type !== 'lenticular') disk *= 0.35 + 1.3 * armFactor(p, x, y);
  const a = p.bulgeRadiusLy || p.radiusLy * 0.07;
  const bulge = (p.bulgeFrac || 0.15) * 4000 * (a / (r + a * 0.02)) / Math.pow(1 + r / a, 3);
  let bar = 0;
  if (p.type === 'barred') {
    const ang = (p.barAngleDeg || 0) * Math.PI / 180, c = Math.cos(ang), s = Math.sin(ang);
    const bx = x * c + y * s, by = -x * s + y * c, L = (p.barLengthLy || p.radiusLy * 0.3) / 2;
    bar = 60 * Math.exp(-((bx / L) ** 2 + (by / (L * 0.3)) ** 2 + (z / (hz * 1.2)) ** 2) * 2);
  }
  const halo = 0.002 * Math.pow(1 + r / 10000, -3.5);
  return k * (disk + bulge + bar + halo);
}

/**
 * Random point drawn from the galaxy's light distribution.
 * Returns [x, y, z, pop] in local ly; pop: 0 = old disk, 1 = young arm (blue/HII), 2 = bulge/halo (old, red).
 */
export function sampleGalaxyPoint(p, rng, out = [0, 0, 0, 0]) {
  const R0 = p.radiusLy;
  if (p.type === 'elliptical' || p.type === 'dwarf_sph') {
    const q = 1 - (p.ellipticity || 0), a = R0 * 0.12;
    const su = Math.sqrt(rng.next()); const m = Math.min(a * su / (1 - su + 1e-3), R0 * 1.3);
    const v = rng.unitVector(); out[0] = v[0] * m; out[1] = v[1] * m; out[2] = v[2] * m * q; out[3] = 2; return out;
  }
  if (p.type === 'irregular') {
    const cs = irrClumps(p); const c = cs[Math.floor(rng.next() * cs.length)];
    out[0] = c[0] + rng.normal() * c[3] * 0.7; out[1] = c[1] + rng.normal() * c[3] * 0.7; out[2] = c[2] + rng.normal() * c[3] * 0.2; out[3] = rng.chance(0.4) ? 1 : 0; return out;
  }
  const h = p.scaleLengthLy || R0 / 6, hz = p.scaleHeightLy || 1000;
  const roll = rng.next(), bf = p.bulgeFrac || 0.15;
  if (roll < bf) {
    const a = p.bulgeRadiusLy || R0 * 0.07; const su = Math.sqrt(rng.next()); const m = Math.min(a * su / (1 - su + 1e-3), R0 * 0.5);
    const v = rng.unitVector(); out[0] = v[0] * m; out[1] = v[1] * m; out[2] = v[2] * m * 0.6; out[3] = 2; return out;
  }
  if (p.type === 'barred' && roll < bf + 0.08) {
    const L = (p.barLengthLy || R0 * 0.3) / 2, ang = (p.barAngleDeg || 0) * Math.PI / 180;
    const bx = rng.normal() * L * 0.5, by = rng.normal() * L * 0.15, bz = rng.normal() * hz * 0.8;
    out[0] = bx * Math.cos(ang) - by * Math.sin(ang); out[1] = bx * Math.sin(ang) + by * Math.cos(ang); out[2] = bz; out[3] = 2; return out;
  }
  for (let tries = 0; tries < 12; tries++) {
    const R = -h * Math.log(Math.max(1e-9, rng.next() * rng.next()));
    if (R > R0 * 1.15) continue;
    const th = rng.range(0, Math.PI * 2);
    const x = R * Math.cos(th), y = R * Math.sin(th);
    const af = p.type === 'lenticular' ? 0 : armFactor(p, x, y);
    if (p.type !== 'lenticular' && rng.next() > 0.25 + 0.75 * af && tries < 11) continue;
    const young = af > 0.55 && rng.chance(0.55);
    out[0] = x; out[1] = y; out[2] = (rng.next() < 0.5 ? -1 : 1) * -Math.log(Math.max(1e-9, rng.next())) * hz * (young ? 0.35 : 1); out[3] = young ? 1 : 0;
    return out;
  }
  out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 2; return out;
}

function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function len(a) { return Math.hypot(a[0], a[1], a[2]); }
function scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function normalize(a) { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function perp(n) { return Math.abs(n[0]) < 0.9 ? normalize(cross(n, [1, 0, 0])) : normalize(cross(n, [0, 1, 0])); }
