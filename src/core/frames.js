// Pure astronomy/unit helpers. NO imports, so this file also runs in Node build scripts.
//
// WORLD FRAME (three.js scene axes) = ecliptic J2000, Y-up:
//   world.x =  ecliptic X (towards vernal equinox)
//   world.y =  ecliptic north pole
//   world.z = -ecliptic Y
// The Sun is at the universe origin.

export const DEG = Math.PI / 180;
export const KM_PER_AU = 149597870.7;
export const KM_PER_LY = 9460730472580.8;
export const KM_PER_PC = 30856775814913.673;
export const LY_PER_PC = KM_PER_PC / KM_PER_LY; // 3.26156
export const AU_PER_LY = KM_PER_LY / KM_PER_AU; // 63241
export const R_SUN_KM = 695700;
export const M_SUN_KG = 1.98847e30;
export const L_SUN_W = 3.828e26;
export const R_EARTH_KM = 6371.0;
export const M_EARTH_KG = 5.9722e24;
export const R_JUPITER_KM = 69911;
export const M_JUPITER_KG = 1.89813e27;
export const G = 6.674e-11;
export const C_KMS = 299792.458;
export const OBLIQUITY = 23.4392911 * DEG;
export const J2000 = 2451545.0;

const COS_E = Math.cos(OBLIQUITY), SIN_E = Math.sin(OBLIQUITY);

export function eclipticToWorld(x, y, z, out = [0, 0, 0]) {
  out[0] = x; out[1] = z; out[2] = -y; return out;
}

export function equatorialToEcliptic(x, y, z, out = [0, 0, 0]) {
  const ye = COS_E * y + SIN_E * z;
  const ze = -SIN_E * y + COS_E * z;
  out[0] = x; out[1] = ye; out[2] = ze; return out;
}

/** Equatorial J2000 cartesian (x to RA 0h, z to north celestial pole) -> world. */
export function equatorialToWorld(x, y, z, out = [0, 0, 0]) {
  equatorialToEcliptic(x, y, z, out);
  return eclipticToWorld(out[0], out[1], out[2], out);
}

/** RA/Dec in degrees, distance in any unit -> world cartesian in that unit. */
export function raDecToWorld(raDeg, decDeg, dist, out = [0, 0, 0]) {
  const ra = raDeg * DEG, dec = decDeg * DEG;
  const cd = Math.cos(dec);
  return equatorialToWorld(dist * cd * Math.cos(ra), dist * cd * Math.sin(ra), dist * Math.sin(dec), out);
}

// Equatorial(J2000) -> Galactic rotation matrix (rows).
const EQ2GAL = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [0.4941094279, -0.4448296300, 0.7469822445],
  [-0.8676661490, -0.1980763734, 0.4559837762],
];
// Galactic -> Supergalactic rotation matrix (rows).
const GAL2SG = [
  [-0.7357425748, 0.6772612964, 0.0],
  [-0.0745537783, -0.0809914713, 0.9939225904],
  [0.6731453021, 0.7312711658, 0.1100812622],
];

function mulT(m, x, y, z, out) { // out = m^T * v
  out[0] = m[0][0] * x + m[1][0] * y + m[2][0] * z;
  out[1] = m[0][1] * x + m[1][1] * y + m[2][1] * z;
  out[2] = m[0][2] * x + m[1][2] * y + m[2][2] * z;
  return out;
}

/** Galactic l,b in degrees, distance -> world. */
export function galacticToWorld(lDeg, bDeg, dist, out = [0, 0, 0]) {
  const l = lDeg * DEG, b = bDeg * DEG, cb = Math.cos(b);
  mulT(EQ2GAL, dist * cb * Math.cos(l), dist * cb * Math.sin(l), dist * Math.sin(b), out);
  return equatorialToWorld(out[0], out[1], out[2], out);
}

/** Galactic cartesian (x to GC, z to NGP) -> world. */
export function galacticXYZToWorld(x, y, z, out = [0, 0, 0]) {
  mulT(EQ2GAL, x, y, z, out);
  return equatorialToWorld(out[0], out[1], out[2], out);
}

/** Supergalactic SGL,SGB in degrees, distance -> world. */
export function supergalacticToWorld(sglDeg, sgbDeg, dist, out = [0, 0, 0]) {
  const l = sglDeg * DEG, b = sgbDeg * DEG, cb = Math.cos(b);
  mulT(GAL2SG, dist * cb * Math.cos(l), dist * cb * Math.sin(l), dist * Math.sin(b), out);
  mulT(EQ2GAL, out[0], out[1], out[2], out);
  return equatorialToWorld(out[0], out[1], out[2], out);
}

/** Supergalactic cartesian (SGX,SGY,SGZ) -> world. */
export function supergalacticXYZToWorld(x, y, z, out = [0, 0, 0]) {
  mulT(GAL2SG, x, y, z, out);
  mulT(EQ2GAL, out[0], out[1], out[2], out);
  return equatorialToWorld(out[0], out[1], out[2], out);
}

// Milky Way geometry (world frame, light-years)
export const GC_DISTANCE_LY = 26670; // Sun -> Sgr A* (8.18 kpc)
export const GALACTIC_CENTER_LY = galacticToWorld(0, 0, GC_DISTANCE_LY);
export const GALACTIC_NORTH = galacticToWorld(0, 90, 1);

/** B-V colour index -> effective temperature (Ballesteros 2012). */
export function bvToTeff(bv) {
  bv = Math.min(Math.max(bv, -0.4), 2.0);
  return 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
}

/** Blackbody temperature (K) -> linear-ish sRGB [0..1] (Tanner Helland fit, normalised). */
export function teffToRGB(t, out = [1, 1, 1]) {
  t = Math.min(Math.max(t, 1000), 40000) / 100;
  let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); }
  if (t >= 66) b = 255; else if (t <= 19) b = 0; else b = 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  out[0] = Math.min(Math.max(r, 0), 255) / 255;
  out[1] = Math.min(Math.max(g, 0), 255) / 255;
  out[2] = Math.min(Math.max(b, 0), 255) / 255;
  return out;
}

/** Apparent magnitude from absolute magnitude and distance in light-years. */
export function apparentMag(absMag, distLy) {
  const dpc = Math.max(distLy / LY_PER_PC, 1e-12);
  return absMag + 5 * Math.log10(dpc) - 5;
}

export function julianDateNow() { return 2440587.5 + Date.now() / 86400000; }
export function jdToDate(jd) { return new Date((jd - 2440587.5) * 86400000); }

/** Solve Kepler's equation E - e sin E = M (radians). */
export function solveKepler(M, e) {
  let E = e < 0.8 ? M : Math.PI;
  for (let k = 0; k < 12; k++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d; if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

/**
 * Keplerian elements -> position in the reference plane frame (x,y in plane, z = normal), same unit as a.
 * angles in radians: i inclination, node (Ω), peri (ω, argument of periapsis), M mean anomaly.
 */
export function keplerToCartesian(a, e, i, node, peri, M, out = [0, 0, 0]) {
  const E = solveKepler(M, e);
  const xv = a * (Math.cos(E) - e);
  const yv = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const cO = Math.cos(node), sO = Math.sin(node), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(peri), sw = Math.sin(peri);
  out[0] = (cO * cw - sO * sw * ci) * xv + (-cO * sw - sO * cw * ci) * yv;
  out[1] = (sO * cw + cO * sw * ci) * xv + (-sO * sw + cO * cw * ci) * yv;
  out[2] = (sw * si) * xv + (cw * si) * yv;
  return out;
}
