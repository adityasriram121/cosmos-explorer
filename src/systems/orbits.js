// Keplerian orbit propagation + reference-frame bases + orbit line geometry.
import * as THREE from 'three/webgpu';
import { DEG, KM_PER_AU, J2000, keplerToCartesian, raDecToWorld, eclipticToWorld } from '../core/frames.js';

const _p = [0, 0, 0];

/** Orthonormal basis (THREE.Matrix4 rotation) mapping the orbit reference plane (x,y plane, z normal) to world. */
export function basisFromNormal(normal, xHint) {
  const n = normal.clone().normalize();
  let x = xHint ? xHint.clone() : new THREE.Vector3(1, 0, 0);
  x.addScaledVector(n, -x.dot(n));
  if (x.lengthSq() < 1e-10) { x = Math.abs(n.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1); x.addScaledVector(n, -x.dot(n)); }
  x.normalize();
  const y = new THREE.Vector3().crossVectors(n, x);
  return { x, y, n };
}

/** Ecliptic reference basis (orbit plane coordinates are ecliptic x,y,z). */
export const ECLIPTIC_BASIS = (() => {
  const a = eclipticToWorld(1, 0, 0), b = eclipticToWorld(0, 1, 0), c = eclipticToWorld(0, 0, 1);
  return { x: new THREE.Vector3(...a), y: new THREE.Vector3(...b), n: new THREE.Vector3(...c) };
})();

/** Pole vector (world) from IAU pole RA/Dec. */
export function poleFromRaDec(raDeg, decDeg) { return new THREE.Vector3(...raDecToWorld(raDeg, decDeg, 1)).normalize(); }

/** Basis of a body's equator: n = pole, x = ascending node of the equator on the ICRF equator. */
export function equatorBasis(pole) {
  const celestialNorth = new THREE.Vector3(...raDecToWorld(0, 90, 1));
  const node = new THREE.Vector3().crossVectors(celestialNorth, pole);
  return basisFromNormal(pole, node.lengthSq() > 1e-8 ? node : new THREE.Vector3(1, 0, 0));
}

/**
 * Orbit = { a (km), e, i, node, peri, M0 (radians at epochJD), n (rad/day), rates?, basis }.
 * Built from catalog orbit { a, aUnit, e, i, node, peri, M0, epochJD, periodDays, rates, meanMotionDegPerCentury }.
 */
export function makeOrbit(o, basis) {
  const aKm = o.aUnit === 'km' ? o.a : o.a * KM_PER_AU;
  let n;
  if (o.rates && o.rates.M) n = o.rates.M * DEG / 36525;            // JPL: M = M0 + (L̇ − ϖ̇)·T
  else if (o.meanMotionDegPerCentury) n = o.meanMotionDegPerCentury * DEG / 36525;
  else n = 2 * Math.PI / Math.max(1e-6, o.periodDays || 365.25);
  return {
    a: aKm, e: Math.min(o.e || 0, 0.995), i: (o.i || 0) * DEG, node: (o.node || 0) * DEG, peri: (o.peri || 0) * DEG,
    M0: (o.M0 || 0) * DEG, epoch: o.epochJD || J2000, n, rates: o.rates || null, basis,
  };
}

/** Position (km, world frame, relative to the parent) at Julian date jd. */
export function orbitPosition(orb, jd, out = new THREE.Vector3()) {
  let { a, e, i, node, peri } = orb;
  if (orb.rates) {
    const T = (jd - J2000) / 36525, r = orb.rates;
    if (r.a) a += (orb.basisAUnit === 'km' ? r.a : r.a * KM_PER_AU) * T;
    if (r.e) e = Math.min(0.99, Math.max(0, e + r.e * T));
    if (r.i) i += r.i * DEG * T;
    if (r.node) node += r.node * DEG * T;
    if (r.peri) peri += r.peri * DEG * T;
  }
  const M = orb.M0 + orb.n * (jd - orb.epoch);
  keplerToCartesian(a, e, i, node, peri, M % (2 * Math.PI), _p);
  const b = orb.basis;
  return out.set(0, 0, 0).addScaledVector(b.x, _p[0]).addScaledVector(b.y, _p[1]).addScaledVector(b.n, _p[2]);
}

/** Sample the full ellipse (km, world frame, relative to parent) for drawing. */
export function orbitPoints(orb, jd, segments = 360) {
  const pts = new Float32Array((segments + 1) * 3);
  const { a, e, i, node, peri } = orb; const b = orb.basis;
  const v = new THREE.Vector3();
  for (let k = 0; k <= segments; k++) {
    // sample uniformly in eccentric anomaly for even spacing near periapsis
    const E = (k / segments) * Math.PI * 2;
    const M = E - e * Math.sin(E);
    keplerToCartesian(a, e, i, node, peri, M, _p);
    v.set(0, 0, 0).addScaledVector(b.x, _p[0]).addScaledVector(b.y, _p[1]).addScaledVector(b.n, _p[2]);
    pts[k * 3] = v.x; pts[k * 3 + 1] = v.y; pts[k * 3 + 2] = v.z;
  }
  return pts;
}
