// Planetary-system generation (procedural + from exoplanet catalogue entries).
// Output shape = ARCHITECTURE.md "System description". Pure module (no three.js), deterministic.
import { RNG, hashInts, hashString } from './rng.js';
import { procPlanetName, procMoonName, planetLetter, romanNumeral } from './names.js';
import { KM_PER_AU, R_SUN_KM, M_SUN_KG, M_EARTH_KG, R_EARTH_KM, R_JUPITER_KM, M_JUPITER_KG, G, J2000, DEG } from '../core/frames.js';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// ---------------------------------------------------------------- physics helpers
/** Mass (Earth) -> radius (Earth): Chen & Kipping (2017), Jovian branch anchored to Jupiter. */
export function massToRadius(me) {
  if (me < 2.04) return Math.pow(me, 0.279);
  return Math.min(0.80811 * Math.pow(me, 0.589), 11.2 * Math.pow(me / 318, -0.04)); // Neptunian / Jovian (Jupiter = 11.2)
}
/** Inverse of massToRadius (radius degenerate for giants: assume ~1 Jupiter mass-ish). */
export function radiusToMass(re) {
  if (re < 1.22) return Math.pow(re, 1 / 0.279);
  if (re < 14) return Math.pow(re / 0.80811, 1 / 0.589);
  return 320 * clamp((re - 11) / 4, 0.4, 3);
}
/** Planet equilibrium temperature (K), Bond albedo 0.3. */
export function eqTemp(lumSun, aAU, albedo = 0.3) { return 278.6 * Math.pow(Math.max(lumSun, 1e-9), 0.25) / Math.sqrt(Math.max(aAU, 1e-6)) * Math.pow(1 - albedo, 0.25); }
export function periodDays(aAU, massSun) { return 365.25 * Math.sqrt(aAU ** 3 / Math.max(massSun, 1e-3)); }
export function snowLineAU(lumSun) { return 2.7 * Math.sqrt(lumSun); }
export function habitableZoneAU(lumSun) { const s = Math.sqrt(lumSun); return [0.95 * s, 1.67 * s]; }

// ---------------------------------------------------------------- colours
function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360; s = clamp(s, 0, 1); l = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  let r, g, b;
  if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
  const hx = v => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return '#' + hx(r) + hx(g) + hx(b);
}
/** palette families: [hue, sat, light] stops, jittered per planet */
const FAMILIES = {
  gas_giant: [
    [[34, 0.55, 0.78], [28, 0.6, 0.6], [20, 0.55, 0.45], [40, 0.35, 0.85], [15, 0.6, 0.38]],   // Jupiter tans/rust
    [[45, 0.65, 0.72], [40, 0.55, 0.62], [50, 0.45, 0.8], [35, 0.5, 0.5]],                      // Saturn golds
    [[190, 0.45, 0.6], [200, 0.5, 0.45], [175, 0.35, 0.72], [210, 0.4, 0.35]],                  // teal exotic
    [[320, 0.35, 0.65], [290, 0.3, 0.5], [340, 0.45, 0.75], [270, 0.3, 0.4]],                   // rose / violet
    [[10, 0.7, 0.55], [25, 0.75, 0.65], [0, 0.6, 0.4], [35, 0.6, 0.8]],                         // vivid ochre-red
    [[95, 0.3, 0.6], [70, 0.35, 0.7], [120, 0.25, 0.45], [55, 0.4, 0.75]],                      // olive-green
  ],
  hot_jupiter: [
    [[18, 0.8, 0.4], [8, 0.85, 0.3], [30, 0.8, 0.55], [0, 0.7, 0.2]],
    [[265, 0.4, 0.3], [240, 0.35, 0.22], [285, 0.5, 0.4], [20, 0.7, 0.45]],                     // dark blue/purple (HD 189733 b-like)
    [[35, 0.6, 0.35], [20, 0.5, 0.25], [45, 0.7, 0.5]],
  ],
  ice_giant: [
    [[195, 0.6, 0.62], [190, 0.55, 0.7], [200, 0.5, 0.55]],                                      // Uranus cyan
    [[220, 0.7, 0.5], [215, 0.65, 0.6], [230, 0.6, 0.4], [210, 0.5, 0.7]],                      // Neptune blue
    [[170, 0.5, 0.6], [160, 0.45, 0.7], [180, 0.55, 0.5]],                                      // aquamarine
    [[250, 0.4, 0.6], [240, 0.45, 0.7], [260, 0.35, 0.5]],                                      // periwinkle
  ],
  earthlike: [[[215, 0.65, 0.3], [110, 0.4, 0.32], [40, 0.4, 0.55], [0, 0, 0.95]], [[205, 0.7, 0.28], [90, 0.45, 0.3], [30, 0.45, 0.45], [0, 0, 0.95]], [[220, 0.6, 0.32], [140, 0.35, 0.28], [55, 0.35, 0.5], [0, 0, 0.95]]],
  ocean: [[[210, 0.7, 0.32], [200, 0.65, 0.42], [190, 0.5, 0.55], [0, 0, 0.95]], [[195, 0.65, 0.35], [185, 0.6, 0.45], [175, 0.45, 0.6], [0, 0, 0.92]]],
  desert: [[[30, 0.55, 0.55], [22, 0.6, 0.45], [38, 0.45, 0.68], [15, 0.5, 0.35]], [[10, 0.55, 0.45], [20, 0.5, 0.55], [0, 0.5, 0.35]], [[45, 0.4, 0.62], [35, 0.45, 0.5], [50, 0.3, 0.75]]],
  rocky: [[[25, 0.15, 0.5], [30, 0.12, 0.38], [20, 0.18, 0.62]], [[10, 0.3, 0.42], [20, 0.25, 0.55], [0, 0.25, 0.3]], [[40, 0.12, 0.55], [220, 0.06, 0.45], [30, 0.15, 0.35]]],
  volcanic: [[[15, 0.25, 0.22], [10, 0.3, 0.15], [30, 0.6, 0.45], [5, 0.9, 0.5]], [[50, 0.65, 0.55], [30, 0.5, 0.4], [10, 0.45, 0.3]]],
  lava: [[[5, 0.3, 0.12], [15, 0.25, 0.18], [20, 0.95, 0.5], [35, 1, 0.6]], [[0, 0.2, 0.1], [10, 0.9, 0.45], [40, 1, 0.65]]],
  ice: [[[200, 0.25, 0.88], [195, 0.3, 0.78], [210, 0.2, 0.7], [30, 0.2, 0.65]], [[180, 0.15, 0.9], [20, 0.3, 0.7], [200, 0.2, 0.6]], [[15, 0.35, 0.65], [25, 0.4, 0.5], [200, 0.1, 0.85]]],
  moon_rocky: [[[30, 0.05, 0.55], [30, 0.06, 0.4], [35, 0.08, 0.7]], [[20, 0.15, 0.45], [25, 0.12, 0.35], [30, 0.1, 0.6]]],
  moon_icy: [[[200, 0.12, 0.85], [210, 0.1, 0.7], [30, 0.15, 0.6]], [[40, 0.2, 0.75], [30, 0.15, 0.6], [200, 0.1, 0.85]]],
  cratered: [[[30, 0.04, 0.5], [30, 0.05, 0.35], [30, 0.04, 0.65]], [[15, 0.12, 0.42], [20, 0.1, 0.3]]],
};
function palette(type, rng) {
  const fams = FAMILIES[type] || FAMILIES.rocky;
  const fam = rng.pick(fams), dh = rng.range(-12, 12), ds = rng.range(0.85, 1.2), dl = rng.range(0.92, 1.08);
  return fam.map(([h, s, l]) => hsl(h + dh + rng.range(-4, 4), s * ds, l * dl));
}

const TYPE_LABEL = {
  earthlike: 'Earth-like world', ocean: 'Ocean world', rocky: 'Rocky planet', desert: 'Desert world', ice: 'Ice world', lava: 'Lava world',
  volcanic: 'Volcanic world', gas_giant: 'Gas giant', hot_jupiter: 'Hot Jupiter', ice_giant: 'Ice giant', moon_rocky: 'Rocky moon', moon_icy: 'Icy moon', cratered: 'Cratered world',
};

/** Choose a render type from equilibrium temperature & mass/radius (Earth units). */
export function chooseType(teq, me, re, rng) {
  if (me >= 50 || re >= 6) return teq > 1000 ? 'hot_jupiter' : 'gas_giant';
  if (me >= 6 || re >= 2.0) return teq > 1000 ? 'hot_jupiter' : 'ice_giant';
  if (me < 0.02) return teq < 170 ? 'ice' : 'cratered';
  if (teq > 1300) return 'lava';
  if (teq > 800) return rng.chance(0.5) ? 'volcanic' : 'lava';
  if (teq > 330) { const r = rng.next(); return r < 0.4 ? 'desert' : r < 0.75 ? 'rocky' : 'volcanic'; }
  if (teq >= 175) {
    if (me >= 0.3 && me <= 5) { const r = rng.next(); return r < 0.15 ? 'earthlike' : r < 0.4 ? 'ocean' : r < 0.65 ? 'desert' : 'rocky'; }
    return rng.chance(0.5) ? 'rocky' : 'desert';
  }
  if (teq >= 140) return rng.chance(0.6) ? 'rocky' : (rng.chance(0.5) ? 'ice' : 'desert');
  return rng.chance(0.85) ? 'ice' : 'cratered';
}

const ATMOS = {
  earthlike: ['#7fb2ff', 1.0], ocean: ['#76b6ff', 1.1], desert: ['#e8b884', 0.6], rocky: ['#c9b6a0', 0.25], volcanic: ['#ffa060', 0.5],
  lava: ['#ff6a30', 0.8], ice: ['#c4e2ff', 0.3], gas_giant: null, ice_giant: ['#9fe4ff', 1.0], hot_jupiter: ['#ff8a4a', 1.2],
};

function renderSpec(type, rng, teq, seed, radiusKm) {
  const colors = palette(type, rng);
  const r = { type, colors, seed };
  let atm = ATMOS[type];
  if (type === 'gas_giant') atm = [colors[0], 0.8];
  if (type === 'rocky' && !rng.chance(0.4)) atm = null;
  if (atm) r.atmosphere = { color: atm[0], strength: +(atm[1] * rng.range(0.8, 1.2)).toFixed(2) };
  if (type === 'earthlike' || type === 'ocean') r.clouds = true;
  else if (type === 'desert' || type === 'volcanic') r.clouds = rng.chance(0.3);
  if (type === 'lava') r.emissive = rng.pick(['#ff5a1a', '#ff7a20', '#ff4010']);
  if (type === 'volcanic') r.emissive = '#ff6020';
  if (type === 'hot_jupiter') r.emissive = teq > 2000 ? '#ffb060' : teq > 1400 ? '#ff7a30' : '#c04020';
  if (type === 'gas_giant' || type === 'hot_jupiter' || type === 'ice_giant') r.oblateness = +rng.range(0.01, type === 'gas_giant' ? 0.09 : 0.04).toFixed(3);
  if ((type === 'gas_giant' && rng.chance(0.35)) || (type === 'ice_giant' && rng.chance(0.25))) {
    const inner = radiusKm * rng.range(1.15, 1.5), outer = radiusKm * rng.range(1.9, 2.6);
    const rc = type === 'gas_giant' ? hsl(rng.range(25, 50), rng.range(0.25, 0.5), rng.range(0.6, 0.8)) : hsl(rng.range(180, 230), rng.range(0.1, 0.3), rng.range(0.55, 0.75));
    r.ring = { innerKm: Math.round(inner), outerKm: Math.round(outer), color: rc, opacity: +rng.range(0.35, 0.9).toFixed(2) };
  }
  return r;
}

// ---------------------------------------------------------------- formatting
const fmt = (x, d = 2) => { const a = Math.abs(x); if (a >= 1e5 || (a > 0 && a < 1e-3)) return x.toExponential(1).replace('e+', '×10^'); return (+x.toFixed(d)).toLocaleString('en-US'); };
function fmtPeriod(days) { if (days < 2) return `${fmt(days * 24, 1)} h`; if (days < 800) return `${fmt(days, 1)} days`; return `${fmt(days / 365.25, 1)} years`; }
function fmtMass(me) { return me >= 30 ? `${fmt(me * M_EARTH_KG / M_JUPITER_KG, 2)} M♃` : `${fmt(me, 2)} M⊕`; }
function fmtRadius(km) { return km >= 0.4 * R_JUPITER_KM ? `${fmt(km / R_JUPITER_KM, 2)} R♃` : km >= 2000 ? `${fmt(km / R_EARTH_KM, 2)} R⊕` : `${fmt(km, 0)} km`; }
function fmtTemp(k) { return `${Math.round(k)} K (${Math.round(k - 273.15)} °C)`; }

// ---------------------------------------------------------------- orientation
/** Orbit normal (world frame) -> ecliptic inclination & node (deg). World->ecliptic: (x, -z, y). */
function normalToElements(n) {
  const ex = n[0], ey = -n[2], ez = n[1];
  const i = Math.acos(clamp(ez, -1, 1)) / DEG;
  let node = Math.atan2(ex, -ey) / DEG; if (node < 0) node += 360;
  return { i, node };
}
function randUnit(rng) { return rng.unitVector(); }
function perturb(n, rng, sigmaDeg) {
  const t = randUnit(rng), s = Math.abs(rng.normal()) * sigmaDeg * DEG;
  // remove component along n
  const d = t[0] * n[0] + t[1] * n[1] + t[2] * n[2];
  let p = [t[0] - d * n[0], t[1] - d * n[1], t[2] - d * n[2]]; const l = Math.hypot(...p) || 1; p = p.map(v => v / l);
  return [n[0] * Math.cos(s) + p[0] * Math.sin(s), n[1] * Math.cos(s) + p[1] * Math.sin(s), n[2] * Math.cos(s) + p[2] * Math.sin(s)];
}
/** Orbit normal given line of sight (unit, Sun->star, world) and sky inclination (deg, 90 = edge-on) and position angle. */
function normalFromSky(los, inclDeg, pa) {
  let e1 = Math.abs(los[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const d = e1[0] * los[0] + e1[1] * los[1] + e1[2] * los[2];
  e1 = [e1[0] - d * los[0], e1[1] - d * los[1], e1[2] - d * los[2]]; const l = Math.hypot(...e1); e1 = e1.map(v => v / l);
  const e2 = [los[1] * e1[2] - los[2] * e1[1], los[2] * e1[0] - los[0] * e1[2], los[0] * e1[1] - los[1] * e1[0]];
  const ci = Math.cos(inclDeg * DEG), si = Math.sin(inclDeg * DEG), cp = Math.cos(pa), sp = Math.sin(pa);
  return [0, 1, 2].map(k => -los[k] * ci + si * (cp * e1[k] + sp * e2[k]));
}

// ---------------------------------------------------------------- moons
function makeMoons(planet, pMassKg, pRadiusKm, aAU, starMassSun, teq, rng, real) {
  const isGiant = planet.render.type === 'gas_giant' || planet.render.type === 'ice_giant' || planet.render.type === 'hot_jupiter';
  let n;
  if (planet.render.type === 'gas_giant') n = rng.int(2, 12);
  else if (isGiant) n = rng.int(2, 8);
  else if (pRadiusKm < 1500) n = rng.chance(0.15) ? 1 : 0;
  else { const r = rng.next(); n = r < 0.55 ? 0 : r < 0.85 ? 1 : 2; }
  if (!n) return [];
  const hill = aAU * KM_PER_AU * Math.cbrt(pMassKg / (3 * starMassSun * M_SUN_KG));
  const roche = 2.5 * pRadiusKm;
  const inner = Math.max(roche * 1.2, (planet.render.ring?.outerKm || 0) * 1.15, pRadiusKm * 2.2);
  const outer = 0.5 * hill;
  if (outer < inner * 1.3) return [];
  const moons = [];
  let a = inner * rng.range(1.0, isGiant ? 2.5 : 6);
  const GM = G * pMassKg;
  for (let j = 0; j < n && a < outer; j++) {
    const ms = hashInts(planet.seed, j, 0x6d6f6f6e);
    const mr = new RNG(ms);
    let rKm;
    if (isGiant) rKm = j < 5 && mr.chance(0.55) ? mr.logRange(400, 2700) : mr.logRange(12, 400);
    else rKm = pRadiusKm * mr.range(0.04, 0.3);
    rKm = Math.min(rKm, pRadiusKm * 0.45);
    const icy = teq < 170;
    let type;
    if (isGiant && j === 0 && rKm > 800 && mr.chance(0.3)) type = 'volcanic';
    else if (icy) { const r = mr.next(); type = r < 0.6 ? 'moon_icy' : r < 0.78 ? 'ice' : 'cratered'; }
    else type = mr.chance(0.6) ? 'moon_rocky' : 'cratered';
    if (rKm < 150) type = icy ? 'moon_icy' : 'cratered';
    const density = icy ? mr.range(1500, 2500) : mr.range(2800, 3600);
    const massKg = density * (4 / 3) * Math.PI * (rKm * 1000) ** 3;
    const P = TAU * Math.sqrt((a * 1000) ** 3 / GM) / 86400;
    const nm = procMoonName(planet.name, j, ms, { properFraction: rKm > 600 ? 0.35 : 0.08 });
    const render = renderSpec(type, mr, teq, ms, rKm);
    if (type === 'volcanic') render.emissive = '#ff8030';
    const moon = {
      id: `${planet.id}/${romanNumeral(j + 1)}`, name: nm.name, kind: 'moon', parent: planet.id, real: false,
      radiusKm: Math.round(rKm), massKg,
      orbit: {
        a: Math.round(a), aUnit: 'km', e: +Math.min(0.3, Math.abs(mr.normal()) * 0.02).toFixed(4),
        i: +(planet.orbit.i + mr.normal() * (j > 6 ? 15 : 1.5)).toFixed(3), node: +((planet.orbit.node + mr.range(-20, 20) + 360) % 360).toFixed(3),
        peri: +mr.range(0, 360).toFixed(2), M0: +mr.range(0, 360).toFixed(2), epochJD: J2000, periodDays: P, frame: 'ecliptic',
      },
      rotationPeriodH: P * 24, axialTiltDeg: +mr.range(0, 3).toFixed(2), render, eqTempK: Math.round(teq),
      description: `${nm.proper ? `${nm.name} (${nm.designation})` : nm.name} is a ${TYPE_LABEL[type].toLowerCase()} orbiting ${planet.name}${real ? '' : ' (procedurally generated)'}.`,
      wiki: null,
      facts: [['Type', TYPE_LABEL[type]], ['Radius', fmtRadius(rKm)], ['Orbit', `${fmt(a, 0)} km`], ['Orbital period', fmtPeriod(P)], ...(nm.proper ? [['Designation', nm.designation]] : [])],
    };
    moons.push(moon);
    a *= mr.range(1.35, 2.1);
  }
  return moons;
}

// ---------------------------------------------------------------- planet builder
function buildPlanet({ starBody, k, letter, name, designation, proper, aAU, e, iDeg, nodeDeg, me, re, teq, type, rng, seed, real, extraFacts = [], extraDesc = '' }) {
  const s = starBody.star || {};
  const M = s.massSun || 1;
  const radiusKm = re * R_EARTH_KM, massKg = me * M_EARTH_KG;
  const P = periodDays(aAU, M);
  const isGiant = type === 'gas_giant' || type === 'ice_giant' || type === 'hot_jupiter';
  const locked = aAU < (isGiant ? 0.06 : 0.25) * Math.cbrt(M);
  let rot = locked ? P * 24 : isGiant ? rng.range(8, 18) : rng.logRange(10, 90);
  if (!locked && rng.chance(0.08)) rot = -rot;
  let tilt = locked ? rng.range(0, 2) : Math.min(60, Math.abs(rng.normal()) * 18);
  if (!locked && rng.chance(0.04)) tilt = rng.range(80, 100);
  const render = renderSpec(type, rng, teq, seed, radiusKm);
  const id = `${starBody.id}/${letter}`;
  const label = TYPE_LABEL[type];
  const hz = habitableZoneAU(s.lumSun || 1);
  const planet = {
    id, name, kind: 'planet', parent: starBody.id, real: !!real, radiusKm: Math.round(radiusKm), massKg,
    orbit: { a: aAU, aUnit: 'AU', e: +e.toFixed(4), i: +iDeg.toFixed(3), node: +nodeDeg.toFixed(3), peri: +rng.range(0, 360).toFixed(2), M0: +rng.range(0, 360).toFixed(2), epochJD: J2000, periodDays: P, frame: 'ecliptic' },
    rotationPeriodH: +rot.toFixed(3), axialTiltDeg: +tilt.toFixed(2), render, eqTempK: Math.round(teq), seed, wiki: null,
    moons: [],
  };
  const inHz = aAU >= hz[0] && aAU <= hz[1];
  planet.description = (extraDesc ? extraDesc + ' ' : '') +
    `${extraDesc ? 'It' : proper ? `${name} (${designation})` : name} is ${/^[AEIOU]/.test(label) ? 'an' : 'a'} ${label.toLowerCase()} orbiting ${starBody.name} at ${fmt(aAU, aAU < 0.1 ? 3 : 2)} AU` +
    (inHz ? ', inside the habitable zone' : '') + `, with an equilibrium temperature of about ${Math.round(teq)} K.` + (real ? '' : ' Procedurally generated.');
  planet.moons = makeMoons(planet, massKg, radiusKm, aAU, M, teq, rng, false);
  planet.facts = [
    ['Type', label], ['Mass', fmtMass(me)], ['Radius', fmtRadius(radiusKm)], ['Semi-major axis', `${fmt(aAU, aAU < 0.1 ? 4 : 3)} AU`],
    ['Orbital period', fmtPeriod(P)], ['Eccentricity', fmt(e, 3)], ['Equilibrium temp.', fmtTemp(teq)],
    ['Day length', locked ? 'Tidally locked' : `${fmt(Math.abs(rot), 1)} h${rot < 0 ? ' (retrograde)' : ''}`], ['Moons', String(planet.moons.length)],
    ...(inHz ? [['Habitable zone', 'Yes']] : []), ...(proper ? [['Designation', designation]] : []), ...extraFacts,
  ];
  return planet;
}

function starSeed(starBody) { return (starBody.seed ?? hashString(starBody.id || starBody.name || 'star')) >>> 0; }
function systemNormal(starBody, rng) { return rng.unitVector(); }

// ---------------------------------------------------------------- procedural systems
/** Deterministic procedural planetary system for a star Body. */
export function generateSystem(starBody, opts = {}) {
  const s = starBody.star || {};
  const M = clamp(s.massSun ?? 1, 0.05, 150), L = Math.max(s.lumSun ?? 1, 1e-6), Rs = s.radiusSun ?? 1;
  const seed = starSeed(starBody);
  const rng = new RNG(hashInts(seed, 0x53595354));
  const kind = starBody.kind;
  let lambda;
  if (kind === 'black_hole') lambda = 0;
  else if (kind === 'neutron_star') lambda = 0.25;
  else if (kind === 'white_dwarf') lambda = 0.45;
  else {
    lambda = clamp(0.8 + 3.2 * Math.sqrt(M), 1, 8);
    if (M > 15) lambda *= 0.4;
    if (Rs > 10) lambda *= 0.5; // evolved giants have engulfed inner worlds
  }
  const n = Math.min(rng.poisson(lambda), 11);
  const out = { planets: [], belts: [], real: false };
  if (n === 0 && kind !== 'star') return out;

  const snow = snowLineAU(L);
  const innerEdge = Math.max(0.008, Rs * R_SUN_KM / KM_PER_AU * (Rs > 10 ? 4 : 3), 0.02 * Math.sqrt(L) * (L > 1e4 ? 2 : 1));
  const normal = systemNormal(starBody, rng);
  let a = Math.max(innerEdge * 1.4, rng.logRange(0.03, 0.4) * Math.sqrt(Math.max(M, 0.1)) * (L > 50 ? Math.sqrt(L / 50) : 1));
  if (kind === 'neutron_star' || kind === 'white_dwarf') a = rng.range(0.2, 2.5);
  const sName = starBody.name;
  const kinds = [];
  for (let k = 0; k < n; k++) {
    const pSeed = hashInts(seed, k, 0x504c4e54);
    const pr = new RNG(pSeed);
    const teq = eqTemp(L, a);
    let me;
    const giantP = clamp(0.18 + 0.32 * Math.log2(M + 1), 0.08, 0.6);
    if (a > snow * 25) me = pr.logRange(0.003, 0.6);
    else if (a > snow * 0.9) {
      const r = pr.next();
      me = r < giantP ? pr.logRange(40, 1800) : r < giantP + 0.3 ? pr.logRange(8, 40) : pr.logRange(0.05, 5);
    } else if (k === 0 && a < 0.1 && pr.chance(0.012 * M + (M > 0.8 ? 0.01 : 0))) me = pr.logRange(80, 3000);
    else me = pr.chance(0.2) ? pr.logRange(3, 18) : pr.logRange(0.03, 7);
    if (kind === 'neutron_star') me = pr.logRange(0.01, 4);
    let re = massToRadius(me);
    if (me > 50 && teq > 1000) re *= clamp(1 + 0.35 * (teq - 1000) / 1000, 1, 1.8);
    if (teq < 150 && me < 6) re *= 1.1;
    const type = chooseType(teq, me, re, pr);
    const nm = procPlanetName(sName, k, pSeed, { properFraction: type === 'earthlike' ? 0.75 : type === 'ocean' ? 0.4 : 0.15 });
    const ecc = a < 0.08 ? Math.abs(pr.normal()) * 0.01 : pr.chance(0.12) ? pr.range(0.1, 0.45) : Math.abs(pr.normal()) * 0.04;
    const pn = perturb(normal, pr, 2.0);
    const { i, node } = normalToElements(pn);
    out.planets.push(buildPlanet({ starBody, k, letter: planetLetter(k), name: nm.name, designation: nm.designation, proper: nm.proper, aAU: +a.toPrecision(5), e: Math.min(ecc, 0.6), iDeg: i, nodeDeg: node, me, re, teq, type, rng: pr, seed: pSeed, real: false }));
    kinds.push(type);
    a *= rng.chance(0.15) ? rng.range(2.2, 3.5) : rng.range(1.4, 2.2);
  }

  // belts
  const ps = out.planets;
  const isGiant = t => t === 'gas_giant' || t === 'ice_giant' || t === 'hot_jupiter';
  const firstGiant = ps.find((p, k) => isGiant(kinds[k]) && p.orbit.a > snow * 0.8);
  if (kind === 'star' && rng.chance(0.75)) {
    const lastInner = ps.filter(p => p.orbit.a < (firstGiant ? firstGiant.orbit.a : snow)).at(-1);
    const inner = Math.max((lastInner?.orbit.a || innerEdge) * 1.3, snow * 0.55);
    const outer = Math.min(firstGiant ? firstGiant.orbit.a / 1.45 : snow * 1.3, snow * 1.3);
    if (outer > inner * 1.15) out.belts.push({ innerAU: +inner.toPrecision(4), outerAU: +outer.toPrecision(4), count: rng.int(1500, 4000), kind: 'asteroid' });
  }
  const last = ps.at(-1);
  if (last && rng.chance(kind === 'star' ? 0.65 : 0.3)) {
    const inner = Math.max(last.orbit.a * rng.range(1.3, 1.6), snow * 6);
    out.belts.push({ innerAU: +inner.toPrecision(4), outerAU: +(inner * rng.range(1.4, 2.0)).toPrecision(4), count: rng.int(2500, 5000), kind: 'kuiper' });
  }
  return out;
}

// ---------------------------------------------------------------- real exoplanet systems
/** System description built from starBody.star.exoplanets (catalogue values; gaps filled sensibly). */
export function systemFromExoplanets(starBody) {
  const s = starBody.star || {};
  const list = (s.exoplanets || []).slice();
  const M = clamp(s.massSun ?? 1, 0.05, 150), L = Math.max(s.lumSun ?? 1, 1e-6);
  const seed = starSeed(starBody);
  const rng = new RNG(hashInts(seed, 0x45584f));
  const out = { planets: [], belts: [], real: true };
  if (!list.length) return out;
  const p = starBody.upos?.ly; let los = p ? [p.x, p.y, p.z] : [1, 0, 0]; const ll = Math.hypot(...los) || 1; los = los.map(v => v / ll);
  const pa = rng.range(0, TAU);
  const items = list.map((pl, k) => {
    let a = pl.a_au, P = pl.per_d;
    if (!(a > 0) && P > 0) a = Math.cbrt(M * (P / 365.25) ** 2);
    if (!(a > 0)) a = 0.05 * (k + 1);
    return { pl, a };
  }).sort((x, y) => x.a - y.a);
  items.forEach(({ pl, a }, k) => {
    const letter = pl.letter || planetLetter(k);
    const pSeed = hashInts(seed, hashString(letter), 0x504c);
    const pr = new RNG(pSeed);
    let me = pl.masse > 0 ? pl.masse : null, re = pl.rade > 0 ? pl.rade : null;
    if (me == null && re != null) me = radiusToMass(re);
    if (re == null && me != null) re = massToRadius(me);
    if (me == null) { me = pr.logRange(1, 20); re = massToRadius(me); }
    const teq = pl.eqt > 0 ? pl.eqt : eqTemp(L, a);
    const type = chooseType(teq, me, re, pr);
    const transit = /transit/i.test(pl.disc_method || '');
    const incl = pl.incl != null ? pl.incl : transit ? pr.range(87, 90) : pr.range(20, 90);
    const n = normalFromSky(los, incl, pa + pr.normal() * 0.02);
    const { i, node } = normalToElements(n);
    const e = pl.e != null ? pl.e : Math.abs(pr.normal()) * 0.03;
    const extraFacts = [];
    if (pl.disc_year) extraFacts.push(['Discovered', `${pl.disc_year}${pl.disc_method ? ' (' + pl.disc_method + ')' : ''}`]);
    const name = pl.name || `${starBody.name} ${letter}`;
    const planet = buildPlanet({ starBody, k, letter, name, designation: name, proper: false, aAU: a, e: clamp(e, 0, 0.97), iDeg: i, nodeDeg: node, me, re, teq, type, rng: pr, seed: pSeed, real: true, extraFacts,
      extraDesc: `${name} is a confirmed exoplanet${pl.disc_year ? `, discovered in ${pl.disc_year}${pl.disc_method ? ' by the ' + pl.disc_method.toLowerCase() + ' method' : ''}` : ''}.` });
    if (pl.per_d > 0) planet.orbit.periodDays = pl.per_d;
    const isGiant = type === 'gas_giant' || type === 'ice_giant' || type === 'hot_jupiter';
    if (!isGiant) planet.moons = [];
    planet.facts = planet.facts.map(f => f[0] === 'Moons' ? ['Moons', planet.moons.length ? `${planet.moons.length} (hypothetical)` : '0'] : f);
    out.planets.push(planet);
  });
  return out;
}

/** Convenience: real exoplanets if known, otherwise (if opts.procedural !== false) a procedural system. */
export function systemFor(starBody, opts = {}) {
  if (starBody.star?.exoplanets?.length) return systemFromExoplanets(starBody);
  if (opts.procedural === false) return { planets: [], belts: [], real: true };
  return generateSystem(starBody, opts);
}
