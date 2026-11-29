// Compact objects: catalog entry -> render parameters + registry Body.
import { Vector3 } from 'three/webgpu';
import { makeBody } from '../core/registry.js';
import { UPos } from '../core/upos.js';
import { raDecToWorld, GALACTIC_CENTER_LY, GALACTIC_NORTH, KM_PER_AU } from '../core/frames.js';
import { RNG, hashString } from '../procedural/rng.js';

export const RS_KM_PER_MSUN = 2.953250;   // Schwarzschild radius per solar mass (km)
export const NS_RADIUS_KM = 12;

const isSgrA = o => /sgr.?a\*?|sagittarius a/i.test(`${o.id} ${o.name}`);
const isM87 = o => /m87|messier 87|p[oō]wehi/i.test(`${o.id} ${o.name}`);
const typeFact = o => (o.facts || []).find(f => f[0] === 'Type')?.[1] || '';
const isQuasar = o => o.quasar === true || /3c.?273|ton.?618|\bquasar|blazar/i.test(`${o.id} ${o.name} ${o.subtype || ''} ${typeFact(o)} ${o.description || ''}`);
const hasJet = o => /\bjets?\b/i.test(o.description || '');
const isMicroquasar = o => /grs.?1915|ss.?433|v404|microquasar|cyg.?x.?3/i.test(`${o.id} ${o.name} ${o.description || ''}`);
// Catalog convention: actively accreting systems carry a diskColor, quiescent ones don't.
const isQuiescent = o => !o.diskColor && (o.real !== false || !o.companion);

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return null;
  const n = parseInt(m[1], 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

/** Render parameters for a compact object (catalog entry or a body's data). */
export function compactParams(o) {
  const kind = o.kind || 'black_hole';
  const isNS = kind === 'neutron_star';
  const massSun = o.massSun ?? (isNS ? 1.4 : 10);
  const rsKm = RS_KM_PER_MSUN * massSun;
  const rng = new RNG(hashString(o.id || o.name || 'bh'));
  const p = {
    isNS, kind, subtype: o.subtype || (isNS ? 'pulsar' : massSun > 1e5 ? 'supermassive' : massSun > 200 ? 'intermediate' : 'stellar'),
    massSun, rsKm, rin: 3, rout: 0, diskBright: 0, diskOpacity: 0, diskTemp: 6500, tint: [1, 1, 1], beam: 3,
    jets: 0, glow: 0, glowColor: [1, 0.7, 0.45], halo: [0, 0, 0], haloFall: 1, spinRate: 5,
    nsRadiusKm: o.radiusKm && isNS ? o.radiusKm : NS_RADIUS_KM, periodS: o.periodS ?? (o.periodMs != null ? o.periodMs / 1000 : null) ?? o.data?.periodS ?? 1,
    normal: new Vector3(), magTilt: 0.6, nsColor: [6, 7.5, 10],
  };
  if (isNS) {
    const mag = p.subtype === 'magnetar';
    p.glow = mag ? 2.2 : 1.6; p.glowColor = mag ? [0.75, 0.55, 1.6] : [0.7, 0.85, 1.6];
    p.halo = mag ? [0.55, 0.3, 1.3] : [0.18, 0.28, 0.55]; p.haloFall = mag ? 0.45 : 1.1;
    p.nsColor = mag ? [7, 6, 13] : [6, 7.5, 10];
    // accreting neutron stars (X-ray binaries such as Sco X-1, Her X-1) get a disk too
    if (o.diskColor) Object.assign(p, { rin: 3, rout: 16, diskBright: 1.3, diskOpacity: 1.0, diskTemp: 9500 });
  } else {
    const s = p.subtype;
    if (s === 'supermassive') {
      if (isQuasar(o)) Object.assign(p, { rout: 26, diskBright: 3.2, diskOpacity: 1.6, diskTemp: 10500, jets: 1.2, glow: 4, glowColor: [0.8, 0.9, 1.5], halo: [0.006, 0.009, 0.018], haloFall: 0.2 });
      else if (isSgrA(o)) Object.assign(p, { rout: 16, diskBright: 0.35, diskOpacity: 0.45, diskTemp: 3600, glow: 0.4, glowColor: [1, 0.5, 0.25] });
      else if (isM87(o)) Object.assign(p, { rout: 20, diskBright: 1.8, diskOpacity: 0.9, diskTemp: 5200, jets: 0.7, glow: 1.6, glowColor: [1, 0.65, 0.35] });
      else if (o.diskColor) Object.assign(p, { rout: 20, diskBright: 1.2, diskOpacity: 1.0, diskTemp: 5600, glow: 1.0, jets: hasJet(o) ? 0.5 : 0 });
      else Object.assign(p, { rout: 14, diskBright: 0.12, diskOpacity: 0.25, diskTemp: 3200, glow: 0.15, glowColor: [1, 0.55, 0.3] }); // quiescent
    } else if (s === 'intermediate') {
      Object.assign(p, { rout: 18, diskBright: 0.9, diskOpacity: 0.8, diskTemp: 7000, glow: 0.8 });
    } else if (isQuiescent(o)) {
      Object.assign(p, { rout: 10, diskBright: 0.04, diskOpacity: 0.08, diskTemp: 3000, glow: 0 });
    } else {
      Object.assign(p, { rout: 18, diskBright: 1.6, diskOpacity: 1.1, diskTemp: 9000, glow: 1.4, glowColor: [0.75, 0.85, 1.5], jets: isMicroquasar(o) ? 0.6 : 0 });
    }
  }
  const c = hexToRgb(o.diskColor);
  if (c) { const m = Math.max(...c, 1e-3); p.tint = c.map(v => 0.45 + 0.55 * v / m); if (!isNS) p.glowColor = c.map(v => 1.5 * v / m); }
  // spin / disk axis: deterministic random from id; Sgr A* aligned with the galactic plane
  if (isSgrA(o)) p.normal.fromArray(GALACTIC_NORTH).normalize();
  else p.normal.fromArray(rng.unitVector());
  // explicit overrides (procedural bodies / tests)
  for (const k of ['rin', 'rout', 'diskBright', 'diskOpacity', 'diskTemp', 'beam', 'jets', 'glow', 'spinRate']) if (o[k] != null) p[k] = o[k];
  if (o.normal) p.normal.fromArray(o.normal).normalize();
  p.rout = Math.max(p.rout, 0);
  p.isSgrA = isSgrA(o); p.isM87 = isM87(o);
  return p;
}

function fmtMass(m) {
  if (m >= 1e9) return `${(m / 1e9).toPrecision(3)} billion M☉`;
  if (m >= 1e6) return `${(m / 1e6).toPrecision(3)} million M☉`;
  return `${m.toPrecision(3)} M☉`;
}
function fmtKm(km) {
  if (km > 0.1 * KM_PER_AU) return `${(km / KM_PER_AU).toPrecision(3)} AU (${km.toExponential(2)} km)`;
  return km >= 1e4 ? `${km.toExponential(2)} km` : `${km.toPrecision(3)} km`;
}
function fmtLy(ly) {
  if (ly >= 1e9) return `${(ly / 1e9).toPrecision(3)} billion ly`;
  if (ly >= 1e6) return `${(ly / 1e6).toPrecision(3)} million ly`;
  return `${Math.round(ly).toLocaleString('en-US')} ly`;
}
const TYPE_NAMES = { stellar: 'Stellar-mass black hole', intermediate: 'Intermediate-mass black hole', supermassive: 'Supermassive black hole', pulsar: 'Pulsar (neutron star)', magnetar: 'Magnetar (neutron star)' };

/** Build a registry Body for a catalog entry. */
export function compactBody(o, params) {
  const p = params || compactParams(o);
  const upos = p.isSgrA ? UPos.ly(...GALACTIC_CENTER_LY) : UPos.ly(...raDecToWorld(o.ra, o.dec, o.distLy));
  if (p.isM87) {
    // M87*: disk seen ~17° from face-on from Earth (EHT), jet roughly along the spin axis
    const toSun = upos.ly.clone().negate().normalize();
    const perp = new Vector3(0, 1, 0).cross(toSun).normalize();
    p.normal.copy(toSun).applyAxisAngle(perp, 17 * Math.PI / 180);
  }
  const radiusKm = p.isNS ? p.nsRadiusKm : (p.rout > 0 && p.diskBright > 0.1 ? p.rout * p.rsKm : 3 * p.rsKm);
  // catalog facts first; fill in whatever is missing
  const facts = (o.facts || []).map(f => [...f]);
  const has = (...labels) => facts.some(f => labels.includes(f[0]));
  const add = (label, value, ...aliases) => { if (!has(label, ...aliases)) facts.push([label, value]); };
  add('Type', TYPE_NAMES[p.subtype] || (p.isNS ? 'Neutron star' : 'Black hole'));
  add('Mass', fmtMass(p.massSun));
  add('Schwarzschild radius', fmtKm(p.rsKm), 'Event horizon radius');
  if (p.isNS) add('Radius', `≈${p.nsRadiusKm} km`);
  if (p.isNS && p.periodS) add('Spin period', p.periodS < 1 ? `${(p.periodS * 1000).toPrecision(3)} ms` : `${p.periodS.toPrecision(3)} s`);
  if (o.distLy != null) add('Distance', fmtLy(o.distLy));
  if (o.spin != null && !p.isNS) add('Spin (a*)', String(o.spin));
  if (o.companion) add('Companion', o.companion);
  if (o.host && !/^gal\//.test(o.host)) add('Host', o.host);
  return makeBody({
    id: o.id, name: o.name, kind: o.kind, upos, radiusKm, real: o.real ?? true, wiki: o.wiki ?? null,
    description: o.description || '', facts, color: p.isNS ? '#9fd0ff' : '#ffb070',
    labelPriority: p.subtype === 'supermassive' ? 8 : 6,
    viewDistanceKm: Math.max(25 * p.rsKm, radiusKm * 1.6, p.isNS ? 40 * p.nsRadiusKm : 0),
    seed: hashString(o.id),
    data: { subtitle: TYPE_NAMES[p.subtype] || '', altNames: o.altNames || [], massSun: p.massSun, subtype: p.subtype, compact: p },
  });
}
