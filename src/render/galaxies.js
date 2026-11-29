// GalaxyModule: Milky Way particle model, real catalog galaxies (impostors + near particle models),
// large-scale structure, and the registry providers (pick / search / labels / proximity / resolve).
//
//   const gm = new GalaxyModule(engine); engine.addModule(gm); engine.galaxies = gm; await gm.load();
//   gm.galaxyAt(worldLyVec3) -> { id, name, params, frame, center, body } | null
import * as THREE from 'three/webgpu';
import {
  instancedBufferAttribute, uniform, float, vec2, vec3, vec4, uv, dot, exp, clamp, min, max, length, smoothstep, varying,
  positionGeometry, texture, floor, mod, sqrt, abs, normalize, cameraViewMatrix, mix, select, atan, cos, sin,
} from 'three/tsl';
import { KM_PER_LY, raDecToWorld, LY_PER_PC } from '../core/frames.js';
import { UPos } from '../core/upos.js';
import { makeBody, score as nameScore, normalizeName } from '../core/registry.js';
import { MILKY_WAY, milkyWayFrame, frameFromSky, densityAt } from '../procedural/galaxyModel.js';
import { RNG, hashString } from '../procedural/rng.js';
import { MilkyWay, GalaxyParticles, uPixelAngle, uGalaxyBright, smoothstepJS } from './milkyWay.js';
import { buildGalaxyAtlas, QUAD_SCALE } from './galaxyTextures.js';
import { LargeScale } from './largeScale.js';

// Catalogs are optional at build time (written by the catalog agent); import.meta.glob tolerates absence.
const CATALOG_MODULES = import.meta.glob(['../data/galaxies.js', '../data/structures.js']);
async function loadCatalog(file, key) {
  const f = CATALOG_MODULES[`../data/${file}`];
  if (!f) return null;
  try { const m = await f(); return m[key] || m.default || null; } catch (e) { console.warn('[galaxies] failed to load', file, e); return null; }
}

const MW_ID = 'gal/milky-way';
const QUAD_KEEP = 0.85; // fraction of the impostor kept under a particle model when seen from outside
const MW_ABSMAG = -20.8;
const DISK_TYPES = new Set(['spiral', 'barred', 'lenticular', 'irregular']);
const TYPE_COLORS = { spiral: '#cfe0ff', barred: '#d6e2ff', lenticular: '#ffe6c4', elliptical: '#ffd29a', irregular: '#b9d6ff', dwarf_sph: '#e9dcc6' };
const TYPE_NAMES = { spiral: 'Spiral galaxy', barred: 'Barred spiral galaxy', lenticular: 'Lenticular galaxy', elliptical: 'Elliptical galaxy', irregular: 'Irregular galaxy', dwarf_sph: 'Dwarf spheroidal galaxy' };

export function fmtLy(ly) {
  if (ly >= 1e9) return `${(ly / 1e9).toFixed(2)} billion ly`;
  if (ly >= 1e6) return `${(ly / 1e6).toFixed(ly >= 1e8 ? 0 : 2)} million ly`;
  if (ly >= 1e4) return `${Math.round(ly).toLocaleString('en-US')} ly`;
  return `${ly.toFixed(0)} ly`;
}

/** Derive analytic-model params (galaxyModel.js) for a catalog entry. */
export function paramsFromCatalog(g) {
  let type = g.model || 'spiral';
  // Magellanic spirals (SB(s)m, e.g. the LMC): render as an off-centre bar with a single stubby arm
  const magellanic = type === 'irregular' && /^SB\(s\)m(?!.*pec)/i.test((g.morph || '').trim());
  if (magellanic) type = 'barred';
  const D = g.diameterLy || 52000 * 2 * Math.pow(10, -0.2 * ((g.absMag ?? -19) - MW_ABSMAG));
  const R = D / 2;
  const seed = hashString(g.id || g.name || 'x');
  const rng = new RNG(seed);
  const morph = (g.morph || '').trim();
  // Hubble stage from morphology, e.g. "SA(s)b", "SB(rs)bc", "Sc", "SAB(s)cd", "SB(s)m"
  const mm = morph.match(/^S(?:AB|A|B)?0?(?:\([^)]*\))?\s*:?([a-dm]{1,2})/i);
  const stage = mm ? mm[1].toLowerCase() : (type === 'irregular' ? 'm' : 'bc');
  const ST = { a: [8, 0.34], ab: [10, 0.27], b: [12, 0.22], bc: [15, 0.16], c: [18, 0.12], cd: [21, 0.08], d: [23, 0.06], dm: [25, 0.05], m: [26, 0.04] };
  const [pitch, bulge] = ST[stage] || ST.bc;
  const em = morph.match(/^c?d?E(\d)/i);
  const p = {
    type, radiusLy: R, scaleLengthLy: R / 4.2, scaleHeightLy: Math.max(120, R * 0.018),
    bulgeRadiusLy: R * (type === 'lenticular' ? 0.12 : 0.07), bulgeFrac: type === 'lenticular' ? 0.45 : bulge,
    arms: (type === 'spiral' || type === 'barred') ? (g.arms || 2) : (type === 'irregular' ? 0 : 0),
    pitchDeg: pitch, armWidth: 0.38, barLengthLy: R * 0.45, barAngleDeg: rng.range(0, 180),
    ellipticity: type === 'elliptical' ? (em ? Math.min(0.7, +em[1] / 10) : 0.2) : (type === 'dwarf_sph' ? 0.3 : 0),
    seed, localDensity: 0.004,
  };
  if (magellanic) Object.assign(p, { magellanic: true, arms: 1, pitchDeg: 24, armWidth: 0.55, bulgeFrac: 0.03, barLengthLy: R * 0.6, scaleLengthLy: R / 3.2, scaleHeightLy: R * 0.04 });
  // brightness & density scale with luminosity per area / volume
  const lum = Math.pow(10, -0.4 * ((g.absMag ?? -19) - MW_ABSMAG));
  const rr = R / MILKY_WAY.radiusLy;
  p.surfaceBrightness = Math.min(1.5, Math.max(type === 'dwarf_sph' ? 0.04 : 0.15, Math.sqrt(lum / (rr * rr)) * (type === 'dwarf_sph' ? 0.5 : 1)));
  const target = Math.min(0.02, Math.max(0.0002, 0.004 * lum / Math.pow(rr, 2.6)));
  const ref = (type === 'elliptical' || type === 'dwarf_sph') ? densityAt({ ...p, localDensity: 1 }, R * 0.3, 0, 0)
    : densityAt({ ...p, localDensity: 1 }, R * 0.5, 0, R * 0.002);
  p.localDensity = ref > 0 ? target / ref : 0.004;
  return p;
}

function hasFact(facts, re) { return facts.some(f => re.test(String(f[0]))); }

export class GalaxyModule {
  constructor(engine, opts = {}) {
    this.engine = engine;
    this.opts = opts;
    this.entries = [];      // catalog galaxies, MW at index 0
    this.byId = new Map();
    this.ready = false;
    this._camLy = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._loc = [0, 0, 0];
    this.uCamLy = uniform(new THREE.Vector3());
  }

  /** Analytic model params for a catalog-shaped entry ({ id, model, morph, diameterLy, absMag, arms }). */
  paramsFor(cat) { return paramsFromCatalog(cat); }

  async load() {
    const E = this.engine, ev = (t, f) => E.events.emit('loading', t, f);
    ev('Galaxies: catalogs', 0);
    const galaxies = this.opts.galaxies || await loadCatalog('galaxies.js', 'GALAXIES') || [];
    const structures = this.opts.structures || await loadCatalog('structures.js', 'STRUCTURES') || [];
    this.catalog = galaxies; this.structureCatalog = structures;

    this.mw = new MilkyWay(E, this.opts.mwCounts);
    this._buildEntries(galaxies);

    // impostor textures render in web workers while the main thread builds the particle models
    let texF = 0, mwF = 0;
    const report = () => ev('Galaxies', 0.05 + 0.45 * texF + 0.4 * mwF);
    const atlasDone = this._buildImpostors((f) => { texF = f; report(); });

    ev('Milky Way', 0.05);
    const yieldNow = () => new Promise(r => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
    let k = 0;
    while (!this.mw.model.step(24)) { mwF = Math.min(0.95, (k++) / 30); report(); await yieldNow(); }
    mwF = 1; report();

    // near particle models (2 slots)
    this.slots = [0, 1].map(i => {
      const model = new GalaxyParticles({ stars: 170000, glow: 6000, knots: 5000, dust: 26000, renderOrder: -16 + i * 3 });
      E.scene.add(model.group);
      return { model, entry: null, fade: 0, want: false };
    });

    ev('Large-scale structure', 0.9);
    await yieldNow();
    this.lss = new LargeScale(E, this, structures, this.opts.lss || {});
    this.lss.build();
    await atlasDone;

    this._registerProviders();
    this.ready = true;
    ev('Galaxies ready', 1);
    return this;
  }

  // ---------------------------------------------------------------- entries & bodies
  _buildEntries(galaxies) {
    const E = this.engine;
    const mwCat = galaxies.find(g => g.id === MW_ID || /milky way/i.test(g.name || '')) || {};
    const mwFrame = this.mw.frame;
    const mwD = mwCat.diameterLy || MILKY_WAY.radiusLy * 2;
    const mwEntry = {
      id: mwCat.id || MW_ID, name: mwCat.name || 'Milky Way', cat: mwCat, params: MILKY_WAY, frame: mwFrame,
      center: new THREE.Vector3(...mwFrame.center), radiusLy: MILKY_WAY.radiusLy, isMW: true, type: 'barred',
    };
    mwEntry.body = this._makeGalaxyBody(mwEntry, {
      description: mwCat.description || 'Our home galaxy: a barred spiral of some 100-400 billion stars, about 100,000 light-years across. The Sun orbits its centre at ~26,700 ly every ~230 million years.',
      wiki: mwCat.wiki || 'Milky Way', labelPriority: 10, D: mwD,
    });
    const list = [mwEntry];
    for (const g of galaxies) {
      if (g === mwCat) continue;
      if (g.ra == null || g.dec == null || !g.distLy) continue;
      const params = paramsFromCatalog(g);
      const c = raDecToWorld(g.ra, g.dec, g.distLy);
      const rng = new RNG(params.seed ^ 0x5bd1e995);
      const inc = g.inclinationDeg ?? rng.range(20, 75), pa = g.positionAngleDeg ?? rng.range(0, 180);
      const frame = frameFromSky(c, inc, pa, g.ra, g.dec, raDecToWorld);
      const e = { id: g.id, name: g.name, cat: g, params, frame, center: new THREE.Vector3(...c), radiusLy: params.radiusLy, type: params.type };
      e.body = this._makeGalaxyBody(e, { D: params.radiusLy * 2 });
      list.push(e);
    }
    this.entries = list;
    for (const e of list) { this.byId.set(e.id, e); E.registry.add(e.body); }
  }

  _makeGalaxyBody(e, { description, wiki, labelPriority, D }) {
    const g = e.cat || {};
    const facts = (g.facts || []).slice();
    if (!hasFact(facts, /type|morph/i)) facts.unshift(['Type', g.morph ? `${g.morph} (${TYPE_NAMES[e.type] || 'galaxy'})` : TYPE_NAMES[e.type] || 'Galaxy']);
    if (!hasFact(facts, /dist/i) && !e.isMW) facts.push(['Distance', fmtLy(g.distLy)]);
    if (!hasFact(facts, /diam|size/i)) facts.push(['Diameter', fmtLy(D)]);
    if (g.absMag != null && !hasFact(facts, /magn/i)) facts.push(['Absolute magnitude', g.absMag.toFixed(1)]);
    if (g.group && !hasFact(facts, /group/i)) facts.push(['Group', g.group]);
    let pr = labelPriority;
    if (pr == null) {
      const ang = D / Math.max(1, g.distLy || 1); // angular size proxy
      pr = Math.round(Math.min(9, Math.max(3, 6 + Math.log10(ang * 50) * 1.5 + (-(g.absMag ?? -18) - 18) * 0.25)));
    }
    return makeBody({
      id: e.id, name: e.name, kind: 'galaxy', upos: UPos.ly(e.center.x, e.center.y, e.center.z),
      radiusKm: (D / 2) * KM_PER_LY, real: true, wiki: wiki ?? g.wiki ?? e.name,
      description: description ?? g.description ?? '', facts, color: g.color || TYPE_COLORS[e.type] || '#cfe0ff',
      labelPriority: pr, showLabel: false, viewDistanceKm: 1.5 * D * KM_PER_LY, seed: e.params.seed || 0,
      data: { pickable: false, proximity: false, subtitle: TYPE_NAMES[e.type] || 'Galaxy', altNames: g.altNames || [], galaxy: e, provider: 'galaxies' },
    });
  }

  // ---------------------------------------------------------------- impostors (textured quads + glow sprites)
  async _buildImpostors(onProgress) {
    const E = this.engine, entries = this.entries;
    // texture tiles: unique for the largest-on-sky disk galaxies, generic per type for the rest
    const disk = entries.filter(e => DISK_TYPES.has(e.type));
    const angSize = e => e.isMW ? 1e9 : e.radiusLy / Math.max(1, e.center.length());
    disk.sort((a, b) => angSize(b) - angSize(a));
    const MAX_UNIQUE = this.opts.maxUniqueTiles ?? 21;
    const tiles = [];
    const generic = {};
    for (const t of ['spiral', 'barred', 'lenticular', 'irregular']) {
      generic[t] = { key: 'generic/' + t, params: paramsFromCatalog({ id: 'generic/' + t, model: t, diameterLy: 80000, absMag: -20, morph: t === 'irregular' ? 'IBm' : 'Sbc', arms: 2 }) };
    }
    disk.forEach((e, i) => {
      if (i < MAX_UNIQUE) { e.tileKey = e.id; tiles.push({ key: e.id, params: e.params }); }
      else { e.tileKey = generic[e.type].key; }
    });
    for (const t of Object.values(generic)) if (disk.some(e => e.tileKey === t.key)) tiles.push(t);
    const atlas = await buildGalaxyAtlas(tiles, { tile: this.opts.tileSize || 512, onProgress });
    const tex = new THREE.CanvasTexture(atlas.canvas);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
    this.atlas = atlas; this.atlasTex = tex;

    // ---- quads (disk galaxies only)
    const nQ = Math.max(2, disk.length);
    const qC = new Float32Array(nQ * 4), qU = new Float32Array(nQ * 4), qV = new Float32Array(nQ * 4), qM = new Float32Array(nQ * 4);
    disk.forEach((e, i) => {
      const h = e.radiusLy * QUAD_SCALE, f = e.frame;
      qC.set([e.center.x, e.center.y, e.center.z, h], i * 4);
      qU.set([f.u[0] * h, f.u[1] * h, f.u[2] * h, atlas.index.get(e.tileKey)], i * 4);
      qV.set([f.v[0] * h, f.v[1] * h, f.v[2] * h, (e.params.surfaceBrightness ?? 1)], i * 4);
      qM.set([0, 0, 0, 0], i * 4);
      e.quadIndex = i;
    });
    if (!disk.length) qM.fill(1);
    this.qHide = new THREE.InstancedBufferAttribute(qM, 4);
    const quadGeo = new THREE.PlaneGeometry(1, 1);
    const qm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    {
      const C = instancedBufferAttribute(new THREE.InstancedBufferAttribute(qC, 4));
      const U = instancedBufferAttribute(new THREE.InstancedBufferAttribute(qU, 4));
      const V = instancedBufferAttribute(new THREE.InstancedBufferAttribute(qV, 4));
      const M = instancedBufferAttribute(this.qHide);
      const gx = positionGeometry.x.mul(2), gy = positionGeometry.y.mul(2);
      qm.positionNode = C.xyz.add(U.xyz.mul(gx)).add(V.xyz.mul(gy)).mul(KM_PER_LY);
      const d = max(length(C.xyz.sub(this.uCamLy)), 1);
      const pxR = C.w.div(d.mul(uPixelAngle));
      const gain = varying(smoothstep(1.5, 6, pxR).mul(float(1).sub(M.x)).mul(V.w).mul(uGalaxyBright));
      const g = float(atlas.grid);
      const t = U.w; const col = mod(t, g), row = floor(t.div(g));
      const tileUV = varying(vec2(col, g.sub(1).sub(row)));
      const auv = tileUV.add(uv().clamp(0.002, 0.998)).div(g);
      this.uQuadGain = uniform(0.75);
      qm.colorNode = texture(tex, auv).rgb.mul(gain).mul(this.uQuadGain);
      qm.opacityNode = float(1);
    }
    const quads = new THREE.Mesh(quadGeo, qm);
    quads.count = nQ; quads.frustumCulled = false; quads.renderOrder = -30;
    if (!disk.length) quads.visible = false;
    this.quads = quads; this.diskEntries = disk;
    E.scene.add(quads);

    // ---- glow / point sprites (all catalog galaxies)
    const n = Math.max(2, entries.length);
    const gA = new Float32Array(n * 4), gB = new Float32Array(n * 4), gC = new Float32Array(n * 4), gD = new Float32Array(n * 4);
    const col = new THREE.Color();
    entries.forEach((e, i) => {
      const t = e.type, isE = t === 'elliptical', dsph = t === 'dwarf_sph', isDisk = DISK_TYPES.has(t);
      const D = e.radiusLy * 2;
      gA.set([e.center.x, e.center.y, e.center.z, D * (isE ? 1.0 : dsph ? 1.1 : 0.85)], i * 4);
      const q = isE ? 1 - (e.params.ellipticity || 0) : dsph ? 0.75 : t === 'irregular' ? 0.45 : t === 'lenticular' ? 0.25 : 0.16;
      gB.set([e.frame.n[0], e.frame.n[1], e.frame.n[2], q], i * 4);
      col.set(isE ? '#ffc98a' : dsph ? '#f3dcc0' : t === 'irregular' ? '#cfe0ff' : '#ffe7c8');
      const lum = Math.pow(10, -0.4 * ((e.cat.absMag ?? (e.isMW ? MW_ABSMAG : -18)) - MW_ABSMAG));
      const sb = Math.min(1.6, Math.max(0.25, Math.pow(lum, 0.25)));
      gC.set([col.r, col.g, col.b, dsph ? Math.min(0.25, 0.6 * Math.sqrt(lum)) : sb], i * 4);
      gD.set([0, isE ? 6.5 : dsph ? 2.6 : t === 'irregular' ? 3.5 : 6, isDisk ? 1 : 0, e.radiusLy * QUAD_SCALE], i * 4);
      e.glowIndex = i;
    });
    this.gHide = new THREE.InstancedBufferAttribute(gD, 4);
    const gm = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
    {
      const A = instancedBufferAttribute(new THREE.InstancedBufferAttribute(gA, 4));
      const B = instancedBufferAttribute(new THREE.InstancedBufferAttribute(gB, 4));
      const Cc = instancedBufferAttribute(new THREE.InstancedBufferAttribute(gC, 4));
      const Dd = instancedBufferAttribute(this.gHide);
      gm.positionNode = A.xyz.mul(KM_PER_LY);
      const rel = A.xyz.sub(this.uCamLy);
      const d = max(length(rel), 1);
      const truePx = A.w.div(d.mul(uPixelAngle));
      const px = clamp(truePx, 3.0, 2500);
      gm.sizeNode = px;
      const f = min(truePx.div(px), 1);
      const dotI = mix(float(0.10), float(1), f.pow(1.3));
      const quadFade = smoothstep(1.5, 6, Dd.w.div(d.mul(uPixelAngle))).mul(Dd.z);
      const haze = mix(float(1), float(0.3), quadFade);
      const I = Cc.w.mul(dotI).mul(haze).mul(float(1).sub(Dd.x)).mul(uGalaxyBright).mul(1.4);
      // projected ellipse: intrinsic axis ratio q seen at inclination
      const dirV = cameraViewMatrix.mul(vec4(rel.div(d), 0)).xyz;
      const nV = cameraViewMatrix.mul(vec4(B.xyz, 0)).xyz;
      const ci = abs(dot(nV, dirV));
      const qp = sqrt(ci.mul(ci).add(B.w.mul(B.w).mul(float(1).sub(ci.mul(ci)))));
      const npj = nV.sub(dirV.mul(dot(nV, dirV))).xy;
      const npl = length(npj);
      const minorDir = varying(select(npl.greaterThan(1e-4), npj.div(npl), vec2(1, 0)));
      const vq = varying(clamp(mix(float(1), qp, smoothstep(3, 10, truePx)), 0.06, 1));
      const vCol = varying(Cc.xyz.mul(I));
      const vK = varying(Dd.y);
      const p = uv().sub(0.5).mul(2);
      const a = dot(p, minorDir), b = dot(p, vec2(minorDir.y.negate(), minorDir.x));
      const r = sqrt(b.mul(b).add(a.div(vq).mul(a.div(vq))));
      const shape = exp(r.mul(vK).negate()).mul(float(1).sub(smoothstep(0.55, 1.0, r))).add(exp(r.mul(r).mul(-400)).mul(0.6));
      gm.colorNode = vCol.mul(shape);
      gm.opacityNode = float(1);
    }
    const glow = new THREE.Sprite(gm);
    glow.count = n; glow.frustumCulled = false; glow.renderOrder = -29;
    if (!entries.length) glow.visible = false;
    this.glow = glow;
    E.scene.add(glow);
    this.originUPos = new UPos();
  }

  /** v: particle-model fade (hides the glow dot); inside: 0..1 camera inside that galaxy's disk.
   *  Seen from outside, the smooth textured quad stays on under the particles as the unresolved light. */
  _setHide(e, v, inside = 1) {
    const vg = Math.round(v * 1000) / 1000;
    const vq = Math.round(v * (1 - (1 - inside) * QUAD_KEEP) * 1000) / 1000;
    if (e.glowIndex != null && this.gHide.array[e.glowIndex * 4] !== vg) { this.gHide.array[e.glowIndex * 4] = vg; this._gDirty = true; }
    if (e.quadIndex != null && this.qHide.array[e.quadIndex * 4] !== vq) { this.qHide.array[e.quadIndex * 4] = vq; this._qDirty = true; }
  }

  // ---------------------------------------------------------------- per frame
  update(ctx) {
    if (!this.ready) return;
    const E = this.engine, camLy = E.cam.toLy(this._camLy);
    uPixelAngle.value = ctx.pixelAngle;
    uGalaxyBright.value = E.settings.get('galaxyBrightness') ?? 1;
    this.uCamLy.value.copy(camLy);

    // impostor meshes are positioned relative to the universe origin
    E.relKm(this.originUPos, this.quads.position);
    this.glow.position.copy(this.quads.position);

    // Milky Way particle model vs impostor
    const mwE = this.entries[0];
    const dMW = camLy.distanceTo(mwE.center);
    const mwFade = 1 - smoothstepJS(0.9e6, 2.2e6, dMW);
    this.mw.update(ctx, mwFade, camLy, E.settings.get('orbitGalactic'));
    this._setHide(mwE, mwFade, this.mw.model.uInside.value);

    this._updateNear(ctx, camLy);

    if (this._gDirty) { this.gHide.needsUpdate = true; this._gDirty = false; }
    if (this._qDirty) { this.qHide.needsUpdate = true; this._qDirty = false; }

    this.lss.update(ctx, camLy, this.slots);
  }

  _updateNear(ctx, camLy) {
    // candidates: catalog galaxies (not MW) + nearby procedural galaxies, within 4 diameters
    const cands = this._cands || (this._cands = []);
    cands.length = 0;
    for (let i = 1; i < this.entries.length; i++) {
      const e = this.entries[i], D = e.radiusLy * 2, d = camLy.distanceTo(e.center);
      if (d < 4 * D) cands.push({ e, s: d / D, d, D });
    }
    this.lss.nearCandidates(camLy, cands);
    cands.sort((a, b) => a.s - b.s);
    if (cands.length > 2) cands.length = 2;
    const dt = Math.min(0.1, ctx.dt || 0.016);
    for (const sl of this.slots) {
      const c = sl.entry && cands.find(c => c.e.id === sl.entry.id);
      sl.want = !!c;
      let target = 0;
      if (c && sl.model.ready) target = 1 - smoothstepJS(2.6 * c.D, 4 * c.D, c.d);
      sl.fade += Math.sign(target - sl.fade) * Math.min(Math.abs(target - sl.fade), Math.max(dt * 1.5, c ? 0 : 0.05));
      if (c && sl.model.ready && Math.abs(target - sl.fade) > 0.3) sl.fade = target; // follow fast flights
      if (!sl.want && sl.fade <= 0 && sl.entry) { this._releaseSlot(sl); }
    }
    for (const c of cands) {
      if (this.slots.some(s => s.entry && s.entry.id === c.e.id)) continue;
      const free = this.slots.find(s => !s.entry);
      if (!free) break;
      free.entry = c.e; free.fade = 0;
      free.model.setGalaxy(c.e.params, c.e.frame, { centerUPos: UPos.ly(c.e.center.x, c.e.center.y, c.e.center.z) });
    }
    let budget = 7;
    for (const sl of this.slots) {
      if (sl.entry && !sl.model.ready && budget > 0) { const t0 = performance.now(); sl.model.step(budget); budget -= performance.now() - t0; }
      sl.model.update(this.engine, sl.fade, camLy);
      if (sl.entry) this._applyHide(sl.entry, sl.fade, sl.model.uInside.value);
    }
  }

  _releaseSlot(sl) { this._applyHide(sl.entry, 0); sl.entry = null; sl.fade = 0; sl.model.group.visible = false; }
  _applyHide(e, v, inside = 1) { if (e.lssIndex != null) this.lss.setHide(e.lssIndex, v); else this._setHide(e, v, inside); }

  // ---------------------------------------------------------------- queries
  /** Galaxy whose volume contains world point p (ly, Vector3 or [x,y,z]); smallest match wins. */
  galaxyAt(p) {
    if (!this.ready) return null;
    const P = Array.isArray(p) ? p : [p.x, p.y, p.z];
    let best = null, bestR = Infinity;
    for (const e of this.entries) {
      if (e.radiusLy >= bestR) continue;
      if (this._contains(e, P)) { best = e; bestR = e.radiusLy; }
    }
    const l = this.lss.galaxyAt(P);
    if (l && l.radiusLy < bestR) best = l;
    if (!best) return null;
    return { id: best.id, name: best.name, params: best.params, frame: best.frame, center: best.frame.center, body: best.body || null };
  }

  /** Same shape as galaxyAt(), looked up by galaxy id ('gal/...', 'pgx/<n>'); null if unknown. */
  getContext(id) {
    if (!this.ready) return null;
    let e = this.byId.get(id);
    if (!e) { const m = /^pgx\/(\d+)$/.exec(id || ''); if (m && +m[1] < this.lss.count) e = this.lss.entry(+m[1]); }
    if (!e) return null;
    return { id: e.id, name: e.name, params: e.params, frame: e.frame, center: e.frame.center, body: e.body || null };
  }

  _contains(e, P) {
    const dx = P[0] - e.center.x, dy = P[1] - e.center.y, dz = P[2] - e.center.z;
    const R = e.radiusLy;
    if (dx * dx + dy * dy + dz * dz > R * R * 1.44) return false;
    const l = e.frame.worldToLocal(P, this._loc), pr = e.params;
    const t = pr.type;
    if (t === 'elliptical' || t === 'dwarf_sph') { const q = 1 - (pr.ellipticity || 0); return Math.hypot(l[0], l[1], l[2] / q) < R; }
    const thick = t === 'irregular' ? R * 0.3 : Math.max((pr.scaleHeightLy || 1000) * 5, R * 0.06);
    return Math.hypot(l[0], l[1]) < R * 1.1 && Math.abs(l[2]) < thick;
  }

  /** Distance (ly) from camera to the "surface" of a galaxy (0 inside). */
  _surfaceLy(e, camLy) {
    const d = camLy.distanceTo(e.center), R = e.radiusLy;
    if (d > R * 3) return d - R;
    const l = e.frame.worldToLocal([camLy.x, camLy.y, camLy.z], this._loc), pr = e.params, t = pr.type;
    if (t === 'elliptical' || t === 'dwarf_sph') return Math.max(0, Math.hypot(l[0], l[1], l[2] / (1 - (pr.ellipticity || 0))) - R);
    const thick = t === 'irregular' ? R * 0.25 : Math.max((pr.scaleHeightLy || 1000) * 3, R * 0.03);
    return Math.hypot(Math.max(0, Math.hypot(l[0], l[1]) - R), Math.max(0, Math.abs(l[2]) - thick));
  }

  // ---------------------------------------------------------------- providers
  _registerProviders() {
    const R = this.engine.registry, self = this;
    const dir = new THREE.Vector3(), rel = new THREE.Vector3();

    R.addPickProvider({
      pick(ray, ctx) {
        if (!self.ready) return null;
        const camLy = self.engine.cam.toLy(self._camLy);
        let best = null, bestPx = Infinity;
        for (const e of self.entries) {
          rel.subVectors(e.center, camLy); const d = rel.length();
          if (d < e.radiusLy * 1.05) continue; // inside: not pickable
          const cosA = rel.dot(ray.dir) / d; if (cosA < 0.5) continue;
          const ang = Math.acos(Math.min(1, cosA));
          const angR = Math.max(Math.atan(e.radiusLy * 0.6 / d), 5 * ray.pixelAngle);
          const px = Math.max(0, ang - angR) / ray.pixelAngle - (e.body.labelPriority || 5) * 0.05;
          if (px < bestPx) { bestPx = px; best = e.body; }
        }
        const s = self.lss.pickStructure(ray, camLy);
        if (s && s.px < bestPx) { bestPx = s.px; best = s.body; }
        const l = self.lss.pick(ray, camLy);
        if (l && l.px < bestPx) { bestPx = l.px; best = l.body; }
        return best ? { body: best, px: bestPx } : null;
      },
    });

    R.addSearchProvider({
      search(q, limit) {
        const out = [];
        const consider = (body, names, kind, subtitle) => {
          let s = 0; for (const n of names) s = Math.max(s, nameScore(normalizeName(n), q));
          if (s > 0) out.push({ id: body.id, name: body.name, kind, subtitle, score: s + 0.4, priority: body.labelPriority ?? 0, resolve: () => body });
        };
        for (const e of self.entries) consider(e.body, [e.name, ...((e.cat && e.cat.altNames) || [])], 'galaxy', e.body.data.subtitle);
        for (const s of self.lss.structureBodies) consider(s, [s.name, ...(s.data.altNames || [])], s.kind, s.data.subtitle);
        out.sort((a, b) => b.score - a.score);
        return out.slice(0, limit);
      },
    });

    R.addLabelProvider({
      labels(ctx) {
        if (!self.ready) return [];
        const camLy = self.engine.cam.toLy(self._camLy);
        const out = self._labels || (self._labels = []); out.length = 0;
        const fwd = ctx.camera.getWorldDirection(dir);
        for (const e of self.entries) {
          rel.subVectors(e.center, camLy); const d = rel.length();
          if (d < e.radiusLy * 1.2) continue;
          if (rel.dot(fwd) <= 0) continue;
          const px = e.radiusLy / d / ctx.pixelAngle;
          const pr = e.body.labelPriority;
          if (px < 4 && !(pr >= 8 && d < 6e7) && !(pr >= 6 && d < 1.5e7)) continue;
          if (px > ctx.height * 3) continue;
          out.push({ id: e.id, text: e.name, upos: e.body.upos, kind: 'galaxy', priority: pr + Math.min(2, Math.log10(1 + px) * 0.5), color: e.body.color });
        }
        self.lss.labels(ctx, camLy, fwd, out);
        if (out.length > 150) { out.sort((a, b) => b.priority - a.priority); out.length = 150; }
        return out;
      },
    });

    R.addProximityProvider({
      nearestKm(ctx) {
        if (!self.ready) return Infinity;
        const camLy = self.engine.cam.toLy(self._camLy);
        let m = Infinity;
        for (const e of self.entries) {
          let s = self._surfaceLy(e, camLy);
          if (s <= 0) s = Math.max(150, (e.params.scaleHeightLy || 1000) * 0.3); // inside: stars agent takes over locally
          if (s < m) m = s;
        }
        const l = self.lss.nearestLy(camLy);
        if (l < m) m = l;
        return m * KM_PER_LY;
      },
    });

    R.addResolver({ resolve(id) { if (self.byId.has(id)) return self.byId.get(id).body; return self.lss.resolve(id); } });
  }
}
