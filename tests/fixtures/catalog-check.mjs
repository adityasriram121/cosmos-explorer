// Validates the curated catalogues in src/data/*.js against the ARCHITECTURE.md contracts.
// Usage:  node tests/fixtures/catalog-check.mjs [--wiki]
//   --wiki  also checks every `wiki` title exists on English Wikipedia (network).
// Exits non-zero if any error is found.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (f) => import(pathToFileURL(path.join(root, 'src/data', f)).href);

const errors = [], warnings = [];
const err = (m) => errors.push(m), warn = (m) => warnings.push(m);
const HEX = /^#[0-9a-fA-F]{6}$/;
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const allIds = new Map();

function need(obj, where, fields) {
  for (const [f, t] of Object.entries(fields)) {
    const v = obj[f];
    const ok = t === 'number' ? isNum(v) : t === 'array' ? Array.isArray(v) : t === 'string?' ? (v == null || typeof v === 'string') : typeof v === t;
    if (!ok) err(`${where}: field '${f}' expected ${t}, got ${JSON.stringify(v)}`);
  }
}
function id(o, where) {
  if (allIds.has(o.id)) err(`${where}: duplicate id ${o.id} (also in ${allIds.get(o.id)})`);
  allIds.set(o.id, where);
}
function radec(o, where) {
  if (!(o.ra >= 0 && o.ra < 360)) err(`${where}: ra out of range ${o.ra}`);
  if (!(o.dec >= -90 && o.dec <= 90)) err(`${where}: dec out of range ${o.dec}`);
}
function facts(o, where, min = 4) {
  if (!Array.isArray(o.facts)) return err(`${where}: facts missing`);
  if (o.facts.length < min || o.facts.length > 8) warn(`${where}: ${o.facts.length} facts`);
  for (const f of o.facts) if (!Array.isArray(f) || f.length !== 2 || typeof f[0] !== 'string' || typeof f[1] !== 'string') err(`${where}: bad fact ${JSON.stringify(f)}`);
}
function text(o, where) {
  if (typeof o.description !== 'string' || o.description.length < 40) err(`${where}: description too short`);
  if (typeof o.wiki !== 'string' || !o.wiki) err(`${where}: wiki missing`);
}
const wikiTitles = new Set();

// ───────── solarSystem ─────────
const ss = await imp('solarSystem.js');
{
  const S = ss.SUN; const w = 'SUN';
  need(S, w, { id: 'string', name: 'string', radiusKm: 'number', massKg: 'number', teffK: 'number', lumSun: 'number', rotationPeriodH: 'number', axialTiltDeg: 'number', description: 'string', wiki: 'string', facts: 'array' });
  id(S, w); facts(S, w); wikiTitles.add(S.wiki);
  const seeds = new Set();
  const ids = new Set([S.id, ...ss.BODIES.map(b => b.id)]);
  const RT = new Set(['earthlike', 'ocean', 'rocky', 'desert', 'ice', 'lava', 'volcanic', 'gas_giant', 'hot_jupiter', 'ice_giant', 'moon_rocky', 'moon_icy', 'cratered']);
  for (const b of ss.BODIES) {
    const w = `BODIES[${b.id}]`;
    need(b, w, { id: 'string', name: 'string', kind: 'string', parent: 'string', radiusKm: 'number', massKg: 'number', orbit: 'object', rotationPeriodH: 'number', axialTiltDeg: 'number', render: 'object', description: 'string', wiki: 'string', facts: 'array' });
    id(b, w); text(b, w); facts(b, w, b.kind === 'moon' ? 3 : 4); wikiTitles.add(b.wiki);
    if (!['planet', 'dwarf_planet', 'moon', 'comet', 'asteroid'].includes(b.kind)) err(`${w}: bad kind ${b.kind}`);
    if (!ids.has(b.parent)) err(`${w}: unknown parent ${b.parent}`);
    const o = b.orbit || {};
    need(o, `${w}.orbit`, { a: 'number', aUnit: 'string', e: 'number', i: 'number', node: 'number', peri: 'number', M0: 'number', epochJD: 'number', periodDays: 'number', frame: 'string' });
    if (!['AU', 'km'].includes(o.aUnit)) err(`${w}: bad aUnit`);
    if (!['ecliptic', 'parentEquator'].includes(o.frame)) err(`${w}: bad frame`);
    if (!(o.e >= 0 && o.e < 1)) err(`${w}: e out of range`);
    if (!(o.i >= -0.001 && o.i <= 180)) err(`${w}: i out of range`); // JPL gives Earth i = -0.0000153°
    if (!(o.periodDays > 0)) err(`${w}: periodDays must be > 0`);
    if (b.kind === 'moon' && o.aUnit !== 'km') err(`${w}: moon orbit must be km`);
    if (b.kind !== 'moon' && o.aUnit !== 'AU') err(`${w}: heliocentric orbit must be AU`);
    if (b.kind === 'planet') {
      need(o.rates || {}, `${w}.orbit.rates`, { a: 'number', e: 'number', i: 'number', node: 'number', peri: 'number' });
      need(o, `${w}.orbit`, { meanMotionDegPerCentury: 'number' });
      // Kepler III consistency: P[days] = 365.25 a^1.5 (within 1%)
      const p = 365.25 * o.a ** 1.5; if (Math.abs(p - o.periodDays) / o.periodDays > 0.01) err(`${w}: period ${o.periodDays} vs Kepler ${p.toFixed(1)}`);
    }
    if (b.kind === 'planet' || b.kind === 'dwarf_planet') need(b, w, { poleRaDeg: 'number', poleDecDeg: 'number' });
    const r = b.render || {};
    if (!RT.has(r.type)) err(`${w}: render.type ${r.type}`);
    if (!isNum(r.seed)) err(`${w}: render.seed missing`); else if (seeds.has(r.seed)) err(`${w}: duplicate seed ${r.seed}`); else seeds.add(r.seed);
    for (const c of r.colors || []) if (!HEX.test(c)) err(`${w}: bad colour ${c}`);
    if (!r.texture && !(r.colors && r.colors.length >= 2)) err(`${w}: needs texture or ≥2 colours`);
    if (r.atmosphere && (!HEX.test(r.atmosphere.color) || !isNum(r.atmosphere.strength))) err(`${w}: bad atmosphere`);
    if (r.ring) need(r.ring, `${w}.ring`, { innerKm: 'number', outerKm: 'number', color: 'string', opacity: 'number' });
  }
  // Earth position sanity: at J2000 the heliocentric ecliptic longitude of Earth ≈ 100.5°
  const E = ss.BODIES.find(b => b.id === 'sol/earth').orbit;
  const L = (E.node + E.peri + E.M0) % 360; if (Math.abs(L - 100.46) > 0.01) err(`Earth mean longitude ${L}`);
}

// ───────── galaxies ─────────
const gx = await imp('galaxies.js');
{
  const MODELS = new Set(['spiral', 'barred', 'lenticular', 'elliptical', 'irregular', 'dwarf_sph']);
  const gids = new Set(gx.GALAXIES.map(g => g.id));
  for (const g of gx.GALAXIES) {
    const w = `GALAXIES[${g.id}]`;
    need(g, w, { id: 'string', name: 'string', altNames: 'array', ra: 'number', dec: 'number', distLy: 'number', morph: 'string', model: 'string', diameterLy: 'number', inclinationDeg: 'number', positionAngleDeg: 'number', absMag: 'number', group: 'string?', description: 'string', wiki: 'string', facts: 'array' });
    id(g, w); radec(g, w); text(g, w); facts(g, w); wikiTitles.add(g.wiki);
    if (!g.id.startsWith('gal/')) err(`${w}: id prefix`);
    if (!MODELS.has(g.model)) err(`${w}: model ${g.model}`);
    if (!(g.inclinationDeg >= 0 && g.inclinationDeg <= 90)) err(`${w}: inclination`);
    if (g.satelliteOf && !gids.has(g.satelliteOf)) err(`${w}: satelliteOf ${g.satelliteOf} missing`);
    if ((g.model === 'spiral' || g.model === 'barred') && ![1, 2, 3, 4].includes(g.arms)) err(`${w}: spiral needs arms`);
    if (g.color && !HEX.test(g.color)) err(`${w}: colour`);
  }
  const mw = gx.GALAXIES.find(g => g.id === 'gal/milky-way');
  if (!mw || mw.isMilkyWay !== true || mw.distLy !== 26670) err('Milky Way entry missing / wrong');
}

// ───────── deepSky ─────────
const dsm = await imp('deepSky.js');
{
  const SUB = { nebula: ['emission', 'planetary', 'reflection', 'supernova_remnant', 'dark'], cluster: ['open', 'globular'] };
  for (const d of dsm.DEEP_SKY) {
    const w = `DEEP_SKY[${d.id}]`;
    need(d, w, { id: 'string', name: 'string', altNames: 'array', kind: 'string', subtype: 'string', ra: 'number', dec: 'number', distLy: 'number', sizeLy: 'number', colors: 'array', description: 'string', wiki: 'string', facts: 'array' });
    id(d, w); radec(d, w); text(d, w); facts(d, w, 3); wikiTitles.add(d.wiki);
    if (!SUB[d.kind] || !SUB[d.kind].includes(d.subtype)) err(`${w}: kind/subtype ${d.kind}/${d.subtype}`);
    if (d.colors.length < 2 || d.colors.length > 4 || !d.colors.every(c => HEX.test(c))) err(`${w}: colours`);
  }
}

// ───────── blackHoles ─────────
const bh = await imp('blackHoles.js');
{
  const SUB = { black_hole: ['stellar', 'intermediate', 'supermassive'], neutron_star: ['pulsar', 'magnetar'] };
  for (const c of bh.COMPACT_OBJECTS) {
    const w = `COMPACT_OBJECTS[${c.id}]`;
    need(c, w, { id: 'string', name: 'string', altNames: 'array', kind: 'string', subtype: 'string', ra: 'number', dec: 'number', distLy: 'number', massSun: 'number', description: 'string', wiki: 'string', facts: 'array' });
    id(c, w); radec(c, w); text(c, w); facts(c, w); wikiTitles.add(c.wiki);
    if (!SUB[c.kind] || !SUB[c.kind].includes(c.subtype)) err(`${w}: kind/subtype`);
    if (c.spin != null && !(c.spin >= 0 && c.spin <= 1)) err(`${w}: spin`);
    if (c.diskColor && !HEX.test(c.diskColor)) err(`${w}: diskColor`);
  }
}

// ───────── structures ─────────
const stm = await imp('structures.js');
for (const s of stm.STRUCTURES) {
  const w = `STRUCTURES[${s.id}]`;
  need(s, w, { id: 'string', name: 'string', kind: 'string', ra: 'number', dec: 'number', distLy: 'number', radiusLy: 'number', description: 'string', wiki: 'string', facts: 'array' });
  id(s, w); radec(s, w); text(s, w); facts(s, w, 3); wikiTitles.add(s.wiki);
  if (!['galaxy_group', 'cluster', 'supercluster', 'structure', 'void'].includes(s.kind)) err(`${w}: kind`);
}

// ───────── famousStars ─────────
const fs_ = await imp('famousStars.js');
{
  const hyg = path.join(root, 'tools/raw/hygdata_v41.csv');
  let hipRows = null;
  if (fs.existsSync(hyg)) {
    hipRows = new Map();
    const lines = fs.readFileSync(hyg, 'utf8').split('\n');
    for (let k = 1; k < lines.length; k++) { const p = lines[k].split(','); if (p[1]) hipRows.set(p[1], p); }
  } else warn('HYG csv not found; HIP numbers not cross-checked');
  for (const [k, v] of Object.entries(fs_.FAMOUS_STARS)) {
    const w = `FAMOUS_STARS[${k}]`;
    if (!/^hip:\d+$/.test(k) && !/^name:/.test(k)) err(`${w}: bad key`);
    need(v, w, { name: 'string', description: 'string', wiki: 'string' });
    wikiTitles.add(v.wiki);
    if (v.facts) facts(v, w, 2);
    if (hipRows && k.startsWith('hip:') && !hipRows.has(k.slice(4))) err(`${w}: HIP not in HYG`);
  }
  for (const s of fs_.EXTRA_STARS) {
    const w = `EXTRA_STARS[${s.id}]`;
    need(s, w, { id: 'string', name: 'string', ra: 'number', dec: 'number', distLy: 'number', spect: 'string', teffK: 'number', radiusSun: 'number', massSun: 'number', lumSun: 'number', absMag: 'number', description: 'string', wiki: 'string' });
    id(s, w); radec(s, w); wikiTitles.add(s.wiki);
  }
}

// ───────── optional Wikipedia title check ─────────
if (process.argv.includes('--wiki')) {
  const titles = [...wikiTitles];
  for (let k = 0; k < titles.length; k += 50) {
    const batch = titles.slice(k, k + 50);
    const url = 'https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&titles=' + encodeURIComponent(batch.join('|'));
    let j = null;
    for (let attempt = 0; attempt < 4 && !j; attempt++) {
      if (k || attempt) await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
      const t = await (await fetch(url, { headers: { 'User-Agent': 'cosmos-explorer-catalog-check/1.0' } })).text();
      try { j = JSON.parse(t); } catch { j = null; }
    }
    if (!j) { warn(`wiki batch ${k / 50} could not be checked (rate-limited)`); continue; }
    for (const p of Object.values(j.query.pages)) if ('missing' in p) err(`wiki title missing: "${p.title}"`);
  }
}

const counts = {
  BODIES: ss.BODIES.length, planets: ss.BODIES.filter(b => b.kind === 'planet').length, dwarfs: ss.BODIES.filter(b => b.kind === 'dwarf_planet').length,
  moons: ss.BODIES.filter(b => b.kind === 'moon').length, GALAXIES: gx.GALAXIES.length, localGroup: gx.GALAXIES.filter(g => g.group === 'Local Group').length,
  DEEP_SKY: dsm.DEEP_SKY.length, COMPACT_OBJECTS: bh.COMPACT_OBJECTS.length, STRUCTURES: stm.STRUCTURES.length,
  FAMOUS_STARS: Object.keys(fs_.FAMOUS_STARS).length, EXTRA_STARS: fs_.EXTRA_STARS.length,
};
console.log(JSON.stringify(counts));
for (const w of warnings) console.log('WARN', w);
for (const e of errors) console.log('ERROR', e);
console.log(errors.length ? `FAILED: ${errors.length} error(s)` : 'OK');
process.exit(errors.length ? 1 : 0);
