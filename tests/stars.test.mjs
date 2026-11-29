// Node unit tests for the procedural generators:  node tests/stars.test.mjs
import assert from 'node:assert/strict';
import { generateSystem, systemFromExoplanets, systemFor, massToRadius, eqTemp } from '../src/procedural/systemGen.js';
import { procStarName, pronounceable, romanNumeral, planetLetter } from '../src/procedural/names.js';
import { generateCell, resolveProcStar, procStarBody, parseProcStarId, MW_CONTEXT, LEVELS, LEVEL_FRACTIONS, populationSummary, ProcStarField, spectralType, bolometricCorrection } from '../src/procedural/starSectors.js';
import { RNG } from '../src/procedural/rng.js';
import { UPos } from '../src/core/upos.js';

let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const star = (o = {}) => ({ id: 'test/star', name: 'Testar', kind: 'star', seed: 12345, upos: UPos.ly(10, 2, -5), star: { teffK: 5772, radiusSun: 1, lumSun: 1, massSun: 1, spect: 'G2V', absMag: 4.83, exoplanets: [] }, ...o });

t('names deterministic & pronounceable', () => {
  assert.equal(procStarName(42).name, procStarName(42).name);
  const r = new RNG(7); for (let k = 0; k < 200; k++) { const s = pronounceable(r); assert.match(s, /^[A-Z][a-z]{2,13}$/); }
  assert.equal(romanNumeral(14), 'XIV'); assert.equal(planetLetter(0), 'b'); assert.equal(planetLetter(1), 'c');
  let proper = 0; for (let k = 0; k < 2000; k++) if (procStarName(k).proper) proper++;
  assert.ok(proper > 200 && proper < 500, 'proper fraction ' + proper);
  assert.match(procStarName(3, 'neutron_star').designation, /^PSR J\d{4}[+-]\d{4}$/);
});

t('generateSystem deterministic', () => {
  assert.deepEqual(JSON.stringify(generateSystem(star())), JSON.stringify(generateSystem(star())));
  assert.notEqual(JSON.stringify(generateSystem(star({ seed: 1 }))), JSON.stringify(generateSystem(star({ seed: 2 }))));
});

t('generateSystem sanity over many stars', () => {
  const types = {}; let planets = 0, moons = 0, rings = 0, earth = 0;
  for (let s = 0; s < 400; s++) {
    const m = [0.15, 0.4, 0.8, 1, 1.5, 3, 10][s % 7];
    const L = m < 0.43 ? 0.23 * m ** 2.3 : m < 2 ? m ** 4 : 1.4 * m ** 3.5;
    const sys = generateSystem(star({ seed: s * 977, id: 'test/' + s, name: 'S' + s, star: { teffK: 5000, radiusSun: m ** 0.8, lumSun: L, massSun: m, exoplanets: [] } }));
    assert.equal(sys.real, false);
    let prevA = 0;
    for (const p of sys.planets) {
      planets++; types[p.render.type] = (types[p.render.type] || 0) + 1;
      if (p.render.type === 'earthlike') earth++;
      if (p.render.ring) { rings++; assert.ok(p.render.ring.innerKm > p.radiusKm && p.render.ring.outerKm > p.render.ring.innerKm); }
      assert.ok(p.orbit.a > prevA * 1.3, 'spacing'); prevA = p.orbit.a;
      assert.ok(p.radiusKm > 100 && p.radiusKm < 250000, 'radius ' + p.radiusKm);
      assert.ok(p.orbit.periodDays > 0 && p.orbit.e >= 0 && p.orbit.e < 1);
      assert.ok(p.orbit.i >= 0 && p.orbit.i <= 180 && p.orbit.node >= 0 && p.orbit.node < 360);
      assert.ok(Array.isArray(p.render.colors) && p.render.colors.every(c => /^#[0-9a-f]{6}$/.test(c)));
      assert.ok(p.facts.length > 4 && p.description.length > 20);
      assert.ok(p.id.startsWith('test/') && p.name);
      for (const mo of p.moons) {
        moons++;
        assert.equal(mo.orbit.aUnit, 'km');
        assert.ok(mo.orbit.a > p.radiusKm * 2.4, 'moon outside Roche');
        assert.ok(mo.radiusKm < p.radiusKm);
        assert.ok(mo.orbit.periodDays > 0);
      }
    }
    for (const b of sys.belts) assert.ok(b.outerAU > b.innerAU && b.count > 0 && (b.kind === 'asteroid' || b.kind === 'kuiper'));
  }
  console.log('   planets', planets, 'moons', moons, 'rings', rings, 'earthlike', earth, types);
  assert.ok(planets > 800 && moons > 500);
  assert.ok(types.gas_giant > 20 && types.ice_giant > 20 && types.rocky > 20 && types.lava > 5);
  assert.ok(earth > 0 && earth < planets * 0.08);
});

t('compact objects have few planets', () => {
  let wd = 0, bh = 0;
  for (let s = 0; s < 200; s++) {
    wd += generateSystem(star({ seed: s, kind: 'white_dwarf', star: { teffK: 9000, radiusSun: 0.012, lumSun: 0.001, massSun: 0.6 } })).planets.length;
    bh += generateSystem(star({ seed: s, kind: 'black_hole', star: null })).planets.length;
  }
  assert.ok(wd < 200, 'wd planets ' + wd); assert.equal(bh, 0);
});

t('systemFromExoplanets', () => {
  const s = star({ name: 'Proxima Cen', star: { teffK: 2900, radiusSun: 0.14, lumSun: 0.0015, massSun: 0.12, exoplanets: [
    { name: 'Proxima Cen b', letter: 'b', a_au: 0.04848, e: 0, incl: null, per_d: 11.18, rade: 1.02, masse: 1.055, eqt: 218, disc_year: 2016, disc_method: 'Radial Velocity' },
    { name: 'Proxima Cen d', letter: 'd', a_au: null, e: null, incl: null, per_d: 5.12, rade: null, masse: 0.26, eqt: null, disc_year: 2025, disc_method: 'Radial Velocity' },
    { name: 'Big One', letter: 'c', a_au: 1.5, e: 0.1, incl: 88, per_d: null, rade: 12, masse: null, eqt: 40, disc_year: 2020, disc_method: 'Transit' },
  ] } });
  const sys = systemFromExoplanets(s);
  assert.equal(sys.real, true); assert.equal(sys.planets.length, 3);
  assert.deepEqual(sys.planets.map(p => p.name), ['Proxima Cen d', 'Proxima Cen b', 'Big One']);
  assert.equal(sys.planets[1].orbit.periodDays, 11.18);
  assert.ok(sys.planets[0].orbit.a > 0.02 && sys.planets[0].orbit.a < 0.04);
  assert.equal(sys.planets[2].render.type, 'gas_giant'); assert.ok(sys.planets[2].moons.length >= 2 && sys.planets[2].moons.every(m => m.real === false));
  assert.equal(sys.planets[1].moons.length, 0);
  assert.equal(JSON.stringify(sys), JSON.stringify(systemFromExoplanets(s)));
  assert.equal(systemFor(s).real, true);
  assert.equal(systemFor(star()).real, false);
});

t('mass-radius / temperature', () => {
  assert.ok(Math.abs(massToRadius(1) - 1) < 1e-9); assert.ok(massToRadius(318) > 10 && massToRadius(318) < 13);
  assert.ok(Math.abs(eqTemp(1, 1) - 255) < 2);
  assert.ok(Math.abs(bolometricCorrection(5772) + 0.08) < 0.05);
  assert.equal(spectralType(5772, 'V')[0], 'G'); assert.equal(spectralType(3000, 'V')[0], 'M'); assert.equal(spectralType(25000, 'V')[0], 'B');
});

t('population fractions', () => {
  const s = LEVEL_FRACTIONS.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(s - 1) < 1e-6);
  const p = populationSummary();
  assert.ok(p[0].kindFrac[1] > 0.04 && p[0].kindFrac[1] < 0.1, 'white dwarfs ~6%');
  assert.ok(p[0].kindFrac[3] > 0 && p[0].kindFrac[3] < 0.002, 'rare black holes');
  assert.ok(LEVEL_FRACTIONS[0] > 0.85, 'mostly faint (red dwarfs)');
});

t('procedural cells deterministic + resolvable', () => {
  const a = generateCell(MW_CONTEXT, 1, 3, -2, 1), b = generateCell(MW_CONTEXT, 1, 3, -2, 1);
  assert.ok(a.n > 0); assert.deepEqual(Array.from(a.local), Array.from(b.local)); assert.deepEqual(Array.from(a.absMag), Array.from(b.absMag));
  for (let j = 0; j < a.n; j++) assert.ok(a.absMag[j] >= LEVELS[1].mBright && a.absMag[j] < LEVELS[1].mFaint);
  const body = procStarBody(a, 0, MW_CONTEXT);
  const p = parseProcStarId(body.id); assert.equal(p.galaxyId, 'gal/milky-way'); assert.equal(p.level, 1);
  const r = resolveProcStar(body.id, MW_CONTEXT);
  assert.equal(r.name, body.name); assert.equal(r.upos.ly.x, body.upos.ly.x); assert.equal(r.star.teffK, body.star.teffK);
  assert.equal(body.real, false);
  // no procedural star brighter than ~8.5 mag as seen from the Sun
  for (let lv = 0; lv < 4; lv++) { const c = generateCell(MW_CONTEXT, lv, 0, 0, 0); for (let j = 0; j < c.n; j++) { const d = Math.hypot(c.origin[0] + c.local[j * 3], c.origin[1] + c.local[j * 3 + 1], c.origin[2] + c.local[j * 3 + 2]); if (c.kind[j] !== 3) assert.ok(c.absMag[j] + 5 * Math.log10(d / 3.2616) - 5 >= 8.49); } }
});

t('ProcStarField fills budget and stays under capacity', () => {
  const f = new ProcStarField({ capacity: 200000, budgetMs: 1e9 });
  for (let k = 0; k < 50; k++) f.update({ x: 400, y: 30, z: -200 }, MW_CONTEXT);
  assert.ok(f.stats.stars > 30000 && f.stats.stars <= 200000, 'stars ' + f.stats.stars);
  assert.ok(f.usedTop * 32 <= f.capacity);
  // every loaded slot points to a valid star
  let hidden = 0; for (let k = 0; k < f.usedTop * 32; k++) if (f.pos[k * 4 + 3] === 99) hidden++;
  assert.ok(hidden < f.usedTop * 32);
});

console.log(`\n${n} tests passed`);
