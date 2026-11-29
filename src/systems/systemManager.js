// Star systems: the Solar System (always loaded) + the nearest other star's system (real exoplanets or procedural).
import * as THREE from 'three/webgpu';
import { attribute, uniform, fract, pow, mix, float } from 'three/tsl';
import { KM_PER_AU, KM_PER_LY, R_SUN_KM, R_EARTH_KM, M_EARTH_KG, J2000, DEG, solveKepler } from '../core/frames.js';
import { UPos } from '../core/upos.js';
import { makeBody } from '../core/registry.js';
import { RNG } from '../procedural/rng.js';
import { makeOrbit, orbitPosition, orbitPoints, ECLIPTIC_BASIS, equatorBasis, poleFromRaDec, basisFromNormal } from './orbits.js';
import { createStar, starColor } from '../render/starMesh.js';
import { createPlanet } from '../render/planetMesh.js';
import { createAsteroidBelt, createKuiperBelt, createOortCloud } from '../render/belts.js';
import { generateSystem, systemFromExoplanets } from '../procedural/systemGen.js';
import { SUN, BODIES } from '../data/solarSystem.js';

const ACTIVATE_LY = 0.1, DEACTIVATE_LY = 0.16;
const KIND_COLOR = { planet: '#7fc8ff', dwarf_planet: '#c9a8ff', moon: '#9fb4c8', comet: '#7fffd4', asteroid: '#c8b28a' };
const ORBIT_COLOR = { planet: 0x4aa8ff, dwarf_planet: 0xa07cff, moon: 0x7f9ab5, comet: 0x40e0c0, asteroid: 0xb89a6a };
const LABEL_PRI = { planet: 8, dwarf_planet: 6, moon: 5, comet: 4, asteroid: 4 };
const _sc = new THREE.Color();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

function fmt(n, d = 3) { return Number(n).toPrecision(d).replace(/\.?0+e/, 'e'); }
function fmtNum(n) { return n >= 1e5 || n < 0.01 ? n.toExponential(2) : n.toLocaleString(undefined, { maximumFractionDigits: 2 }); }

function makeOrbitLine(points, color) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(points, 3));
  const n = points.length / 3, ph = new Float32Array(n);
  for (let k = 0; k < n; k++) ph[k] = k / (n - 1);
  geo.setAttribute('phase', new THREE.BufferAttribute(ph, 1));
  const uPhase = uniform(0), uOpacity = uniform(0), uColor = uniform(new THREE.Color(color));
  const trail = fract(uPhase.sub(attribute('phase', 'float')));
  const glow = mix(float(0.22), float(1.0), pow(float(1).sub(trail), 2.5));
  const mat = new THREE.LineBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  mat.colorNode = uColor.mul(glow).mul(1.6);
  mat.opacityNode = uOpacity.mul(glow);
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false; line.renderOrder = -1;
  return { line, uPhase, uOpacity };
}

class StarSystem {
  /** desc: { planets:[...], belts:[...] } ; opts: { isSolar, name } */
  constructor(manager, starBody, desc, opts = {}) {
    this.m = manager; this.engine = manager.engine; this.starBody = starBody; this.isSolar = !!opts.isSolar;
    this.name = opts.name || `${starBody.name} system`;
    this.anchor = starBody.upos.ly.clone();
    this.group = new THREE.Group(); this.engine.scene.add(this.group);
    this.entries = []; this.belts = [];
    const st = starBody.star || {};
    this.teff = st.teffK || 5772;
    this.sunColor = starColor(this.teff);
    const kind = starBody.kind === 'white_dwarf' ? 'white_dwarf' : starBody.kind === 'neutron_star' ? 'neutron_star' : 'star';
    this.star = createStar({ radiusKm: starBody.radiusKm, teffK: this.teff, seed: starBody.seed || 1, kind });
    this.group.add(this.star.object);
    const rng = new RNG((starBody.seed || 7) ^ 0x5bd1e995);
    this.basis = this.isSolar ? ECLIPTIC_BASIS : basisFromNormal(new THREE.Vector3(...rng.unitVector()));
    this._build(desc, rng);
  }

  _build(desc, rng) {
    const byId = new Map();
    const addEntry = (d, parent, idx) => {
      const id = d.id && d.id.includes('/') ? d.id : `${parent ? parent.body.id : this.starBody.id}/${d.id || (parent ? 'm' : 'p') + idx}`;
      const kind = d.kind || (parent ? 'moon' : 'planet');
      // reference plane for the orbit
      let basis = this.basis;
      if (d.orbit?.frame === 'parentEquator' && parent) basis = parent.equator;
      const orb = makeOrbit(d.orbit || { a: 1, aUnit: 'AU', periodDays: 365 }, basis);
      // spin axis
      let pole;
      if (d.poleRaDeg !== undefined && d.poleDecDeg !== undefined) pole = poleFromRaDec(d.poleRaDeg, d.poleDecDeg);
      else {
        const nrm = new THREE.Vector3().crossVectors(_v.copy(basis.x).applyAxisAngle(basis.n, orb.node), basis.n);
        pole = basis.n.clone().applyAxisAngle(basis.x.clone().applyAxisAngle(basis.n, orb.node), orb.i);
        const tilt = (d.axialTiltDeg || 0) * DEG;
        if (tilt) pole.applyAxisAngle(nrm.lengthSq() > 1e-9 ? nrm.normalize() : basis.x, tilt);
      }
      const equator = equatorBasis(pole);
      const r = d.render || { type: 'rocky', seed: rng.int(1, 1e6) };
      const body = makeBody({
        id, name: d.name, kind, radiusKm: d.radiusKm || 1000, parentId: parent ? parent.body.id : this.starBody.id,
        real: d.real ?? desc.real ?? this.isSolar, wiki: d.wiki ?? ((d.real ?? desc.real) ? d.name : null),
        description: d.description || '', facts: d.facts && d.facts.length ? d.facts : this._facts(d, orb, parent),
        color: KIND_COLOR[kind] || '#ccc', labelPriority: d.labelPriority ?? LABEL_PRI[kind] ?? 5,
        seed: r.seed || 1, upos: new UPos(this.anchor.clone(), new THREE.Vector3()),
        data: { subtitle: parent ? `Moon of ${parent.body.name}` : `${kind === 'planet' ? 'Planet' : kind.replace('_', ' ')} of ${this.starBody.name}`, system: this.starBody.id, eqTempK: d.eqTempK },
      });
      const holder = new THREE.Group();
      holder.quaternion.setFromRotationMatrix(_m.makeBasis(equator.x, equator.n, _v.crossVectors(equator.x, equator.n)));
      let planet = null;
      try { planet = createPlanet({ radiusKm: body.radiusKm, render: r, axialTiltDeg: 0, seed: r.seed || 1 }); holder.add(planet.object); }
      catch (e) { console.error('createPlanet failed', d.name, e); }
      this.group.add(holder);
      const { line, uPhase, uOpacity } = makeOrbitLine(orbitPoints(orb, this.engine.time.jd, orb.e > 0.6 ? 1024 : 360), ORBIT_COLOR[kind] || 0x6688aa);
      this.group.add(line);
      const rotH = d.rotationPeriodH || null;
      const tidal = !rotH && kind === 'moon';
      const e = {
        body, orb, parent, planet, holder, line, uPhase, uOpacity, equator, kind, tidal,
        rotH: rotH || (24 + rng.range(0, 30)), W0: d.id === 'sol/earth' ? 190.147 * DEG : rng.range(0, 6.283),
        local: new THREE.Vector3(),
      };
      this.entries.push(e); byId.set(id, e);
      this.engine.registry.add(body);
      for (let j = 0; j < (d.moons || []).length; j++) addEntry(d.moons[j], e, j + 1);
      return e;
    };
    // solar catalog lists moons flat with `parent`; procedural desc nests them
    if (this.isSolar) {
      const list = desc.planets;
      const pending = [...list];
      let guard = 0;
      while (pending.length && guard++ < 10) {
        for (let k = pending.length - 1; k >= 0; k--) {
          const d = pending[k];
          const parent = d.parent === 'sol/sun' || !d.parent ? null : byId.get(d.parent);
          if (d.parent && d.parent !== 'sol/sun' && !parent) continue;
          addEntry(d, parent, k); pending.splice(k, 1);
        }
      }
    } else (desc.planets || []).forEach((p, i) => addEntry(p, null, i + 1));
    // belts
    const S = this.engine.settings;
    for (const b of desc.belts || []) {
      try {
        const f = b.kind === 'kuiper' ? createKuiperBelt : createAsteroidBelt;
        const belt = f({ innerKm: b.innerAU * KM_PER_AU, outerKm: b.outerAU * KM_PER_AU, count: b.count, seed: (this.starBody.seed || 1) + this.belts.length, normal: this.basis.n, thicknessKm: (b.outerAU - b.innerAU) * KM_PER_AU * 0.15 });
        belt.kind = 'belt'; this.belts.push(belt); this.group.add(belt.object);
      } catch (e) { console.error('belt', e); }
    }
    if (desc.oort) {
      try { const o = createOortCloud({ innerKm: 2000 * KM_PER_AU, outerKm: 100000 * KM_PER_AU, seed: 42 }); o.kind = 'oort'; this.belts.push(o); this.engine.scene.add(o.object); this.oort = o; }
      catch (e) { console.error('oort', e); }
    }
    this.byId = byId;
  }

  _facts(d, orb, parent) {
    const f = [];
    const rE = (d.radiusKm || 0) / R_EARTH_KM;
    f.push(['Radius', `${fmtNum(d.radiusKm)} km (${fmt(rE)} R⊕)`]);
    if (d.massKg) f.push(['Mass', `${fmt(d.massKg / M_EARTH_KG)} M⊕`]);
    f.push(['Orbit', parent ? `${fmtNum(orb.a)} km` : `${fmt(orb.a / KM_PER_AU)} AU`]);
    f.push(['Period', `${fmt(2 * Math.PI / orb.n)} days`]);
    if (orb.e) f.push(['Eccentricity', fmt(orb.e, 2)]);
    if (d.eqTempK) f.push(['Temperature', `${Math.round(d.eqTempK)} K (${Math.round(d.eqTempK - 273)} °C)`]);
    if (d.render?.type) f.push(['Type', d.render.type.replace(/_/g, ' ')]);
    return f;
  }

  firstPlanetBody() { return this.entries.find(e => e.kind === 'planet')?.body || null; }
  extentKm() {
    let m = 0;
    for (const e of this.entries) if (!e.parent && (e.kind === 'planet' || !this.isSolar)) m = Math.max(m, e.orb.a * (1 + e.orb.e));
    return m || 5 * KM_PER_AU;
  }
  planeNormal() { return this.basis.n.clone(); }

  /** Phase 1 (before navigation): advance orbits, update body positions. */
  computePositions(jd) {
    for (const e of this.entries) {
      orbitPosition(e.orb, jd, e.local);
      if (e.parent) e.local.add(e.parent.local);
      e.body.upos.ly.copy(this.anchor); e.body.upos.km.copy(e.local);
    }
  }

  update(ctx) {
    const eng = this.engine, jd = ctx.jd, S = eng.settings;
    const starRel = eng.relKm(this.starBody.upos, _v3);
    const dStar = starRel.length();
    const near = dStar < 0.6 * KM_PER_LY;
    this.group.visible = near;
    if (this.oort) {
      this.oort.object.visible = S.get('oortCloud') && dStar < 8 * KM_PER_LY;
      if (this.oort.object.visible) { this.oort.object.position.copy(starRel); this.oort.update?.(ctx, {}); }
    }
    if (!near) { for (const e of this.entries) { e.body.showLabel = false; e.body.data.pickable = false; } return; }
    this.star.object.position.copy(starRel);
    this.star.update(ctx, { distKm: dStar });
    for (const b of this.belts) {
      if (b === this.oort) continue;
      b.object.visible = S.get('belts');
      if (b.object.visible) { b.object.position.copy(starRel); b.update?.(ctx, {}); }
    }
    const showP = S.get('orbitsPlanets'), showM = S.get('orbitsMoons'), showD = S.get('orbitsDwarf');
    const px = ctx.pixelAngle;
    // focus: when hugging a body, fade orbits that don't belong to it so they don't slice across the view
    const fb = eng.nav?.follow?.body;
    let focus = null, focusK = 0;
    if (fb && this.byId.has(fb.id)) {
      focus = this.byId.get(fb.id);
      focusK = 1 - THREE.MathUtils.smoothstep(eng.nav.follow.offset.length() / fb.radiusKm, 60, 600);
    }
    for (const e of this.entries) {
      const rel = eng.relKm(e.body.upos, _v);
      const d = rel.length();
      // parent position (for orbit line + visibility)
      const parentRel = e.parent ? eng.relKm(e.parent.body.upos, _v2) : _v2.copy(starRel);
      const dParent = parentRel.length();
      // visibility: moons only when reasonably near their planet
      const visible = !e.parent || dParent < e.orb.a * 4000;
      e.holder.visible = visible;
      e.body.data.pickable = visible;
      const orbitPx = e.orb.a / Math.max(dParent, 1) / px;
      e.body.showLabel = visible && (e.parent ? orbitPx > 22 : orbitPx > 6 || d < e.body.radiusKm * 50);
      if (visible) {
        e.holder.position.copy(rel);
        // spin
        let ang;
        if (e.tidal && e.parent) {
          const toParent = _q.copy(e.holder.quaternion).invert();
          const lp = parentRel.clone().sub(rel).applyQuaternion(toParent);
          ang = Math.atan2(-lp.z, lp.x);
        } else ang = e.W0 + 2 * Math.PI * ((jd - J2000) * 24 / e.rotH);
        const sunVec = starRel.clone().sub(rel);
        const dAU = sunVec.length() / KM_PER_AU;
        const sunDir = sunVec.normalize();
        // gentle illumination falloff (partial eye adaptation): bright inner worlds, dimmer but readable outer ones
        const lum = Math.max(this.starBody.star?.lumSun || 1, 1e-4);
        const k = THREE.MathUtils.clamp(Math.pow(dAU / Math.sqrt(lum), -0.4), 0.4, 1.25);
        _sc.copy(this.sunColor).multiplyScalar(k);
        if (e.planet) e.planet.update(ctx, { sunDirWorld: sunDir, sunColor: _sc, rotationAngle: ang % (2 * Math.PI), distKm: d });
      }
      // orbit line
      const on = e.kind === 'moon' ? showM : (e.kind === 'planet' ? showP : showD);
      let op = 0;
      if (on && visible) {
        op = THREE.MathUtils.smoothstep(orbitPx, 10, 60) * (e.kind === 'moon' ? 0.55 : 0.7);
        // fade an orbit when we're hugging its body so it doesn't slice through the view
        op *= THREE.MathUtils.smoothstep(d / e.body.radiusKm, 3, 25) * 0.85 + 0.15;
        if (focus && focusK > 0) {
          const related = e === focus || e.parent === focus || (focus.parent && e === focus.parent);
          if (!related) op *= 1 - focusK * 0.92;
        }
      }
      e.line.visible = op > 0.003;
      if (e.line.visible) {
        e.line.position.copy(parentRel);
        e.uOpacity.value = op;
        const M = e.orb.M0 + e.orb.n * (jd - e.orb.epoch);
        const E = solveKepler(((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), e.orb.e);
        e.uPhase.value = E / (2 * Math.PI);
      }
    }
  }

  contains(body) { return body === this.starBody || this.byId.has(body.id); }

  dispose() {
    for (const e of this.entries) {
      this.engine.registry.remove(e.body);
      e.planet?.dispose?.(); e.line.geometry.dispose(); e.line.material.dispose();
    }
    this.star.dispose?.();
    for (const b of this.belts) { b.dispose?.(); b.object.parent?.remove(b.object); }
    this.engine.scene.remove(this.group);
    if (this.engine.selected && this.contains(this.engine.selected) && this.engine.selected !== this.starBody) this.engine.select(null);
  }
}

export class SystemManager {
  constructor(engine) { this.engine = engine; this.solar = null; this.active = null; }

  async load() {
    const eng = this.engine;
    const sunBody = makeBody({
      id: 'sol/sun', name: SUN.name || 'Sun', kind: 'star', radiusKm: SUN.radiusKm || R_SUN_KM, real: true, wiki: SUN.wiki || 'Sun',
      description: SUN.description, facts: SUN.facts, color: '#ffd27a', labelPriority: 10, seed: 1,
      upos: new UPos(), star: { teffK: SUN.teffK || 5772, radiusSun: 1, lumSun: 1, massSun: 1, spect: 'G2V', absMag: 4.83, ci: 0.65 },
      data: { subtitle: 'Our star · G2V' },
    });
    eng.registry.add(sunBody);
    const belts = [{ innerAU: 2.1, outerAU: 3.3, count: 24000, kind: 'asteroid' }, { innerAU: 30, outerAU: 50, count: 30000, kind: 'kuiper' }];
    this.solar = new StarSystem(this, sunBody, { planets: BODIES, belts, oort: true, real: true }, { isSolar: true, name: 'Solar System' });
  }

  currentSystem() {
    const cam = this.engine.cam;
    if (this.active && cam.distanceLy(this.active.starBody.upos) < ACTIVATE_LY) return this.active;
    if (this.solar && cam.distanceLy(this.solar.starBody.upos) < 0.05) return this.solar;
    return null;
  }

  anchorFor(cam) {
    if (this.active && cam.distanceLy(this.active.starBody.upos) < 0.5) return this.active.anchor;
    if (this.solar && cam.distanceLy(this.solar.starBody.upos) < 0.5) return this.solar.anchor;
    return null;
  }

  poleOf(body) {
    for (const s of [this.solar, this.active]) { const e = s?.byId?.get(body?.id); if (e) return e.equator.n.clone(); }
    return null;
  }

  starOf(body) {
    if (!body) return null;
    for (const s of [this.solar, this.active]) if (s && s.contains(body)) return s.starBody;
    return null;
  }

  preUpdate(ctx) { this.solar?.computePositions(ctx.jd); this.active?.computePositions(ctx.jd); }

  update(ctx) {
    const eng = this.engine;
    if (ctx.frame % 8 === 0) {
      const near = eng.stars?.nearestStar?.(ctx, 0.2);
      if (near && near.body && near.body.id !== 'sol/sun' && near.distLy < ACTIVATE_LY && this.active?.starBody.id !== near.body.id) {
        this._deactivate();
        try {
          const sb = near.body;
          const desc = sb.star?.exoplanets?.length ? systemFromExoplanets(sb) : generateSystem(sb);
          this.active = new StarSystem(this, sb, desc, { name: `${sb.name} system` });
          eng.events.emit('system:enter', sb);
        } catch (e) { console.error('system build failed', e); this.active = null; }
      }
      if (this.active && eng.cam.distanceLy(this.active.starBody.upos) > DEACTIVATE_LY) this._deactivate();
    }
    this.solar?.update(ctx);
    this.active?.update(ctx);
  }

  _deactivate() {
    if (!this.active) return;
    const sb = this.active.starBody;
    this.active.dispose(); this.active = null;
    this.engine.events.emit('system:exit', sb);
  }
}
