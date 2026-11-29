// Deterministic names for procedural stars, planets and moons.
// A fraction of objects get pronounceable proper names; the rest get catalogue-style designations.
// Pure module (no three.js) so it also runs in Node tests.
import { RNG, hashInts } from './rng.js';

const ONSETS = ['', '', 'b', 'c', 'd', 'f', 'g', 'h', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'z', 'th', 'sh', 'kr', 'tr', 'dr', 'br', 'vr', 'st', 'sk', 'zh', 'kh', 'qu', 'y', 'ph', 'gl', 'cl', 'sel', 'or'];
const VOWELS = ['a', 'a', 'e', 'e', 'i', 'o', 'o', 'u', 'ae', 'ia', 'ei', 'au', 'y', 'ou', 'io', 'ea'];
const CODAS = ['', '', '', '', 'n', 'r', 's', 'l', 'th', 'x', 'm', 'nd', 'rn', 'ss', 'k', 'sh', 'ld', 'nt'];
const ENDINGS = ['', '', '', 'a', 'is', 'on', 'ar', 'ia', 'us', 'ex', 'ion', 'ara', 'en', 'or', 'ys', 'ae', 'oth', 'ium'];

/** Pronounceable invented name, 2-3 syllables, capitalised. */
export function pronounceable(rng) {
  const syl = rng.chance(0.55) ? 2 : (rng.chance(0.8) ? 3 : 1);
  let s = '';
  for (let k = 0; k < syl; k++) {
    let on = rng.pick(ONSETS);
    if (k > 0 && on === '' ) on = rng.pick(['l', 'r', 'n', 'v', 'th', 'd', 'm', 's']);
    s += on + rng.pick(VOWELS) + (k === syl - 1 ? '' : rng.pick(CODAS));
  }
  s += rng.pick(ENDINGS);
  s = s.replace(/(.)\1\1+/g, '$1$1').replace(/^([aeiouy])\1/, '$1');
  if (s.length < 4) s += rng.pick(['ra', 'on', 'is', 'el']);
  if (s.length > 11) s = s.slice(0, 10).replace(/[^aeiouy]+$/, '') + rng.pick(['a', 'is', 'on']);
  return s[0].toUpperCase() + s.slice(1);
}

const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
export function romanNumeral(n) {
  let s = ''; for (const [v, r] of ROMAN) while (n >= v) { s += r; n -= v; } return s;
}

/** Planet letter for the k-th planet (0-based): b, c, d, ... z, then ba, bb ... */
export function planetLetter(k) {
  const L = 'bcdefghijklmnopqrstuvwxyz';
  return k < L.length ? L[k] : L[Math.floor(k / L.length) - 1] + L[k % L.length];
}

const pad = (n, w) => String(n).padStart(w, '0');
const STAR_CATALOGS = ['CXS', 'KSC', 'NGS', 'TSC', 'ESC', 'HVC'];

/**
 * Name for a procedural star. kind: 'star' | 'white_dwarf' | 'neutron_star' | 'black_hole'.
 * opts.properFraction (default 0.16) of stars get pronounceable names.
 * Returns { name, designation, proper: bool }.
 */
export function procStarName(seed, kind = 'star', opts = {}) {
  const rng = new RNG(hashInts(seed, 0x4e414d45));
  const a = rng.int(0, 23), b = rng.int(0, 59), sgn = rng.chance(0.5) ? '+' : '-', d = rng.int(0, 89), dm = rng.int(0, 59);
  let designation;
  if (kind === 'neutron_star') designation = `PSR J${pad(a, 2)}${pad(b, 2)}${sgn}${pad(d, 2)}${pad(dm, 2)}`;
  else if (kind === 'black_hole') designation = `XBH J${pad(a, 2)}${pad(b, 2)}${sgn}${pad(d, 2)}${pad(dm, 2)}`;
  else if (kind === 'white_dwarf') designation = `WD ${pad(a, 2)}${pad(b, 2)}${sgn}${pad(d, 2)}${rng.int(0, 9)}`;
  else designation = `${rng.pick(STAR_CATALOGS)} ${pad(rng.int(1, 9999), 4)}-${pad(rng.int(1, 999), 3)}`;
  const frac = opts.properFraction ?? (kind === 'star' ? 0.16 : 0.05);
  if (rng.chance(frac)) return { name: pronounceable(rng), designation, proper: true };
  return { name: designation, designation, proper: false };
}

/** Planet name: "<star> b"; a fraction (default 0.2, more for habitable worlds) also gets a proper nickname. */
export function procPlanetName(starName, k, seed, opts = {}) {
  const designation = `${starName} ${planetLetter(k)}`;
  const rng = new RNG(hashInts(seed, 0x504c4e54));
  if (rng.chance(opts.properFraction ?? 0.2)) return { name: pronounceable(rng), designation, proper: true };
  return { name: designation, designation, proper: false };
}

/** Moon name: "<planet> I", "II", ...; some large moons get proper names. */
export function procMoonName(planetName, j, seed, opts = {}) {
  const designation = `${planetName} ${romanNumeral(j + 1)}`;
  const rng = new RNG(hashInts(seed, 0x4d4f4f4e));
  if (rng.chance(opts.properFraction ?? 0.15)) return { name: pronounceable(rng), designation, proper: true };
  return { name: designation, designation, proper: false };
}
