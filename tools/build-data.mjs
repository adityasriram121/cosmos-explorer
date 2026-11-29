#!/usr/bin/env node
// Build runtime data files from raw catalogs.
//
// Usage:
//   node tools/build-data.mjs --hyg tools/raw/hygdata_v41.csv --exo tools/raw/exoplanets_pscomppars.csv [--out public/data]
//
// Outputs (see ARCHITECTURE.md "Data formats -> Binary/JSON"):
//   stars.bin        Float32 LE, 8 floats/star: x,y,z (world ly), absMag, ci, radiusSun, teffK, hip
//   stars-meta.json  { count, spect: [...], names: [[index, proper, bayerFlam, con, hd, gl], ...] }
//   exoplanets.json  [{ host, ra, dec, distPc, hip, hd, gaia, st_*, planets: [...] }]
//   summary.json     counts + sources

import fs from 'node:fs';
import path from 'node:path';
import { parseCSV, columnIndex } from './csv.mjs';
import { LY_PER_PC, equatorialToWorld, bvToTeff } from '../src/core/frames.js';

// ---------- args ----------
const args = {};
for (let k = 2; k < process.argv.length; k++) {
  const a = process.argv[k];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[++k];
}
if (!args.hyg && !args.exo) {
  console.error('usage: node tools/build-data.mjs --hyg <hyg.csv> --exo <exoplanets.csv> [--out public/data]');
  process.exit(1);
}
const OUT = path.resolve(args.out || 'public/data');
fs.mkdirSync(OUT, { recursive: true });
const SIZE_BUDGET = 12 * 1024 * 1024; // stars.bin + stars-meta.json

const num = (s) => {
  if (s === undefined || s === null) return null;
  s = String(s).trim();
  if (s === '') return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};
const str = (s) => {
  if (s === undefined || s === null) return null;
  s = String(s).trim();
  return s === '' ? null : s;
};

// ---------- astrophysics helpers ----------
const GREEK = {
  Alp: 'α', Bet: 'β', Gam: 'γ', Del: 'δ', Eps: 'ε', Zet: 'ζ', Eta: 'η', The: 'θ', Iot: 'ι', Kap: 'κ', Lam: 'λ', Mu: 'μ',
  Nu: 'ν', Xi: 'ξ', Omi: 'ο', Pi: 'π', Rho: 'ρ', Sig: 'σ', Tau: 'τ', Ups: 'υ', Phi: 'φ', Chi: 'χ', Psi: 'ψ', Ome: 'ω',
};
const SUPER = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

function bayerSymbol(bayer) {
  const m = /^([A-Za-z]+)(?:-(\d+))?$/.exec(bayer);
  if (!m) return bayer;
  const g = GREEK[m[1]] || m[1];
  const sup = m[2] ? [...m[2]].map((d) => SUPER[d]).join('') : '';
  return g + sup;
}

function bayerFlamName(bayer, flam, con) {
  if (!con) return null;
  if (bayer) return `${bayerSymbol(bayer)} ${con}`;
  if (flam) return `${flam} ${con}`;
  return null;
}

// Main-sequence-ish effective temperature at subclass 0 of each class; log-interpolated through subclasses.
const CLASS_T0 = [['O', 52000], ['B', 31400], ['A', 9700], ['F', 7220], ['G', 5920], ['K', 5280], ['M', 3850], ['L', 2250], ['T', 1300], ['Y', 450]];
const CLASS_IDX = Object.fromEntries(CLASS_T0.map(([c], k) => [c, k]));

/** Estimate Teff (K) from a spectral type string; null if unparseable. Returns { t, cls }. */
function spectToTeff(sp) {
  if (!sp) return null;
  const s = sp.trim();
  // White dwarfs: DA2, DB, DQ6, DZ ... -> T = 50400 / n
  let m = /^(?:sd)?D([ABOQZCXP]?)(\d+(?:\.\d+)?)?/.exec(s);
  if (m && (m[1] || m[2])) {
    const n = m[2] ? Number(m[2]) : 0;
    return { t: n > 0 ? Math.min(Math.max(50400 / n, 4000), 120000) : 10000, cls: 'D' };
  }
  m = /([OBAFGKMLTYWCRNS])(\d+(?:\.\d+)?)?/.exec(s);
  if (!m) return null;
  const cls = m[1];
  const sub = m[2] !== undefined ? Math.min(Number(m[2]), 9.9) : 5;
  if (cls === 'W') return { t: 60000, cls }; // Wolf-Rayet
  if (cls === 'C' || cls === 'R' || cls === 'N') return { t: 3100, cls }; // carbon stars
  if (cls === 'S') return { t: 3200, cls };
  const k = CLASS_IDX[cls];
  const t0 = CLASS_T0[k][1];
  const t1 = k + 1 < CLASS_T0.length ? CLASS_T0[k + 1][1] : t0 * 0.7;
  return { t: Math.exp(Math.log(t0) + (Math.log(t1) - Math.log(t0)) * (sub / 10)), cls };
}

/** Bolometric correction BC_V(Teff) - Flower (1996) as corrected by Torres (2010). */
function bolometricCorrection(teff) {
  const x = Math.log10(Math.min(Math.max(teff, 2500), 50000));
  let c;
  if (x < 3.7) c = [-0.190537291496456e5, 0.155144866764412e5, -0.421278819301717e4, 0.381476328422343e3];
  else if (x < 3.9) c = [-0.370510203809015e5, 0.385672629965804e5, -0.150651486316025e5, 0.261724637119416e4, -0.170623810323864e3];
  else c = [-0.118115450538963e6, 0.137145973583929e6, -0.636233812100225e5, 0.147412923562646e5, -0.170587278406872e4, 0.788731721804990e2];
  let bc = 0, p = 1;
  for (const a of c) { bc += a * p; p *= x; }
  return Math.min(Math.max(bc, -6), 0.2);
}

function chooseTeff(ci, spect) {
  const sp = spectToTeff(spect);
  if (ci === null) return sp ? sp.t : 5800;
  const tci = bvToTeff(ci);
  // B-V saturates for hot stars and is reddened by dust: trust the spectral class for O/B/WR stars.
  if (sp && (sp.cls === 'O' || sp.cls === 'W' || (sp.cls === 'B' && sp.t > tci))) return sp.t;
  return tci;
}

function radiusFrom(absMag, teff) {
  const bc = bolometricCorrection(teff);
  const L = Math.pow(10, -0.4 * (absMag + bc - 4.74));
  const r = Math.sqrt(L) * Math.pow(5772 / teff, 2);
  return Math.min(Math.max(r, 0.004), 2000);
}

// ---------- stars ----------
let starSummary = null;
if (args.hyg) {
  console.log('reading', args.hyg);
  const { header, rows } = parseCSV(fs.readFileSync(args.hyg, 'utf8'));
  const c = columnIndex(header);
  for (const need of ['id', 'hip', 'hd', 'gl', 'proper', 'dist', 'absmag', 'spect', 'ci', 'x', 'y', 'z', 'bayer', 'flam', 'con']) {
    if (c[need] === undefined) throw new Error(`HYG column missing: ${need}`);
  }
  const stars = [];
  let skippedSun = 0, skippedDist = 0, skippedBad = 0;
  const w = [0, 0, 0];
  for (const r of rows) {
    const id = num(r[c.id]);
    const proper = str(r[c.proper]);
    if (id === 0 || proper === 'Sol') { skippedSun++; continue; }
    const dist = num(r[c.dist]);
    if (dist === null || dist >= 100000 || dist <= 0) { skippedDist++; continue; }
    const x = num(r[c.x]), y = num(r[c.y]), z = num(r[c.z]), absMag = num(r[c.absmag]);
    if (x === null || y === null || z === null || absMag === null) { skippedBad++; continue; }
    equatorialToWorld(x * LY_PER_PC, y * LY_PER_PC, z * LY_PER_PC, w);
    const ciRaw = num(r[c.ci]);
    const spect = str(r[c.spect]);
    const teff = chooseTeff(ciRaw, spect);
    const hip = num(r[c.hip]);
    const hd = num(r[c.hd]);
    const gl = str(r[c.gl]);
    const bayerFlam = bayerFlamName(str(r[c.bayer]), str(r[c.flam]), str(r[c.con]));
    stars.push({
      x: w[0], y: w[1], z: w[2], absMag, ci: ciRaw === null ? 0.65 : ciRaw,
      radius: radiusFrom(absMag, teff), teff, hip: hip || 0, distLy: dist * LY_PER_PC,
      spect: spect || '', proper, bayerFlam, con: str(r[c.con]), hd, gl,
    });
  }
  const isNamed = (s) => !!(s.proper || s.bayerFlam || s.hd || s.gl);

  // Encode + check size budget; if too big, drop the faintest distant unnamed stars.
  const encode = (list) => {
    const buf = Buffer.alloc(list.length * 32);
    list.forEach((s, k) => {
      const o = k * 32;
      buf.writeFloatLE(s.x, o); buf.writeFloatLE(s.y, o + 4); buf.writeFloatLE(s.z, o + 8);
      buf.writeFloatLE(s.absMag, o + 12); buf.writeFloatLE(s.ci, o + 16); buf.writeFloatLE(s.radius, o + 20);
      buf.writeFloatLE(s.teff, o + 24); buf.writeFloatLE(s.hip, o + 28);
    });
    const names = [];
    list.forEach((s, k) => {
      if (isNamed(s)) names.push([k, s.proper, s.bayerFlam, s.con, s.hd, s.gl]);
    });
    const meta = JSON.stringify({ count: list.length, spect: list.map((s) => s.spect), names });
    return { buf, meta, names: names.length };
  };
  let list = stars;
  let enc = encode(list);
  let dropped = 0;
  if (enc.buf.length + enc.meta.length > SIZE_BUDGET) {
    const unnamed = list.filter((s) => !isNamed(s)).sort((a, b) => (b.absMag + 5 * Math.log10(b.distLy)) - (a.absMag + 5 * Math.log10(a.distLy)));
    const drop = new Set();
    for (const s of unnamed) {
      drop.add(s);
      if (drop.size % 2000 === 0) {
        list = stars.filter((t) => !drop.has(t));
        enc = encode(list);
        if (enc.buf.length + enc.meta.length <= SIZE_BUDGET) break;
      }
    }
    list = stars.filter((t) => !drop.has(t));
    enc = encode(list);
    dropped = drop.size;
    console.log(`size budget: dropped ${dropped} faint unnamed stars`);
  }
  fs.writeFileSync(path.join(OUT, 'stars.bin'), enc.buf);
  fs.writeFileSync(path.join(OUT, 'stars-meta.json'), enc.meta);
  starSummary = {
    count: list.length, named: enc.names, withProperName: list.filter((s) => s.proper).length,
    withHip: list.filter((s) => s.hip).length, skippedSun, skippedUnknownDistance: skippedDist, skippedBadRows: skippedBad,
    droppedForSize: dropped, maxDistLy: Math.max(...list.map((s) => s.distLy)),
    binBytes: enc.buf.length, metaBytes: enc.meta.length,
  };
  console.log('stars:', starSummary);
}

// ---------- exoplanets ----------
let exoSummary = null;
if (args.exo) {
  console.log('reading', args.exo);
  const text = fs.readFileSync(args.exo, 'utf8');
  if (text.startsWith('<?xml')) throw new Error('exoplanet file is a TAP error document, not CSV');
  const { header, rows } = parseCSV(text);
  const c = columnIndex(header);
  const gaiaCol = c.gaia_id !== undefined ? 'gaia_id' : 'gaia_dr3_id';
  const hosts = new Map();
  const hipNum = (s) => { const m = /HIP\s*(\d+)/i.exec(s || ''); return m ? Number(m[1]) : null; };
  for (const r of rows) {
    const host = str(r[c.hostname]);
    if (!host) continue;
    let h = hosts.get(host);
    if (!h) {
      h = {
        host, ra: num(r[c.ra]), dec: num(r[c.dec]), distPc: num(r[c.sy_dist]),
        hip: hipNum(r[c.hip_name]), hd: str(r[c.hd_name]), gaia: str(r[c[gaiaCol]]),
        st_teff: num(r[c.st_teff]), st_rad: num(r[c.st_rad]), st_mass: num(r[c.st_mass]),
        st_spectype: str(r[c.st_spectype]), st_lum: num(r[c.st_lum]), planets: [],
      };
      hosts.set(host, h);
    } else {
      // fill any host fields missing on the first row
      for (const [k, col] of [['ra', 'ra'], ['dec', 'dec'], ['distPc', 'sy_dist'], ['st_teff', 'st_teff'], ['st_rad', 'st_rad'], ['st_mass', 'st_mass'], ['st_lum', 'st_lum']]) {
        if (h[k] === null) h[k] = num(r[c[col]]);
      }
      if (h.st_spectype === null) h.st_spectype = str(r[c.st_spectype]);
      if (h.hip === null) h.hip = hipNum(r[c.hip_name]);
      if (h.hd === null) h.hd = str(r[c.hd_name]);
      if (h.gaia === null) h.gaia = str(r[c[gaiaCol]]);
    }
    h.planets.push({
      name: str(r[c.pl_name]), letter: str(r[c.pl_letter]), a_au: num(r[c.pl_orbsmax]), e: num(r[c.pl_orbeccen]),
      incl: num(r[c.pl_orbincl]), per_d: num(r[c.pl_orbper]), rade: num(r[c.pl_rade]), masse: num(r[c.pl_bmasse]),
      eqt: num(r[c.pl_eqt]), disc_year: num(r[c.disc_year]), disc_method: str(r[c.discoverymethod]),
    });
  }
  const list = [...hosts.values()];
  for (const h of list) {
    h.planets.sort((a, b) => (a.a_au ?? (a.per_d ?? 1e9)) - (b.a_au ?? (b.per_d ?? 1e9)) || String(a.letter).localeCompare(String(b.letter)));
  }
  list.sort((a, b) => (a.distPc ?? 1e12) - (b.distPc ?? 1e12) || a.host.localeCompare(b.host));
  const json = JSON.stringify(list);
  fs.writeFileSync(path.join(OUT, 'exoplanets.json'), json);
  const planets = list.reduce((n, h) => n + h.planets.length, 0);
  exoSummary = {
    hosts: list.length, planets, multiPlanetHosts: list.filter((h) => h.planets.length > 1).length,
    hostsWithHip: list.filter((h) => h.hip !== null).length, hostsWithoutDistance: list.filter((h) => h.distPc === null).length,
    bytes: json.length,
  };
  console.log('exoplanets:', exoSummary);
}

// ---------- summary ----------
const summaryPath = path.join(OUT, 'summary.json');
let summary = {};
try { summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8')); } catch { /* new */ }
summary.generated = new Date().toISOString();
if (starSummary) summary.stars = { source: `HYG Database (${path.basename(args.hyg)}), astronexus, CC BY-SA 4.0`, ...starSummary };
if (exoSummary) summary.exoplanets = { source: `NASA Exoplanet Archive pscomppars (${path.basename(args.exo)})`, ...exoSummary };
fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
console.log('wrote', summaryPath);
