// Shared TSL helpers for star / planet close-up shading (bodies agent).
// All noise is evaluated in object space so patterns rotate with the body.
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec2, vec3, int, dot, fract, sin, floor, mix, clamp, saturate, smoothstep, abs, sign, normalize,
  cross, dFdx, dFdy, Loop, If, min, max, exp, pow, sqrt, length,
  mx_noise_float, mx_fractal_noise_float, mx_fractal_noise_vec3,
} from 'three/tsl';
import { teffToRGB } from '../core/frames.js';

// ---------------------------------------------------------------- colour helpers

/** Saturated star colour for an effective temperature (linear-sRGB THREE.Color, max channel = 1). */
export function starColor(teffK, out = new THREE.Color()) {
  const c = teffToRGB(teffK);
  out.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); // -> linear working space
  const l = 0.2126 * out.r + 0.7152 * out.g + 0.0722 * out.b;
  const k = 1.42;
  let r = Math.max(0, l + (out.r - l) * k), g = Math.max(0, l + (out.g - l) * k), b = Math.max(0, l + (out.b - l) * k);
  const m = Math.max(r, g, b, 1e-6);
  out.setRGB(r / m, g / m, b / m); // already linear
  return out;
}

/** '#hex' (sRGB) -> linear THREE.Color */
export function hexColor(hex, fallback = '#888888') {
  const c = new THREE.Color();
  try { c.set(hex || fallback); } catch { c.set(fallback); }
  return c;
}

/** vec3 node from '#hex' */
export const col = (hex) => { const c = hexColor(hex); return vec3(c.r, c.g, c.b); };

/** Piecewise-linear palette over evenly spaced vec3 nodes, t in 0..1 */
export function paletteNode(colors, t) {
  const n = colors.length;
  if (n === 1) return colors[0];
  let r = colors[0];
  for (let i = 1; i < n; i++) r = mix(r, colors[i], saturate(t.mul(n - 1).sub(i - 1)));
  return r;
}

// ---------------------------------------------------------------- noise

export const hash33 = /*@__PURE__*/ Fn(([p]) => {
  const q = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return fract(sin(q).mul(43758.5453123));
}).setLayout({ name: 'bd_hash33', type: 'vec3', inputs: [{ name: 'p', type: 'vec3' }] });

/** Cellular noise: returns vec3(F1, F2, random value of the nearest cell). Jitter 0..1. */
export const cellular = /*@__PURE__*/ Fn(([p, jitter]) => {
  const ip = floor(p).toVar();
  const fp = fract(p).toVar();
  const f1 = float(9).toVar(), f2 = float(9).toVar(), id = float(0).toVar();
  Loop({ start: int(-1), end: int(1), condition: '<=', name: 'cx' }, ({ cx }) => {
    Loop({ start: int(-1), end: int(1), condition: '<=', name: 'cy' }, ({ cy }) => {
      Loop({ start: int(-1), end: int(1), condition: '<=', name: 'cz' }, ({ cz }) => {
        const o = vec3(float(cx), float(cy), float(cz));
        const h = hash33(ip.add(o));
        const d = o.add(h.sub(0.5).mul(jitter).add(0.5)).sub(fp);
        const dd = dot(d, d);
        If(dd.lessThan(f1), () => { f2.assign(f1); f1.assign(dd); id.assign(h.z); })
          .ElseIf(dd.lessThan(f2), () => { f2.assign(dd); });
      });
    });
  });
  return vec3(sqrt(f1), sqrt(f2), id);
}).setLayout({ name: 'bd_cellular', type: 'vec3', inputs: [{ name: 'p', type: 'vec3' }, { name: 'jitter', type: 'float' }] });

export const noise = (p) => mx_noise_float(p);
export const fbm = (p, oct = 5, lac = 2.03, gain = 0.5) => mx_fractal_noise_float(p, oct, lac, gain);
export const fbm3 = (p, oct = 3) => mx_fractal_noise_vec3(p, oct, 2.0, 0.5);
/** ridged noise in 0..1 (1 on the ridge line) */
export const ridged = (p) => float(1).sub(abs(mx_noise_float(p)));

/** Seed -> vec3 offset (JS side) */
export function seedOffset(seed) {
  const s = (seed >>> 0) || 1;
  const a = Math.sin(s * 12.9898) * 43758.5453, b = Math.sin(s * 78.233) * 12543.123, c = Math.sin(s * 39.425) * 9137.77;
  return [(a - Math.floor(a)) * 97 - 48, (b - Math.floor(b)) * 97 - 48, (c - Math.floor(c)) * 97 - 48];
}

/** Rotate vec3 about the Y axis by angle (radians). */
export const rotY = (p, a) => {
  const c = a.cos(), s = a.sin();
  return vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s)));
};

// ---------------------------------------------------------------- shading

/**
 * Screen-space bump mapping (Mikkelsen 2010, unnormalised so h is in the same units as pos).
 * pos: world position (km), n: unit world normal, h: height (km).
 */
export const perturbNormal = (pos, n, h) => {
  const dpx = dFdx(pos), dpy = dFdy(pos);
  const r1 = cross(dpy, n), r2 = cross(n, dpx);
  const det = dot(dpx, r1);
  const grad = sign(det).mul(dFdx(h).mul(r1).add(dFdy(h).mul(r2)));
  return normalize(abs(det).mul(n).sub(grad));
};

/** Henyey-Greenstein phase (normalised over sphere * 4pi so isotropic = 1). */
export const hgPhase = (cosT, g) => {
  const g2 = g * g;
  return float(1 - g2).div(pow(float(1 + g2).sub(cosT.mul(2 * g)), 1.5));
};

/** Crater height field from cellular noise. Returns float height (in units of cell size * depth). */
export const craterField = (p, scale, density, offs) => {
  const c = cellular(p.mul(scale).add(offs), float(0.9));
  const h3 = hash33(vec3(c.z.mul(91.7), c.z.mul(13.1), 7.3));
  const rad = h3.x.mul(0.25).add(0.18); // crater radius in cell units
  const d = c.x.div(rad);
  const exists = smoothstep(1 - density - 0.02, 1 - density, h3.y);
  const bowl = min(d.mul(d).sub(1), 0).mul(0.55);
  const e = d.sub(1).mul(3.2);
  const rim = exp(e.mul(e).negate()).mul(0.32);
  const ejecta = exp(max(d.sub(1), 0).mul(-2.2)).mul(0.06).mul(smoothstep(1.0, 1.25, d));
  const h = bowl.add(rim).add(ejecta).mul(exists).mul(rad);
  // freshness: young craters have bright floors/ray halos
  const fresh = smoothstep(0.82, 0.95, h3.z).mul(exists).mul(exp(max(d.sub(1), 0).mul(-1.4)));
  return { h, fresh, d, exists };
};

export { clamp, saturate, smoothstep, mix, length };

// ---------------------------------------------------------------- shared geometry

let _sphere = null;
/** Shared unit sphere (128x64). Never dispose it. */
export function getSphereGeometry() { return _sphere || (_sphere = new THREE.SphereGeometry(1, 128, 64)); }
const _rings = new Map();
/** Shared ring geometry in planet radii, lying in the local XZ plane (normal +Y). */
export function getRingGeometry(inner, outer) {
  const key = inner.toFixed(4) + ':' + outer.toFixed(4);
  let g = _rings.get(key);
  if (!g) { g = new THREE.RingGeometry(inner, outer, 256, 4); g.rotateX(-Math.PI / 2); _rings.set(key, g); }
  return g;
}
