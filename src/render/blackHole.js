// Black holes & neutron stars: registry bodies, ray-traced gravitational lensing post effect,
// accretion disks, relativistic jets, pulsar beams and far-away accretion glows.
//
//   const bh = new BlackHoleModule(engine); engine.addModule(bh); await bh.load();   // before engine.start()
//
// The lensing pass (order 10) traces ONE object per frame: the one with the largest on-screen Einstein radius.
// Its accretion disk / neutron-star surface is drawn inside the post pass (not as scene geometry); jets, pulsar
// beams and the far glow sprites are scene objects (so they get lensed too).
import * as THREE from 'three/webgpu';
import {
  float, vec3, uniform, uv, length, exp, smoothstep, instancedBufferAttribute, positionLocal, normalView, positionView,
  normalize, dot, abs, pow, sin, max,
} from 'three/tsl';
import { createLensUniforms, createLensingNode } from './blackHoleShader.js';
import { compactParams, compactBody } from './blackHoleCatalog.js';

const CATALOG = import.meta.glob('../data/blackHoles.js');
const FIXTURE = import.meta.glob('../../tests/fixtures/blackhole/compactObjects.js');
const MAX_GLOWS = 512;
const JET_LEN = 1800;                      // rs units
const BEAM_LEN = 320;                      // neutron-star radii
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class BlackHoleModule {
  constructor(engine, { catalog = true } = {}) {
    this.engine = engine;
    this.useCatalog = catalog;
    this.targets = new Map();       // id -> { body, p, rel, relView, R0, e1, e2, group, ... }
    this.current = null;            // body currently lensed (or null)
    this.strength = 0;
    this.time = 0;
    this.U = createLensUniforms();
    this.group = new THREE.Group(); this.group.name = 'compactObjects';
    this._qInv = new THREE.Quaternion();
    this._buildGlows();
    engine.addPostEffect(10, (color, { scenePass }) => createLensingNode(color, scenePass, this.U));
    engine.events.on('body:add', b => { if ((b.kind === 'black_hole' || b.kind === 'neutron_star') && !this.targets.has(b.id)) this._addTarget(b); });
    engine.events.on('body:remove', b => this._removeTarget(b.id));
    this.U.gravity.value = engine.settings.get('lensing') === false ? 0 : 1;
    engine.settings.on('lensing', v => { this.U.gravity.value = v ? 1 : 0; });
  }

  async load() {
    if (!this.engine.scene) throw new Error('BlackHoleModule.load(): engine.init() first');
    this.engine.scene.add(this.group);
    for (const b of this.engine.registry.bodies.values()) if ((b.kind === 'black_hole' || b.kind === 'neutron_star') && !this.targets.has(b.id)) this._addTarget(b);
    if (!this.useCatalog) return;
    let list = [];
    try {
      const loader = Object.values(CATALOG)[0] || Object.values(FIXTURE)[0];
      if (loader) list = (await loader()).COMPACT_OBJECTS || [];
    } catch (e) { console.error('[blackHole] catalog', e); }
    for (const o of list) {
      try {
        const p = compactParams(o);
        const body = compactBody(o, p);
        this._addTarget(body, p);
        this.engine.registry.add(body);
      } catch (e) { console.error('[blackHole] bad entry', o?.id, e); }
    }
  }

  /** Change render params of an object at runtime (tests / UI): e.g. setParams(id, { normal: [0,1,0], diskBright: 2 }). */
  setParams(id, patch) {
    const t = this.targets.get(id); if (!t) return;
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'normal') t.p.normal.fromArray(v).normalize(); else t.p[k] = v;
    }
    this._derive(t);
  }

  // ------------------------------------------------------------------ targets
  _addTarget(body, params) {
    const d = body.data || {};
    const p = params || d.compact || compactParams({
      ...d, id: body.id, name: body.name, kind: body.kind, description: body.description, real: body.real,
      massSun: d.massSun ?? body.star?.massSun, subtype: d.subtype,
    });
    d.compact = p; body.data = d;
    const t = { body, p, rel: new THREE.Vector3(), relView: new THREE.Vector3(), e1: new THREE.Vector3(), e2: new THREE.Vector3(),
      D: Infinity, Drs: Infinity, R0: 30, angMax: 0, score: 0, objs: new THREE.Group(), jets: [], beams: null };
    this.targets.set(body.id, t);
    this.group.add(t.objs);
    this._derive(t);
    return t;
  }

  _removeTarget(id) {
    const t = this.targets.get(id); if (!t) return;
    this.group.remove(t.objs);
    t.objs.traverse(o => { if (o.isMesh) o.material.dispose(); });
    this.targets.delete(id);
  }

  _derive(t) {
    const p = t.p;
    t.R0 = p.isNS ? 30 : Math.max(30, p.rout * 1.25);
    const ref = Math.abs(p.normal.y) < 0.9 ? _up : _v.set(1, 0, 0);
    t.e1.crossVectors(ref, p.normal).normalize(); t.e2.crossVectors(p.normal, t.e1).normalize();
    // jets
    for (const j of t.jets) { t.objs.remove(j.mesh); j.mesh.material.dispose(); }
    t.jets = [];
    if (p.jets > 0) for (const s of [1, -1]) t.jets.push(this._makeJet(t, s));
    if (p.isNS && (p.subtype === 'pulsar' || p.subtype === 'magnetar') && !t.beams) t.beams = this._makeBeams(t);
  }

  // ------------------------------------------------------------------ scene objects
  _buildGlows() {
    this.glowPos = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLOWS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.glowCol = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLOWS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const col = instancedBufferAttribute(this.glowCol);
    const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
    m.positionNode = instancedBufferAttribute(this.glowPos);
    m.sizeNode = col.w;
    const r = length(uv().sub(0.5)).mul(2);
    const shape = exp(r.mul(r).mul(-30)).mul(1.4).add(exp(r.mul(-6)).mul(0.35)).mul(float(1).sub(smoothstep(0.75, 1.0, r)));
    m.colorNode = col.xyz.mul(shape);
    const s = new THREE.Sprite(m); s.count = 0; s.frustumCulled = false; s.renderOrder = 5;
    this.glows = s; this.group.add(s);
  }

  _makeJet(t, sign) {
    // Only the part outside the lensing sphere is a mesh; inside it the shader integrates the jet itself.
    const y0 = t.R0 * 0.97, rw = y => 2 * (0.7 + 0.015 * y);
    const g = new THREE.CylinderGeometry(rw(JET_LEN), rw(y0), JET_LEN - y0, 40, 1, true).translate(0, y0 + (JET_LEN - y0) / 2, 0);
    const boost = uniform(1), time = this.U.time;
    const py = positionLocal.y, y = py.div(JET_LEN);
    const facing = abs(dot(normalize(normalView), normalize(positionView)));
    const core = pow(facing, 2.5).add(pow(facing, 12.0).mul(2.0));
    const knots = sin(py.mul(0.0389).sub(time.mul(3.0))).mul(0.4).add(0.6);
    const fall = exp(y.mul(-4.5)).mul(smoothstep(y0, y0 * 1.03, py));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    m.colorNode = vec3(0.55, 0.72, 1.5).mul(core).mul(knots).mul(fall).mul(boost).mul(t.p.jets);
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
    t.objs.add(mesh);
    return { mesh, boost, sign };
  }

  _makeBeams(t) {
    const p = t.p, mag = p.subtype === 'magnetar';
    const grp = new THREE.Group();
    const half = Math.tan(4.5 * Math.PI / 180) * BEAM_LEN;
    const g = new THREE.CylinderGeometry(half, 0.6, BEAM_LEN, 32, 1, true).translate(0, BEAM_LEN / 2 + 1, 0);
    const y = positionLocal.y.div(BEAM_LEN);
    const facing = abs(dot(normalize(normalView), normalize(positionView)));
    const c = mag ? vec3(0.9, 0.55, 2.2) : vec3(0.55, 0.8, 2.0);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    m.colorNode = c.mul(pow(facing, 3.0)).mul(exp(y.mul(-4.0))).mul(smoothstep(0.0, 0.01, y)).mul(mag ? 0.35 : 0.5);
    for (const s of [1, -1]) { const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; if (s < 0) mesh.rotation.x = Math.PI; grp.add(mesh); }
    t.objs.add(grp);
    return grp;
  }

  // ------------------------------------------------------------------ per frame
  update(ctx) {
    const { engine, camera } = ctx, U = this.U;
    this.time += ctx.dt;
    U.time.value = this.time;
    const qInv = this._qInv.copy(camera.quaternion).invert();
    const pa = ctx.pixelAngle;
    const tanY = Math.tan(camera.fov * Math.PI / 360) / (camera.zoom || 1), tanX = tanY * camera.aspect;
    const halfDiag = Math.atan(Math.hypot(tanX, tanY));
    let best = null, bestScore = 0;
    for (const t of this.targets.values()) {
      engine.relKm(t.body.upos, t.rel);
      t.D = Math.max(t.rel.length(), 1e-9);
      t.relView.copy(t.rel).applyQuaternion(qInv);
      const Drs = t.Drs = t.D / t.p.rsKm;
      const inside = Drs <= t.R0;
      const angSphere = inside ? Math.PI : Math.asin(t.R0 / Drs);
      t.angMax = Math.min(Math.PI, Math.max(angSphere * 1.05, 6.7 / (Drs * pa)));
      const ang = Math.acos(Math.min(1, Math.max(-1, -t.relView.z / t.D)));
      t.score = (inside || ang < halfDiag + Math.min(t.angMax, 1.2)) ? (inside ? 1e9 : Math.sqrt(2 / Drs) / pa) : 0;
      if (t.score > bestScore) { bestScore = t.score; best = t; }
    }
    const strength = best ? smooth(0.35, 1.8, bestScore) : 0;
    this.strength = strength;
    this.current = strength > 0.002 ? best.body : null;
    U.active.value = strength > 0.002 ? 1 : 0;
    U.strength.value = strength;
    U.tan.value.set(tanX, tanY);
    U.near.value = camera.near; U.logFN.value = Math.log2(camera.far / camera.near);
    if (U.active.value) this._setTargetUniforms(best, qInv);

    // scene objects + far glows
    let n = 0, glowSet = false;
    const P = this.glowPos.array, C = this.glowCol.array;
    for (const t of this.targets.values()) {
      const p = t.p, isCur = t === best && strength > 0.002;
      t.objs.position.copy(t.rel);
      const near = t.Drs < 2e5 || t === best;
      // jets
      for (const j of t.jets) {
        j.mesh.visible = near;
        if (!near) continue;
        _v.copy(p.normal).multiplyScalar(j.sign);
        j.mesh.quaternion.setFromUnitVectors(_up, _v);
        j.mesh.scale.setScalar(p.rsKm);
        // relativistic beaming of the jet (β ≈ 0.98, softened)
        const cosT = -_v.dot(_w.copy(t.rel).normalize());
        const beta = 0.97, gam = 1 / Math.sqrt(1 - beta * beta);
        j.boost.value = Math.min(3, Math.max(0.15, Math.pow(1 / (gam * (1 - beta * cosT)), 1.2)));
        if (j.sign > 0) t.boostP = j.boost.value; else t.boostN = j.boost.value;
      }
      // pulsar beams: magnetic axis tilted from the spin axis, sweeping around it
      if (t.beams) {
        const nearNS = t.D < 1e6 * p.nsRadiusKm;
        t.beams.visible = nearNS;
        if (nearNS) {
          this._magAxis(t, _v);
          t.beams.quaternion.setFromUnitVectors(_up, _v);
          t.beams.scale.setScalar(p.nsRadiusKm);
        }
      }
      // far glow sprite (fades out while the lensing pass draws the object itself)
      if (p.glow > 0 && n < MAX_GLOWS) {
        // the lensing pass draws the object itself once it is a few pixels across
        const radKm = p.isNS ? p.nsRadiusKm * 6 : Math.max(p.rout, 3) * p.rsKm;
        const fade = isCur ? 1 - strength * smooth(2, 10, radKm / t.D / pa) : 1;
        if (fade > 0.002) {
          const px = Math.min(260, Math.max(5, 2.4 * radKm / t.D / pa));
          let k = p.glow * fade * 0.9;
          if (p.isNS) { const ph = this.time / this._visPeriod(p); k *= 0.55 + 1.2 * Math.pow(Math.max(0, Math.cos(ph * 2 * Math.PI)), 16); }
          if (isCur) { // drawn by the lensing pass instead (see shader)
            U.glowRad.value = px * pa / 2; U.glowCol.value.fromArray(p.glowColor).multiplyScalar(k); glowSet = true;
            continue;
          }
          P[n * 3] = t.rel.x; P[n * 3 + 1] = t.rel.y; P[n * 3 + 2] = t.rel.z;
          C[n * 4] = p.glowColor[0] * k; C[n * 4 + 1] = p.glowColor[1] * k; C[n * 4 + 2] = p.glowColor[2] * k; C[n * 4 + 3] = px;
          n++;
        }
      }
    }
    if (U.active.value && best.jets.length) { U.jet.value = best.p.jets; U.jetBoostP.value = best.boostP ?? 1; U.jetBoostN.value = best.boostN ?? 1; }
    else U.jet.value = 0;
    if (!glowSet) U.glowRad.value = 0;
    this.glows.count = n;
    if (n) { this.glowPos.needsUpdate = true; this.glowCol.needsUpdate = true; }
  }

  _visPeriod(p) { return Math.min(8, Math.max(0.6, (p.periodS || 1) * 20)); }

  _magAxis(t, out) {
    const p = t.p, a = 2 * Math.PI * this.time / this._visPeriod(p);
    const s = Math.sin(p.magTilt);
    return out.copy(p.normal).multiplyScalar(Math.cos(p.magTilt))
      .addScaledVector(t.e1, s * Math.cos(a)).addScaledVector(t.e2, s * Math.sin(a)).normalize();
  }

  _setTargetUniforms(t, qInv) {
    const U = this.U, p = t.p;
    U.dir.value.copy(t.relView).divideScalar(t.D);
    U.dist.value = t.Drs;
    U.R0.value = t.R0;
    U.thetaMax.value = t.angMax >= Math.PI ? 2.01 : 2 * Math.sin(t.angMax / 2);
    U.fgZ.value = -t.relView.z - t.R0 * p.rsKm;
    U.diskN.value.copy(p.normal).applyQuaternion(qInv);
    U.diskE1.value.copy(t.e1).applyQuaternion(qInv);
    U.diskE2.value.copy(t.e2).applyQuaternion(qInv);
    U.spinRate.value = p.spinRate;
    U.beam.value = p.beam;
    if (p.isNS) {
      U.capR.value = p.nsRadiusKm / p.rsKm;
      U.nsMode.value = 1;
      U.rout.value = 0; U.diskBright.value = 0;
      U.nsColor.value.fromArray(p.nsColor);
      U.magAxis.value.copy(this._magAxis(t, _w)).applyQuaternion(qInv);
    } else {
      U.capR.value = 1; U.nsMode.value = 0;
      U.rin.value = p.rin; U.rout.value = p.diskBright > 0 ? p.rout : 0;
      U.diskBright.value = p.diskBright; U.diskOpacity.value = p.diskOpacity; U.diskTemp.value = p.diskTemp;
      U.diskTint.value.fromArray(p.tint);
    }
    U.halo.value.fromArray(p.halo);
    U.haloFall.value = p.haloFall;
  }
}
