// Deterministic seeded randomness shared by all procedural generators.

/** 32-bit integer hash (lowbias32). */
export function hash32(x) {
  x |= 0; x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b); x ^= x >>> 16; return x >>> 0;
}
/** Hash any number of integers to a uint32 seed. */
export function hashInts(...v) { let h = 0x9e3779b9; for (const n of v) h = hash32(h ^ (hash32(n | 0) + 0x632be5ab + (h << 6) + (h >>> 2))); return h >>> 0; }
/** Hash a string to a uint32 seed. */
export function hashString(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return hash32(h); }

/** Small fast seeded PRNG (mulberry32) with helpers. */
export class RNG {
  constructor(seed = 1) { this.s = seed >>> 0; }
  next() { let t = (this.s = (this.s + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); } // inclusive
  chance(p) { return this.next() < p; }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  normal() { let u = 0, v = 0; while (u === 0) u = this.next(); v = this.next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  /** log-uniform in [a,b] */
  logRange(a, b) { return Math.exp(this.range(Math.log(a), Math.log(b))); }
  /** Poisson-distributed integer */
  poisson(lambda) { if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * this.normal())); const L = Math.exp(-lambda); let k = 0, p = 1; do { k++; p *= this.next(); } while (p > L); return k - 1; }
  unitVector(out = [0, 0, 0]) { const z = this.range(-1, 1), t = this.range(0, 2 * Math.PI), r = Math.sqrt(1 - z * z); out[0] = r * Math.cos(t); out[1] = r * Math.sin(t); out[2] = z; return out; }
}
