// Starfield: every catalogue star (HYG + extras + unmatched exoplanet hosts + the Sun) as instanced sprites,
// plus procedural stars (src/procedural/starSectors.js) rendered with the same material.
//
// Apparent magnitude is computed in the vertex shader from a camera-position uniform (split hi/lo f32 for precision),
// so brightness changes in real time as you fly. Positions are light-years; the mesh stays at the scene origin
// (= camera) and the shader outputs camera-relative km directly.
import { asset } from '../core/asset.js';
import * as THREE from 'three/webgpu';
import {
  instancedBufferAttribute, uniform, uniformArray, float, int, vec3, vec4, uv, length, exp, log2, max, min, clamp, smoothstep,
  mix, abs, pow, select, varying,
} from 'three/tsl';
import { KM_PER_LY, LY_PER_PC, R_SUN_KM, raDecToWorld } from '../core/frames.js';
import { UPos } from '../core/upos.js';
import { makeBody, normalizeName } from '../core/registry.js';
import { hashInts } from '../procedural/rng.js';
import {
  ProcStarField, LEVELS, KIND_BH, KIND_NAMES, galaxyContextAt, MW_CONTEXT, procStarBody, resolveProcStar, parseProcStarId,
  starColor, starColorHex, absMagVToLum, lumToAbsMagV, spectralType, teffToBV,
} from '../procedural/starSectors.js';

// Optional curated data (catalog agent). import.meta.glob resolves to {} if the file does not exist yet.
let FAMOUS_GLOB = {};
try { FAMOUS_GLOB = import.meta.glob('../data/famousStars.js'); } catch { /* not running under Vite */ }

const LOG2_TO_5LOG10 = 5 * Math.log10(2);
const clampN = (x, a, b) => Math.min(b, Math.max(a, x));
const fmt = (x, d = 2) => (+x.toFixed(d)).toLocaleString('en-US');
const fmtSci = x => (x >= 1e4 || (x > 0 && x < 1e-2)) ? x.toExponential(2) : fmt(x, x < 1 ? 3 : 2);

// ----------------------------------------------------------------------------------------- names / search tables
const GREEK = { 'α': ['alpha', 'alp', 'alf'], 'β': ['beta', 'bet'], 'γ': ['gamma', 'gam'], 'δ': ['delta', 'del'], 'ε': ['epsilon', 'eps'], 'ζ': ['zeta', 'zet'], 'η': ['eta'], 'θ': ['theta', 'the', 'tet'], 'ι': ['iota', 'iot'], 'κ': ['kappa', 'kap'], 'λ': ['lambda', 'lam'], 'μ': ['mu'], 'ν': ['nu'], 'ξ': ['xi', 'ksi'], 'ο': ['omicron', 'omi'], 'π': ['pi'], 'ρ': ['rho'], 'σ': ['sigma', 'sig'], 'τ': ['tau'], 'υ': ['upsilon', 'ups'], 'φ': ['phi'], 'χ': ['chi'], 'ψ': ['psi'], 'ω': ['omega', 'ome'] };
const SUPERS = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
const CON_GEN = 'And:Andromedae,Ant:Antliae,Aps:Apodis,Aqr:Aquarii,Aql:Aquilae,Ara:Arae,Ari:Arietis,Aur:Aurigae,Boo:Bootis,Cae:Caeli,Cam:Camelopardalis,Cnc:Cancri,CVn:Canum Venaticorum,CMa:Canis Majoris,CMi:Canis Minoris,Cap:Capricorni,Car:Carinae,Cas:Cassiopeiae,Cen:Centauri,Cep:Cephei,Cet:Ceti,Cha:Chamaeleontis,Cir:Circini,Col:Columbae,Com:Comae Berenices,CrA:Coronae Australis,CrB:Coronae Borealis,Crv:Corvi,Crt:Crateris,Cru:Crucis,Cyg:Cygni,Del:Delphini,Dor:Doradus,Dra:Draconis,Equ:Equulei,Eri:Eridani,For:Fornacis,Gem:Geminorum,Gru:Gruis,Her:Herculis,Hor:Horologii,Hya:Hydrae,Hyi:Hydri,Ind:Indi,Lac:Lacertae,Leo:Leonis,LMi:Leonis Minoris,Lep:Leporis,Lib:Librae,Lup:Lupi,Lyn:Lyncis,Lyr:Lyrae,Men:Mensae,Mic:Microscopii,Mon:Monocerotis,Mus:Muscae,Nor:Normae,Oct:Octantis,Oph:Ophiuchi,Ori:Orionis,Pav:Pavonis,Peg:Pegasi,Per:Persei,Phe:Phoenicis,Pic:Pictoris,Psc:Piscium,PsA:Piscis Austrini,Pup:Puppis,Pyx:Pyxidis,Ret:Reticuli,Sge:Sagittae,Sgr:Sagittarii,Sco:Scorpii,Scl:Sculptoris,Sct:Scuti,Ser:Serpentis,Sex:Sextantis,Tau:Tauri,Tel:Telescopii,Tri:Trianguli,TrA:Trianguli Australis,Tuc:Tucanae,UMa:Ursae Majoris,UMi:Ursae Minoris,Vel:Velorum,Vir:Virginis,Vol:Volantis,Vul:Vulpeculae'
  .split(',').reduce((o, kv) => { const [k, v] = kv.split(':'); o[k] = v; return o; }, {});

/** Search keys for a Bayer/Flamsteed designation like "α¹ Cen" or "61 Cyg". */
function designationKeys(bf) {
  const keys = [];
  const m = /^([α-ω])([⁰¹²³⁴⁵⁶⁷⁸⁹]*)\s+(\w+)$/u.exec(bf);
  if (m) {
    const names = GREEK[m[1]] || [], digits = [...m[2]].map(c => SUPERS[c]).join(''), con = m[3], gen = CON_GEN[con] || con;
    for (const g of names) {
      keys.push(`${g} ${gen}`, `${g} ${con}`);
      if (digits) keys.push(`${g}${digits} ${gen}`, `${g} ${digits} ${gen}`, `${g}${digits} ${con}`);
    }
    return keys;
  }
  const f = /^(\d+)\s+(\w+)$/.exec(bf);
  if (f) keys.push(`${f[1]} ${CON_GEN[f[2]] || f[2]}`, `${f[1]} ${f[2]}`);
  return keys;
}
function glKeys(gl) {
  const m = /^(Gl|GJ|NN|Wo)\s*(.+)$/i.exec(gl); if (!m) return [gl];
  const rest = m[2];
  return m[1].toLowerCase() === 'gl' || m[1].toLowerCase() === 'gj' ? [`gliese ${rest}`, `gl ${rest}`, `gj ${rest}`] : [gl];
}
function quickScore(key, q) {
  const k = key.indexOf(q); if (k < 0) return 0;
  if (key === q) return 10; if (k === 0) return 6; if (key[k - 1] === ' ') return 4; return 2;
}

// Luminosity-class parse and mass estimate
function lumClassOf(sp) {
  if (!sp) return '';
  if (/^D/.test(sp)) return 'D';
  if (/^sd/.test(sp)) return 'VI';
  const m = /(Iab|Ia|Ib|III|II|IV|V|I)(?![a-z])/.exec(sp);
  return m ? m[1] : '';
}
function msMassFromLum(L) {
  if (L < 0.033) return Math.pow(L / 0.23, 1 / 2.3);
  if (L < 16) return Math.pow(L, 0.25);
  if (L < 1.2e6) return Math.pow(L / 1.4, 1 / 3.5);
  return L / 32000;
}
function estimateMass(L, R, lc, kind) {
  if (kind === 'white_dwarf') return 0.6;
  if (lc === 'III' || ((lc === '' || lc === 'IV') && R > 8)) return clampN(1.2 * Math.pow(L / 60, 0.3), 0.8, 6);
  if (lc === 'II') return clampN(4 * Math.pow(L / 1000, 0.4), 3, 12);
  if (lc === 'Ia' || lc === 'Ib' || lc === 'Iab' || lc === 'I') return clampN(0.85 * msMassFromLum(L), 8, 60);
  return clampN(msMassFromLum(L), 0.08, 120);
}
const CLASS_DESC = { O: 'blue', B: 'blue-white', A: 'white', F: 'yellow-white', G: 'yellow', K: 'orange', M: 'red', L: 'brown', T: 'brown', C: 'carbon', S: 'S-type', W: 'Wolf-Rayet' };
const LC_DESC = { V: 'main-sequence star', VI: 'subdwarf', IV: 'subgiant', III: 'giant', II: 'bright giant', Ia: 'supergiant', Ib: 'supergiant', Iab: 'supergiant', I: 'supergiant', D: 'white dwarf' };

// ----------------------------------------------------------------------------------------- material
/**
 * Star sprite material shared by catalogue and procedural stars.
 * pos attr vec4 (xyz ly from origin, absMag), col attr vec4 (linear rgb, kind), optional orig attr vec4 (origin ly f32, level).
 * U = uniforms { camHi, camLo (vec3 ly), magLimit, satMag, bright, levelR (uniformArray) }.
 */
export function createStarMaterial({ posAttr, colAttr, origAttr = null, U }) {
  const aPos = instancedBufferAttribute(posAttr);
  const aCol = instancedBufferAttribute(colAttr);
  let rel, aOrig = null;
  if (origAttr) { aOrig = instancedBufferAttribute(origAttr); rel = aOrig.xyz.sub(U.camHi).add(aPos.xyz).sub(U.camLo); }
  else rel = aPos.xyz.sub(U.camHi).sub(U.camLo);
  const d = max(length(rel), 1e-12);
  const mag = aPos.w.add(log2(d.mul(1 / LY_PER_PC)).mul(LOG2_TO_5LOG10)).sub(5);
  const t = clamp(U.magLimit.sub(mag).div(U.magLimit.sub(U.satMag)), 0, 1);
  const ex = max(U.satMag.sub(mag), 0);                       // magnitudes brighter than saturation
  let fade = smoothstep(0.02, 0.05, d);                        // close-up star mesh takes over
  if (aOrig) { const R = U.levelR.element(int(aOrig.w)); fade = fade.mul(float(1).sub(smoothstep(R.mul(0.72), R, d))); }
  const sigma = min(float(0.8).add(ex.mul(0.32)), 5.0);        // PSF core (px)
  const haloR = min(ex.mul(ex.mul(0.9).add(9)), 200);          // glare radius (px)
  const coreI = pow(t, 1.1).mul(ex.mul(0.7).add(1.6)).mul(U.bright);
  const haloI = min(ex.mul(0.09), 0.7).mul(U.bright);
  const spikeI = clamp(ex.sub(2.5).mul(0.06), 0, 0.35).mul(U.bright).mul(U.spikes);
  const size0 = max(sigma.mul(7), haloR.mul(2)).add(2);
  const size = select(fade.mul(t).greaterThan(0.003), size0, float(0));
  const vA = varying(vec4(sigma, haloR, size, coreI.mul(fade)), 'vStarA');
  const vB = varying(vec4(haloI.mul(fade), spikeI.mul(fade), ex, 0), 'vStarB');
  const vC = varying(aCol.xyz, 'vStarC');

  const q = uv().sub(0.5).mul(vA.z);
  const r = length(q);
  const core = exp(r.div(vA.x).pow2().mul(-0.5));
  const hr = vA.y.mul(0.1).add(0.8);
  const edge = float(1).sub(smoothstep(vA.z.mul(0.32), vA.z.mul(0.5), r));
  const halo = pow(r.div(hr).pow2().add(1), -1.15).mul(vB.x).mul(edge);
  const ax = abs(q.x), ay = abs(q.y), sl = vA.y.mul(0.55).add(1);
  const spike = exp(ax.mul(-1.4)).mul(exp(ay.div(sl).negate())).add(exp(ay.mul(-1.4)).mul(exp(ax.div(sl).negate()))).mul(vB.y).mul(edge);
  const whiten = clamp(vB.z.mul(0.1), 0, 0.55).mul(core);
  const color = mix(vC, vec3(1, 1, 1), whiten).mul(core.mul(vA.w)).add(vC.mul(halo.add(spike)));

  const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
  m.positionNode = rel.mul(KM_PER_LY);
  m.sizeNode = size;
  m.colorNode = color;
  m.opacityNode = float(1);
  m.alphaToCoverage = false;
  return m;
}

// ----------------------------------------------------------------------------------------- module
export class StarfieldModule {
  /**
   * opts: { starsUrl, metaUrl, exoUrl, famous: {FAMOUS_STARS, EXTRA_STARS}, procCapacity (200000), procBudgetMs (3),
   *         maxLabels (60) }
   */
  constructor(engine, opts = {}) {
    this.engine = engine;
    this.opts = { starsUrl: asset('/data/stars.bin'), metaUrl: asset('/data/stars-meta.json'), exoUrl: asset('/data/exoplanets.json'), procCapacity: 200000, procBudgetMs: 3, maxLabels: 60, ...opts };
    this.count = 0;
    this.loaded = false;
    this._bodyCache = new Map();
    this._procCache = new Map();
    this._labelUpos = new Map();
    this._labels = [];
    this._v = new THREE.Vector3();
    this._camLy = new THREE.Vector3();
    this.nearest = null; // { distLy, surfaceKm, index? , cell?, j?, body() }
    this._bhAdded = new Map();
    this.U = {
      camHi: uniform(new THREE.Vector3()), camLo: uniform(new THREE.Vector3()), magLimit: uniform(7.0), satMag: uniform(1.0),
      bright: uniform(1.0), spikes: uniform(1.0), levelR: uniformArray(LEVELS.map(l => l.R), 'float'),
    };
  }

  // ------------------------------------------------------------------ loading
  async load() {
    const { engine, opts } = this;
    engine.events?.emit('loading', 'Star catalogue', 0);
    const fetchJson = async (u) => { try { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return await r.json(); } catch (e) { console.warn('[starfield] could not load', u, e); return null; } };
    const [bin, meta, exo, famous] = await Promise.all([
      fetch(opts.starsUrl).then(r => { if (!r.ok) throw new Error(`${opts.starsUrl}: ${r.status}`); return r.arrayBuffer(); }),
      fetchJson(opts.metaUrl), fetchJson(opts.exoUrl), this._loadFamous(),
    ]);
    engine.events?.emit('loading', 'Star catalogue', 0.5);
    this.famous = famous.FAMOUS_STARS || {};
    this._build(new Float32Array(bin), meta || { count: bin.byteLength / 32, spect: [], names: [] }, exo || [], famous.EXTRA_STARS || []);
    this._createMeshes();
    this._registerProviders();
    const s = engine.settings;
    if (s) {
      const applyB = () => { const b = Math.max(0.05, s.get('starBrightness') ?? 1); this.U.magLimit.value = 7.0 + 2.0 * Math.log2(b); this.U.satMag.value = this.U.magLimit.value - 4.5; };
      applyB(); s.on('starBrightness', applyB);
      const applyP = () => { const on = s.get('procedural') !== false; this.proc.enabled = on; this.procMesh.visible = on; if (!on) this._clearBlackHoles(); };
      applyP(); s.on('procedural', applyP);
    }
    // prewarm procedural cells around the start position (one-time, during loading)
    if (this.proc.enabled) { this._updateCam(); const gal = galaxyContextAt(engine, [this._camLy.x, this._camLy.y, this._camLy.z]); this.gal = gal; const b = this.proc.budgetMs; this.proc.budgetMs = 120; this.proc.update(this._camLy, gal); this.proc.budgetMs = b; this._flushProcRanges(); }
    this.loaded = true;
    engine.events?.emit('loading', 'Star catalogue', 1);
    return this;
  }

  async _loadFamous() {
    if (this.opts.famous) return this.opts.famous;
    const loader = Object.values(FAMOUS_GLOB)[0];
    if (!loader) return {};
    try { return await loader(); } catch (e) { console.warn('[starfield] famousStars.js failed', e); return {}; }
  }

  _build(f, meta, exo, extras) {
    const N0 = Math.min(meta.count ?? f.length / 8, Math.floor(f.length / 8));
    this.N0 = N0;
    // index-level metadata
    this.spect = meta.spect || [];
    this.names = new Map(); // idx -> [proper, bayerFlam, con, hd, gl]
    this.hdToIndex = new Map(); this.hipToIndex = new Map(); this.glToIndex = new Map();
    for (const n of meta.names || []) {
      this.names.set(n[0], [n[1], n[2], n[3], n[4], n[5]]);
      const hd = parseInt(String(n[4] ?? '').replace(/^HD\s*/i, ''), 10);
      if (hd > 0) this.hdToIndex.set(hd, n[0]);
    }
    for (let i = 0; i < N0; i++) { const hip = f[i * 8 + 7]; if (hip > 0) this.hipToIndex.set(Math.round(hip), i); }

    // appended entries (Sun, extras, unmatched hosts)
    const app = [];
    app.push({ id: 'sol/sun', name: 'Sun', x: 0, y: 0, z: 0, absMag: 4.83, ci: 0.65, R: 1, T: 5772, hip: 0, spect: 'G2V', lum: 1, mass: 1, isSun: true, wiki: 'Sun', description: 'The Sun, our star: a G-type main-sequence star at the heart of the Solar System.' });
    const norm = normalizeName;
    const extraByName = new Map();
    for (const e of extras) {
      const p = raDecToWorld(e.ra, e.dec, e.distLy);
      const T = e.teffK || 5000, L = e.lumSun ?? (e.radiusSun ? e.radiusSun ** 2 * (T / 5772) ** 4 : 1);
      const absMag = e.absMag ?? lumToAbsMagV(L, T);
      const R = e.radiusSun ?? Math.sqrt(L) / (T / 5772) ** 2;
      const ent = { id: e.id || null, name: e.name, x: p[0], y: p[1], z: p[2], absMag, ci: teffToBV(T), R, T, hip: 0, spect: e.spect || spectralType(T), lum: L, mass: e.massSun, wiki: e.wiki, description: e.description, extra: e };
      app.push(ent); extraByName.set(norm(e.name), ent);
    }

    // exoplanet hosts -> catalogue index (hip, hd, then position within 0.1 deg & 10 % distance)
    this.hostByIndex = new Map();
    const dirBins = this._buildDirBins(f, N0);
    const unmatched = [];
    for (const h of exo) {
      let idx = -1;
      const hip = parseInt(String(h.hip ?? '').replace(/\D+/g, ''), 10), hd = parseInt(String(h.hd ?? '').replace(/^HD\s*/i, ''), 10);
      if (hip > 0 && this.hipToIndex.has(hip)) idx = this.hipToIndex.get(hip);
      else if (hd > 0 && this.hdToIndex.has(hd)) idx = this.hdToIndex.get(hd);
      else if (h.distPc > 0) idx = this._matchByPosition(f, dirBins, h);
      if (idx >= 0) { this._attachHost(idx, h); continue; }
      const ex = extraByName.get(norm(h.host));
      if (ex) { ex.host = ex.host ? { ...ex.host, planets: [...ex.host.planets, ...h.planets] } : h; continue; }
      unmatched.push(h);
    }
    for (const h of unmatched) {
      if (!(h.distPc > 0) || h.ra == null || h.dec == null) continue;
      const p = raDecToWorld(h.ra, h.dec, h.distPc * LY_PER_PC);
      const T = h.st_teff || 5200, R0 = h.st_rad;
      const L = h.st_lum != null ? Math.pow(10, h.st_lum) : R0 ? R0 * R0 * (T / 5772) ** 4 : 0.6;
      const R = R0 || Math.sqrt(L) / (T / 5772) ** 2;
      app.push({ id: 'exo/' + norm(h.host).replace(/ /g, '-'), name: h.host, x: p[0], y: p[1], z: p[2], absMag: lumToAbsMagV(L, T), ci: teffToBV(T), R, T, hip: 0, spect: h.st_spectype || spectralType(T), lum: L, mass: h.st_mass, host: h });
    }

    const N = N0 + app.length;
    this.count = N;
    this.pos = new Float32Array(N * 4);   // x, y, z, absMag (GPU + CPU)
    this.col = new Float32Array(N * 4);   // linear rgb, kind
    this.ci = new Float32Array(N); this.radius = new Float32Array(N); this.teff = new Float32Array(N); this.hip = new Int32Array(N);
    const c = [0, 0, 0];
    for (let i = 0; i < N0; i++) {
      const o = i * 8;
      this.pos[i * 4] = f[o]; this.pos[i * 4 + 1] = f[o + 1]; this.pos[i * 4 + 2] = f[o + 2]; this.pos[i * 4 + 3] = f[o + 3];
      this.ci[i] = f[o + 4]; this.radius[i] = f[o + 5]; this.teff[i] = f[o + 6]; this.hip[i] = Math.round(f[o + 7]);
    }
    this.appended = new Map(); this.idToIndex = new Map();
    app.forEach((a, k) => {
      const i = N0 + k;
      this.pos[i * 4] = a.x; this.pos[i * 4 + 1] = a.y; this.pos[i * 4 + 2] = a.z; this.pos[i * 4 + 3] = a.absMag;
      this.ci[i] = a.ci; this.radius[i] = a.R; this.teff[i] = a.T; this.hip[i] = 0;
      this.appended.set(i, a);
      if (a.id) this.idToIndex.set(a.id, i);
      if (a.host) this.hostByIndex.set(i, a.host);
      if (a.isSun) this.sunIndex = i;
    });
    for (let i = 0; i < N; i++) {
      starColor(this.teff[i] || 5000, c);
      this.col[i * 4] = c[0]; this.col[i * 4 + 1] = c[1]; this.col[i * 4 + 2] = c[2];
      this.col[i * 4 + 3] = /^D/.test(this._spect(i)) ? 1 : 0;
    }
    this._buildGrid();
    this._buildSearchIndex();
  }

  _spect(i) { const a = this.appended.get(i); return a ? (a.spect || '') : (this.spect[i] || ''); }

  _buildDirBins(f, N0) {
    const bins = new Map(), B = 0.5; // degree bins
    for (let i = 0; i < N0; i++) {
      const x = f[i * 8], y = f[i * 8 + 1], z = f[i * 8 + 2], d = Math.hypot(x, y, z); if (d <= 0) continue;
      const lat = Math.asin(y / d) * 180 / Math.PI, lon = (Math.atan2(z, x) * 180 / Math.PI + 360) % 360;
      const k = Math.floor(lat / B + 180) * 1000 + Math.floor(lon / B);
      let a = bins.get(k); if (!a) bins.set(k, a = []); a.push(i);
    }
    return bins;
  }
  _matchByPosition(f, bins, h) {
    const dLy = h.distPc * LY_PER_PC, p = raDecToWorld(h.ra, h.dec, 1), B = 0.5;
    const lat = Math.asin(p[1]) * 180 / Math.PI, lon = (Math.atan2(p[2], p[0]) * 180 / Math.PI + 360) % 360;
    const la = Math.floor(lat / B + 180), lo = Math.floor(lon / B), cosTol = Math.cos(0.1 * Math.PI / 180);
    let best = -1, bestCos = cosTol;
    for (let a = la - 1; a <= la + 1; a++) for (let b = lo - 1; b <= lo + 1; b++) {
      const list = bins.get(a * 1000 + ((b + 720) % 720)); if (!list) continue;
      for (const i of list) {
        const x = f[i * 8], y = f[i * 8 + 1], z = f[i * 8 + 2], d = Math.hypot(x, y, z);
        const cs = (x * p[0] + y * p[1] + z * p[2]) / d;
        if (cs > bestCos && Math.abs(d - dLy) < 0.1 * dLy) { bestCos = cs; best = i; }
      }
    }
    return best;
  }
  _attachHost(idx, h) {
    const prev = this.hostByIndex.get(idx);
    if (prev) { const names = new Set(prev.planets.map(p => p.name)); this.hostByIndex.set(idx, { ...prev, planets: [...prev.planets, ...h.planets.filter(p => !names.has(p.name))] }); }
    else this.hostByIndex.set(idx, h);
  }

  _buildGrid() {
    const G = this.gridSize = 8; const grid = this.grid = new Map();
    for (let i = 0; i < this.count; i++) {
      if (i === this.sunIndex) continue;
      const k = this._gkey(Math.floor(this.pos[i * 4] / G), Math.floor(this.pos[i * 4 + 1] / G), Math.floor(this.pos[i * 4 + 2] / G));
      let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i);
    }
  }
  _gkey(x, y, z) { return ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096); }

  _buildSearchIndex() {
    const idx = this.searchIndex = []; // { key, i, name, planet? }
    const norm = normalizeName;
    const add = (key, i, name, planet = null) => { const k = norm(key); if (k) idx.push({ key: k, i, name, planet }); };
    for (const [i, n] of this.names) {
      const [proper, bf, , , gl] = n;
      const fam = this._famousFor(i);
      const disp = this.starName(i);
      if (fam?.name) add(fam.name, i, disp);
      if (proper) add(proper, i, disp);
      if (bf) for (const k of designationKeys(bf)) add(k, i, disp);
      if (gl) { for (const k of glKeys(gl)) add(k, i, disp); this.glToIndex.set(norm(gl), i); }
    }
    for (const [i, a] of this.appended) { if (!a.isSun) add(a.name, i, a.name); }
    for (const [i, h] of this.hostByIndex) {
      const disp = this.starName(i);
      if (h.host && norm(h.host) !== norm(disp)) add(h.host, i, disp);
      for (const p of h.planets || []) add(p.name, i, p.name, p);
    }
    // apparent magnitude from the Sun (search ranking)
    this.mSun = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) { const d = Math.hypot(this.pos[i * 4], this.pos[i * 4 + 1], this.pos[i * 4 + 2]); this.mSun[i] = d > 0 ? this.pos[i * 4 + 3] + 5 * Math.log10(d / LY_PER_PC) - 5 : -26.7; }
    // label candidates: stars with a proper name or Bayer/Flamsteed designation, plus appended entries
    const cands = new Set();
    for (const [i, n] of this.names) if (n[0] || n[1] || this._famousFor(i)) cands.add(i);
    for (const i of this.appended.keys()) cands.add(i);
    for (const i of this.hostByIndex.keys()) cands.add(i);
    this.labelCands = Int32Array.from(cands);
  }

  _famousFor(i) {
    const F = this.famous; if (!F) return null;
    const hip = this.hip[i]; if (hip && F['hip:' + hip]) return F['hip:' + hip];
    const n = this.names.get(i), a = this.appended.get(i);
    const proper = n?.[0] || a?.name;
    if (proper && F['name:' + proper.toLowerCase()]) return F['name:' + proper.toLowerCase()];
    return null;
  }

  /** Display name: famous ‖ proper ‖ Bayer/Flamsteed ‖ HIP ‖ HD ‖ Gliese ‖ HYG n */
  starName(i) {
    const a = this.appended.get(i); if (a) return a.name;
    const fam = this._famousFor(i); if (fam?.name) return fam.name;
    const n = this.names.get(i);
    if (n?.[0]) return n[0];
    if (n?.[1]) return n[1];
    if (this.hip[i] > 0) return `HIP ${this.hip[i]}`;
    if (n?.[3]) return `HD ${n[3]}`;
    if (n?.[4]) return n[4].replace(/^Gl\s*/, 'Gliese ');
    return `HYG ${i}`;
  }
  starId(i) { const a = this.appended.get(i); return a?.id || `hyg/${i}`; }

  // ------------------------------------------------------------------ meshes
  _createMeshes() {
    const U = this.U;
    this.posAttr = new THREE.InstancedBufferAttribute(this.pos, 4);
    this.colAttr = new THREE.InstancedBufferAttribute(this.col, 4);
    this.material = createStarMaterial({ posAttr: this.posAttr, colAttr: this.colAttr, U });
    this.mesh = new THREE.Sprite(this.material);
    this.mesh.count = this.count; this.mesh.frustumCulled = false; this.mesh.renderOrder = -10; this.mesh.name = 'starfield';
    this.engine.scene.add(this.mesh);

    this._ranges = { pos: [], all: [] };
    this.proc = new ProcStarField({ capacity: this.opts.procCapacity, budgetMs: this.opts.procBudgetMs, onRange: (start, count, all) => (all ? this._ranges.all : this._ranges.pos).push(start, count) });
    const mk = (arr) => { const a = new THREE.InstancedBufferAttribute(arr, 4); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.procPos = mk(this.proc.pos); this.procOrig = mk(this.proc.orig); this.procCol = mk(this.proc.col);
    this.procMaterial = createStarMaterial({ posAttr: this.procPos, origAttr: this.procOrig, colAttr: this.procCol, U });
    this.procMesh = new THREE.Sprite(this.procMaterial);
    this.procMesh.count = 32; this.procMesh.frustumCulled = false; this.procMesh.renderOrder = -10; this.procMesh.name = 'procstars';
    this.engine.scene.add(this.procMesh);
  }

  _flushProcRanges() {
    const merge = (list) => {
      if (!list.length) return [];
      const pairs = []; for (let k = 0; k < list.length; k += 2) pairs.push([list[k], list[k + 1]]);
      pairs.sort((a, b) => a[0] - b[0]);
      const out = [pairs[0].slice()];
      for (let k = 1; k < pairs.length; k++) { const l = out[out.length - 1], p = pairs[k]; if (p[0] <= l[0] + l[1]) l[1] = Math.max(l[1], p[0] + p[1] - l[0]); else out.push(p.slice()); }
      return out;
    };
    const all = merge(this._ranges.all), pos = merge(this._ranges.all.concat(this._ranges.pos));
    this._ranges.all.length = 0; this._ranges.pos.length = 0;
    if (pos.length) {
      for (const [s, c] of pos) this.procPos.addUpdateRange(s * 4, c * 4);
      this.procPos.needsUpdate = true;
    }
    if (all.length) {
      for (const [s, c] of all) { this.procOrig.addUpdateRange(s * 4, c * 4); this.procCol.addUpdateRange(s * 4, c * 4); }
      this.procOrig.needsUpdate = true; this.procCol.needsUpdate = true;
    }
    this.procMesh.count = Math.max(32, this.proc.usedTop * 32);
  }

  // ------------------------------------------------------------------ per frame
  _updateCam() {
    const c = this.engine.cam, K = KM_PER_LY;
    this._camLy.set(c.ly.x + c.km.x / K, c.ly.y + c.km.y / K, c.ly.z + c.km.z / K);
    return this._camLy;
  }

  update(ctx) {
    if (!this.loaded) return;
    const cam = this._updateCam();
    const hx = Math.fround(cam.x), hy = Math.fround(cam.y), hz = Math.fround(cam.z);
    this.U.camHi.value.set(hx, hy, hz);
    this.U.camLo.value.set(cam.x - hx, cam.y - hy, cam.z - hz);
    this.mesh.position.set(0, 0, 0);
    if (this.proc.enabled) {
      if (!this.gal || ctx.frame % 30 === 0) this.gal = galaxyContextAt(this.engine, [cam.x, cam.y, cam.z]);
      this.proc.update(cam, this.gal);
      for (let k = 0; k < LEVELS.length; k++) this.U.levelR.array[k] = this.proc.levelR[k];
      this._flushProcRanges();
    }
    this._computeNearest(ctx);
    this._updateBlackHoles();
    if (ctx.frame % 4 === 0 || !this._labelsFrame) this._computeLabels(ctx);
  }

  _mag(i, cam) {
    const dx = this.pos[i * 4] - cam.x, dy = this.pos[i * 4 + 1] - cam.y, dz = this.pos[i * 4 + 2] - cam.z;
    const d = Math.hypot(dx, dy, dz);
    return this.pos[i * 4 + 3] + 5 * Math.log10(Math.max(d, 1e-12) / LY_PER_PC) - 5;
  }

  // ------------------------------------------------------------------ nearest / proximity
  _computeNearest(ctx) {
    if (this._nearFrame === ctx.frame) return this.nearest;
    this._nearFrame = ctx.frame;
    const cam = this._updateCam(), G = this.gridSize;
    let best = Infinity, bestI = -1, bestCell = null, bestJ = -1;
    const gx = Math.floor(cam.x / G), gy = Math.floor(cam.y / G), gz = Math.floor(cam.z / G);
    for (let ring = 1; ring <= 3 && bestI < 0; ring++) {
      for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) for (let k = -ring; k <= ring; k++) {
        if (ring > 1 && Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) < ring) continue;
        const list = this.grid.get(this._gkey(gx + i, gy + j, gz + k)); if (!list) continue;
        for (const s of list) {
          const d = Math.hypot(this.pos[s * 4] - cam.x, this.pos[s * 4 + 1] - cam.y, this.pos[s * 4 + 2] - cam.z) - this.radius[s] * R_SUN_KM / KM_PER_LY;
          if (d < best) { best = d; bestI = s; }
        }
      }
    }
    if (bestI < 0) best = 3 * G; // lower bound
    // procedural: only cells whose box is closer than the current best
    const near = [];
    if (this.proc.enabled) {
      for (const c of this.proc.cells.values()) {
        const bd = this.proc._boxDist(cam, c.level, c.cx, c.cy, c.cz);
        if (bd > Math.max(best, 3)) continue;
        const o = c.origin, l = c.local;
        for (let j = 0; j < c.n; j++) {
          const d0 = Math.hypot(o[0] + l[j * 3] - cam.x, o[1] + l[j * 3 + 1] - cam.y, o[2] + l[j * 3 + 2] - cam.z);
          if (c.kind[j] === KIND_BH && d0 < 3) near.push([c, j, d0]);
          const d = d0 - c.radius[j] * R_SUN_KM / KM_PER_LY;
          if (d < best) { best = d; bestI = -1; bestCell = c; bestJ = j; }
        }
      }
    }
    this._nearBH = near;
    const self = this;
    this.nearest = bestCell ? { distLy: best, surfaceKm: best * KM_PER_LY, cell: bestCell, j: bestJ, body() { return (self._nearestProcBody = self.procBody(bestCell, bestJ)); } }
      : bestI >= 0 ? { distLy: best, surfaceKm: best * KM_PER_LY, index: bestI, body() { return self.getStarBody(bestI); } }
      : { distLy: best, surfaceKm: best * KM_PER_LY, body() { return null; } };
    return this.nearest;
  }
  /**
   * Nearest catalogue or procedural star (excluding the Sun) to the camera within maxLy (centre distance):
   * { body, distLy } | null. Bodies are cached by id, so the same star always returns the same object.
   */
  nearestStar(ctx = this.engine.ctx, maxLy = 0.2) {
    if (!this.loaded) return null;
    const n = this._computeNearest(ctx || { frame: -1 });
    if (!n || (n.index === undefined && !n.cell)) return null;
    const body = n.body(); if (!body) return null;
    const c = this._camLy, p = body.upos.ly;
    const distLy = Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z);
    return distLy <= maxLy ? { body, distLy } : null;
  }

  // ------------------------------------------------------------------ procedural black holes -> registry
  _updateBlackHoles() {
    const reg = this.engine.registry; if (!reg) return;
    const keep = new Set();
    for (const [c, j, d] of this._nearBH || []) {
      const b = this.procBody(c, j);
      if (this._bhAdded.has(b.id)) { if (d < 3) keep.add(b.id); continue; }
      if (d < 2) { reg.add(b); this._bhAdded.set(b.id, b); keep.add(b.id); }
    }
    for (const [id, b] of this._bhAdded) if (!keep.has(id)) { reg.remove(b); this._bhAdded.delete(id); }
  }
  _clearBlackHoles() { for (const b of this._bhAdded.values()) this.engine.registry?.remove(b); this._bhAdded.clear(); }

  // ------------------------------------------------------------------ bodies
  /** Body for catalogue index (created on demand, cached). */
  getStarBody(i) {
    if (!(i >= 0 && i < this.count)) return null;
    if (i === this.sunIndex) { const s = this.engine.registry?.get('sol/sun'); if (s) return s; }
    let b = this._bodyCache.get(i); if (b) return b;
    const a = this.appended.get(i), n = this.names.get(i), fam = this._famousFor(i);
    const T = this.teff[i] || 5000, R = this.radius[i] || 1, absMag = this.pos[i * 4 + 3], ci = this.ci[i];
    const spect = this._spect(i) || spectralType(T);
    const lc = lumClassOf(spect);
    const kind = /^D/.test(spect) ? 'white_dwarf' : 'star';
    const host = this.hostByIndex.get(i);
    const L = a?.lum ?? absMagVToLum(absMag, T);
    const knownMass = a?.mass || (host?.st_mass > 0 ? host.st_mass : null);
    const M = knownMass || estimateMass(L, R, lc, kind);
    const x = this.pos[i * 4], y = this.pos[i * 4 + 1], z = this.pos[i * 4 + 2];
    const dSun = Math.hypot(x, y, z);
    const planets = host?.planets || [];
    const name = this.starName(i);
    const mE = this.mSun[i];
    const facts = [
      ['Distance from Sun', dSun > 0 ? `${fmt(dSun, dSun < 100 ? 2 : 0)} ly (${fmt(dSun / LY_PER_PC, dSun < 100 ? 2 : 0)} pc)` : '—'],
      ['Spectral class', spect || '—'], ['Temperature', `${Math.round(T).toLocaleString('en-US')} K`], ['Radius', `${fmtSci(R)} R☉`],
      ['Luminosity', `${fmtSci(L)} L☉`], ['Mass', `${fmt(M, 2)} M☉${knownMass ? '' : ' (est.)'}`],
      ['Apparent magnitude', dSun > 0 ? fmt(mE, 2) : '−26.74'], ['Absolute magnitude', fmt(absMag, 2)],
      ['Known planets', String(planets.length)],
    ];
    if (n?.[1] && n[1] !== name) facts.push(['Designation', n[1]]);
    if (this.hip[i] > 0) facts.push(['HIP', String(this.hip[i])]);
    if (n?.[3]) facts.push(['HD', String(n[3])]);
    if (n?.[4]) facts.push(['Gliese', n[4]]);
    const SYN = { 'Spectral type': 'Spectral class', Distance: 'Distance from Sun', Planets: 'Known planets' };
    if (fam?.facts) for (const f of fam.facts) {
      const k = facts.findIndex(x => x[0] === f[0] || x[0] === SYN[f[0]]);
      if (k >= 0) { if (f[0] === 'Planets') facts.push(f); else facts[k] = [facts[k][0], f[1]]; } else facts.push(f);
    }
    const cls = (spect[0] || '').toUpperCase();
    const what = kind === 'white_dwarf' ? 'white dwarf' : `${CLASS_DESC[cls] || ''} ${LC_DESC[lc] || 'star'}`.trim();
    const desc = fam?.description || a?.description ||
      `${name} is ${/^[aeiou]/i.test(what) ? 'an' : 'a'} ${what}${spect ? ` (${spect})` : ''} ${fmt(dSun, dSun < 100 ? 1 : 0)} light-years from the Sun, ` +
      `about ${fmtSci(L)} times as luminous as the Sun with ${fmtSci(R)} times its radius.` +
      (planets.length ? ` It hosts ${planets.length} known exoplanet${planets.length > 1 ? 's' : ''}.` : '') +
      (mE < 6.5 ? ' It is visible to the naked eye from Earth.' : '');
    const proper = n?.[0] || (a && !a.isSun ? a.name : null);
    b = makeBody({
      id: this.starId(i), name, kind, upos: UPos.ly(x, y, z), radiusKm: R * R_SUN_KM, real: true,
      wiki: fam?.wiki || a?.wiki || (n?.[0] ? n[0] : null) || (a?.host ? a.name : null), description: desc, facts,
      color: starColorHex(T), labelPriority: clampN(Math.round(8 - mE * 0.7), 2, 9), seed: hashInts(i),
      star: { teffK: T, radiusSun: R, lumSun: L, massSun: M, spect, absMag, ci, exoplanets: planets },
      data: { index: i, hip: this.hip[i] || null, hd: n?.[3] || null, catalog: a ? (a.extra ? 'extra' : a.host ? 'exoplanet host' : 'sun') : 'HYG', subtitle: `Star · ${spect || '?'} · ${fmt(dSun, 1)} ly`, properName: proper, exoHost: host?.host || null },
    });
    this._bodyCache.set(i, b);
    return b;
  }

  /** Body for a loaded procedural star (cell, j). */
  procBody(cell, j) {
    const key = cell.key + '/' + cell.cand[j];
    let b = this._procCache.get(key);
    if (!b) {
      b = procStarBody(cell, j, this.gal);
      if (this._procCache.size > 4000) { const k0 = this._procCache.keys().next().value; if (this._procCache.get(k0) !== this._nearestProcBody) this._procCache.delete(k0); }
      this._procCache.set(key, b);
    }
    return b;
  }

  _galaxyById(id) {
    if (this.gal?.id === id) return this.gal;
    const g = this.engine.galaxies;
    const x = g?.getContext?.(id) || g?.get?.(id);
    if (x?.params && x?.frame) return x;
    if (id === MW_CONTEXT.id) return MW_CONTEXT;
    return null;
  }

  resolve(id) {
    if (!this.loaded || typeof id !== 'string') return null;
    if (id.startsWith('hyg/')) return this.getStarBody(+id.slice(4));
    if (this.idToIndex.has(id) && id !== 'sol/sun') return this.getStarBody(this.idToIndex.get(id));
    if (id.startsWith('proc/')) {
      for (const b of this._procCache.values()) if (b.id === id) return b;
      const p = parseProcStarId(id); if (!p) return null;
      return resolveProcStar(id, this._galaxyById(p.galaxyId));
    }
    return null;
  }

  // ------------------------------------------------------------------ providers
  _registerProviders() {
    const reg = this.engine.registry; if (!reg) return;
    reg.addResolver({ resolve: (id) => this.resolve(id) });
    reg.addPickProvider({ pick: (ray, ctx) => this.pick(ray, ctx) });
    reg.addSearchProvider({ search: (q, limit) => this.search(q, limit) });
    reg.addLabelProvider({ labels: (ctx) => this._labels });
    reg.addProximityProvider({ nearestKm: (ctx) => this._computeNearest(ctx).surfaceKm });
  }

  pick(ray, ctx) {
    if (!this.loaded) return null;
    const K = KM_PER_LY, c = ray.cam;
    const cx = c.ly.x + c.km.x / K, cy = c.ly.y + c.km.y / K, cz = c.ly.z + c.km.z / K;
    const dir = ray.dir, pa = ray.pixelAngle || ctx.pixelAngle;
    const cosMax = Math.cos(Math.min(40 * pa, 0.3));
    const mLim = this.U.magLimit.value + 0.3;
    let best = 1e9, bestI = -1, bestCell = null, bestJ = -1;
    const test = (x, y, z, absMag) => {
      const dx = x - cx, dy = y - cy, dz = z - cz, d = Math.hypot(dx, dy, dz);
      if (d < 1e-9) return -1;
      const cs = (dx * dir.x + dy * dir.y + dz * dir.z) / d; if (cs < cosMax) return -1;
      const m = absMag + 5 * Math.log10(d / LY_PER_PC) - 5; if (m > mLim) return -1;
      const ang = Math.acos(Math.min(1, cs)) / pa;
      return Math.max(0, ang - clampN((mLim - m) * 0.7, 0, 7)) + 0.5 + Math.max(0, m - 3) * 0.05;
    };
    const P = this.pos;
    for (let i = 0; i < this.count; i++) {
      const px = test(P[i * 4], P[i * 4 + 1], P[i * 4 + 2], P[i * 4 + 3]);
      if (px >= 0 && px < best) { best = px; bestI = i; }
    }
    if (this.proc.enabled) {
      this.proc.forEachStar((cell, j, x, y, z) => {
        if (cell.kind[j] === KIND_BH) return;
        const px = test(x, y, z, cell.absMag[j]);
        if (px >= 0 && px < best) { best = px; bestI = -1; bestCell = cell; bestJ = j; }
      });
    }
    if (bestCell) return { body: this.procBody(bestCell, bestJ), px: best };
    if (bestI >= 0) {
      const body = bestI === this.sunIndex ? (this.engine.registry.get('sol/sun') || this.getStarBody(bestI)) : this.getStarBody(bestI);
      return { body, px: best };
    }
    return null;
  }

  search(q, limit = 20) {
    if (!this.loaded || !q) return [];
    q = normalizeName(q);
    const hits = new Map(); // i -> {score, name, planet}
    const put = (i, score, name, planet = null) => { const h = hits.get(i); if (!h || h.score < score) hits.set(i, { score, name, planet }); };
    const num = /^(hip|hd|hyg|gl|gj|gliese)\s*(\d+(?:\.\d+)?)\s*([a-z])?$/.exec(q);
    if (num) {
      const n = +num[2];
      if (num[1] === 'hip' && this.hipToIndex.has(n)) put(this.hipToIndex.get(n), 10, `HIP ${n}`);
      if (num[1] === 'hd' && this.hdToIndex.has(n)) put(this.hdToIndex.get(n), 10, `HD ${n}`);
      if (num[1] === 'hyg' && n >= 0 && n < this.count) put(n, 10, this.starName(n));
    }
    for (const e of this.searchIndex) {
      const s = quickScore(e.key, q); if (!s) continue;
      const bonus = clampN((8 - this.mSun[e.i]) / 9, 0, 1) * 1.2 - (e.planet ? 0.3 : 0);
      put(e.i, s + bonus, e.planet ? e.planet.name : e.name, e.planet);
    }
    const out = [...hits.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, limit);
    return out.map(([i, h]) => {
      const id = this.starId(i);
      const dSun = Math.hypot(this.pos[i * 4], this.pos[i * 4 + 1], this.pos[i * 4 + 2]);
      if (h.planet) {
        const host = this.starName(i);
        return { id: `${id}/${h.planet.letter || ''}`, targetId: `${id}/${h.planet.letter || ''}`, name: h.planet.name, kind: 'planet', subtitle: `Exoplanet · orbits ${host} · ${fmt(dSun, 1)} ly`, score: h.score, resolve: () => this.getStarBody(i) };
      }
      return { id, name: this.starName(i), kind: /^D/.test(this._spect(i)) ? 'white_dwarf' : 'star', subtitle: `Star · ${this._spect(i) || '?'} · ${fmt(dSun, 1)} ly`, score: h.score, resolve: () => this.getStarBody(i) };
    });
  }

  _computeLabels(ctx) {
    this._labelsFrame = ctx.frame;
    const cam = this._camLy, camera = ctx.camera, inv = camera.matrixWorldInverse.elements;
    const ty = Math.tan(camera.fov * Math.PI / 360) * 1.02, tx = ty * camera.aspect;
    const mLim = this.U.magLimit.value - 0.5;
    const cand = [];
    const P = this.pos;
    const onScreen = (dx, dy, dz) => {
      const vx = inv[0] * dx + inv[4] * dy + inv[8] * dz, vy = inv[1] * dx + inv[5] * dy + inv[9] * dz, vz = inv[2] * dx + inv[6] * dy + inv[10] * dz;
      if (vz >= 0) return false; return Math.abs(vx / -vz) < tx && Math.abs(vy / -vz) < ty;
    };
    for (const i of this.labelCands) {
      const dx = P[i * 4] - cam.x, dy = P[i * 4 + 1] - cam.y, dz = P[i * 4 + 2] - cam.z, d = Math.hypot(dx, dy, dz);
      if (d < 1e-9) continue;
      const m = P[i * 4 + 3] + 5 * Math.log10(d / LY_PER_PC) - 5;
      if (m > mLim || !onScreen(dx, dy, dz)) continue;
      cand.push([m, i, null, 0]);
    }
    if (this.proc.enabled) {
      // only cells close enough that their brightest possible star could be brighter than mag 1.5
      for (const cell of this.proc.cells.values()) {
        const mb = Math.max(LEVELS[cell.level].mBright, -9);
        if (this.proc._boxDist(cam, cell.level, cell.cx, cell.cy, cell.cz) > Math.pow(10, (1.5 - mb + 5) / 5) * LY_PER_PC) continue;
        const o = cell.origin, l = cell.local;
        for (let j = 0; j < cell.n; j++) {
          if (cell.kind[j] === KIND_BH) continue;
          const dx = o[0] + l[j * 3] - cam.x, dy = o[1] + l[j * 3 + 1] - cam.y, dz = o[2] + l[j * 3 + 2] - cam.z, d = Math.hypot(dx, dy, dz);
          const m = cell.absMag[j] + 5 * Math.log10(Math.max(d, 1e-9) / LY_PER_PC) - 5;
          if (m > 1.5 || !onScreen(dx, dy, dz)) continue;
          cand.push([m, -1, cell, j]);
        }
      }
    }
    cand.sort((a, b) => a[0] - b[0]);
    const out = [];
    const max = this.opts.maxLabels;
    let nProc = 0;
    for (const [m, i, cell, j] of cand) {
      if (out.length >= max) break;
      if (cell) {
        if (nProc++ >= 15) continue;
        const b = this.procBody(cell, j);
        out.push({ id: b.id, text: b.name, upos: b.upos, kind: b.kind, priority: clampN(Math.round(5 - m * 0.6), 1, 7), color: b.color });
        continue;
      }
      if (i === this.sunIndex && Math.hypot(cam.x, cam.y, cam.z) < 0.1) continue;
      let up = this._labelUpos.get(i);
      if (!up) { up = UPos.ly(P[i * 4], P[i * 4 + 1], P[i * 4 + 2]); this._labelUpos.set(i, up); }
      out.push({ id: this.starId(i), text: this.starName(i), upos: up, kind: /^D/.test(this._spect(i)) ? 'white_dwarf' : 'star', priority: clampN(Math.round(7 - m * 0.8), 1, 9), color: starColorHex(this.teff[i] || 5000) });
    }
    this._labels = out;
  }

  dispose() {
    this.engine.scene.remove(this.mesh); this.engine.scene.remove(this.procMesh);
    this.material.dispose(); this.procMaterial.dispose(); this._clearBlackHoles();
  }
}
