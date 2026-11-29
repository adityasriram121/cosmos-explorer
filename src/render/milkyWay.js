// Layered particle galaxy model (used for the Milky Way and for "near" models of other galaxies).
// Layers: resolved star clouds (additive), unresolved glow (large faint additive sprites), HII knots
// (pink/magenta additive), dust (normal-blended dark sprites drawn after the light, so it darkens it).
// Instances are stored in galaxy-local light-years; the group is placed at engine.relKm(centre) and
// rotated into the galaxy frame; the shader multiplies by KM_PER_LY.
import * as THREE from 'three/webgpu';
import {
  instancedBufferAttribute, uniform, float, vec3, uv, dot, exp, clamp, min, max, length, smoothstep, varying, attribute, mix,
} from 'three/tsl';
import { KM_PER_LY } from '../core/frames.js';
import { UPos } from '../core/upos.js';
import { MILKY_WAY, milkyWayFrame, sampleGalaxyPoint, SUN_IN_MW_LOCAL } from '../procedural/galaxyModel.js';
import { RNG, hash32 } from '../procedural/rng.js';
import { POP_COLORS, popColor, dustField, armWeight, sampleClean, edgeTaper, flocc } from './galaxyTextures.js';

/** Shared per-frame uniforms (updated by GalaxyModule). */
export const uPixelAngle = uniform(0.001);   // rad per CSS pixel
export const uGalaxyBright = uniform(1.0);   // settings.galaxyBrightness

const LAYERS = {
  //           minPx maxPx fluxPow  k(shape)  base gain (for refN instances)
  // out/in: gain multipliers seen from outside the galaxy vs from inside its disk (where a textured impostor
  // can't help, so the glow layer must carry the unresolved light, and the eye "adapts" to the bright band)
  stars: { minPx: 1.25, maxPx: 3.2, fluxPow: 1.5, k: 4.5, gain: 0.3, refN: 400000, blend: 'add', out: 0.55, in: 0.2 },
  glow: { minPx: 2.0, maxPx: 150, fluxPow: 2, k: 3.2, gain: 0.03, refN: 9000, blend: 'add', out: 0.12, in: 0.2 },
  knots: { minPx: 1.4, maxPx: 10, fluxPow: 1.4, k: 5.0, gain: 1.2, refN: 7000, blend: 'add', out: 1.0, in: 0.25 },
  dust: { minPx: 1.4, maxPx: 60, fluxPow: 2, k: 2.4, gain: 0.36, refN: 40000, blend: 'dust' },
};

export class GalaxyParticles {
  /**
   * @param caps { stars, glow, knots, dust } instance capacities
   * @param renderOrder base render order (dust = base+1)
   */
  constructor({ stars = 200000, glow = 6000, knots = 4000, dust = 25000, renderOrder = -20 } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'GalaxyParticles';
    this.uCam = uniform(new THREE.Vector3());
    this.uFade = uniform(0);
    this.uInside = uniform(0);   // 0 outside the galaxy .. 1 deep inside the disk (eye adaptation + extinction)
    this.insideGain = 0.2;
    this.uInsideGain = uniform(this.insideGain);
    this.uGlowOut = uniform(LAYERS.glow.out); // glow carries the unresolved light when the impostor is seen edge-on
    this.fade = 0;
    this.layers = {};
    this.params = null;
    this.ready = false;
    this._gen = null;
    const caps = { stars, glow, knots, dust };
    for (const name of Object.keys(LAYERS)) {
      const cap = Math.max(2, caps[name] | 0);
      const L = { name, cap, cfg: LAYERS[name], count: 0 };
      L.A = new Float32Array(cap * 4); L.B = new Float32Array(cap * 4);
      L.attrA = new THREE.InstancedBufferAttribute(L.A, 4); L.attrB = new THREE.InstancedBufferAttribute(L.B, 4);
      L.uNearIn = uniform(300); L.uNearOut = uniform(2000); L.uGain = uniform(L.cfg.gain);
      L.sprite = new THREE.Sprite(this._material(L));
      L.sprite.count = 0; L.sprite.frustumCulled = false; L.sprite.visible = false;
      L.sprite.renderOrder = renderOrder + (name === 'dust' ? 2 : name === 'glow' ? 0 : 1);
      this.group.add(L.sprite);
      this.layers[name] = L;
    }
    this.center = new UPos();
    this.quat = new THREE.Quaternion();
    this.frame = null;
  }

  _material(L) {
    const c = L.cfg;
    const A = instancedBufferAttribute(L.attrA), B = instancedBufferAttribute(L.attrB);
    const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, sizeAttenuation: false });
    m.blending = c.blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending;
    const pos = A.xyz;
    m.positionNode = pos.mul(KM_PER_LY);
    const d = max(length(pos.sub(this.uCam)), 1e-3);
    const truePx = A.w.div(d.mul(uPixelAngle));
    const px = clamp(truePx, c.minPx, c.maxPx);
    m.sizeNode = px;
    const cover = min(truePx.div(px), 1).pow(c.fluxPow);
    const near = smoothstep(L.uNearIn, L.uNearOut, d);
    const q = uv().sub(0.5).mul(2), r2 = dot(q, q);
    const shape = exp(r2.mul(-c.k)).mul(clamp(float(1).sub(r2), 0, 1));
    if (c.blend === 'add') {
      const outG = L.name === 'glow' ? this.uGlowOut : float(c.out);
      const adapt = mix(outG, float(c.in), this.uInside);
      const g = varying(B.xyz.mul(B.w.mul(cover).mul(near).mul(this.uFade).mul(uGalaxyBright).mul(L.uGain).mul(adapt)));
      m.colorNode = g.mul(shape);
      m.opacityNode = float(1);
    } else {
      // true extinction: multiply what is behind by a reddened transmission (blue absorbed more)
      m.blending = THREE.MultiplyBlending; m.premultipliedAlpha = true;
      // from inside, thin out the far mid-plane dust so the band shows rifts instead of one opaque stripe
      const far = mix(float(1), mix(float(1), float(0.3), smoothstep(2500, 12000, d)), this.uInside);
      const a = varying(B.w.mul(cover).mul(near).mul(this.uFade).mul(L.uGain).mul(far));
      const tau = clamp(a.mul(shape), 0, 0.97);
      m.colorNode = vec3(1).sub(vec3(0.7, 0.86, 1.0).mul(tau));
      m.opacityNode = float(1);
    }
    return m;
  }

  /** Begin (re)building the model for params. frame = makeGalaxyFrame-like {center,u,v,n,worldToLocal}. */
  setGalaxy(params, frame, { centerUPos = null, nearScale = null, starsCount = null, localDust = null } = {}) {
    this.params = params; this.frame = frame; this.localDust = localDust;
    if (centerUPos) this.center.copy(centerUPos); else this.center.set(frame.center[0], frame.center[1], frame.center[2]);
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...frame.u), new THREE.Vector3(...frame.v), new THREE.Vector3(...frame.n));
    this.quat.setFromRotationMatrix(m);
    const R = params.radiusLy;
    const ns = nearScale ?? Math.min(1, Math.max(0.15, R / 52000));
    const L = this.layers;
    L.stars.uNearIn.value = 300 * ns; L.stars.uNearOut.value = 2000 * ns;
    L.knots.uNearIn.value = 250 * ns; L.knots.uNearOut.value = 1500 * ns;
    L.dust.uNearIn.value = 200 * ns; L.dust.uNearOut.value = 1200 * ns;
    L.glow.uNearIn.value = R * 0.1; L.glow.uNearOut.value = R * 0.26;
    this.ready = false;
    for (const l of Object.values(L)) { l.count = 0; l.sprite.count = 0; l.sprite.visible = false; }
    this._gen = this._build(params, starsCount);
  }

  /** Continue the incremental build for up to `ms` milliseconds. Returns true when complete. */
  step(ms = 6) {
    if (!this._gen) return this.ready;
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      const r = this._gen.next();
      if (r.done) { this._gen = null; this._finish(); return true; }
    }
    return false;
  }

  buildNow() { while (!this.step(1000)); }

  _finish() {
    for (const l of Object.values(this.layers)) {
      l.attrA.needsUpdate = true; l.attrB.needsUpdate = true;
      l.sprite.count = Math.max(0, l.count); l.sprite.visible = l.count > 0;
      // keep surface brightness independent of particle count
      l.uGain.value = l.cfg.gain * (l.cfg.refN / Math.max(1, l.count)) * (l.name === 'dust' ? 1 : 1);
      if (l.name === 'dust') l.uGain.value = Math.min(1.2, l.cfg.gain * Math.sqrt(l.cfg.refN / Math.max(1, l.count)));
    }
    this.ready = true;
  }

  *_build(p, starsCount) {
    const rng = new RNG(hash32((p.seed | 0) * 31 + 17));
    const R = p.radiusLy, pt = [0, 0, 0, 0], col = [0, 0, 0];
    const isE = p.type === 'elliptical' || p.type === 'dwarf_sph';
    const isDSph = p.type === 'dwarf_sph';
    const L = this.layers;
    const surf = (p.surfaceBrightness ?? 1) * (p.type === 'irregular' ? 0.45 : isDSph ? 0.3 : 1);
    // --- stars ---
    const S = L.stars; const nS = Math.min(S.cap, starsCount ?? S.cap);
    for (let i = 0; i < nS; i++) {
      sampleClean(p, rng, pt);
      const rN = Math.hypot(pt[0], pt[1]) / R;
      popColor(pt[3], rng, col, rN);
      const o = i * 4;
      S.A[o] = pt[0]; S.A[o + 1] = pt[1]; S.A[o + 2] = pt[2];
      S.A[o + 3] = R * 0.0012 * (0.6 + rng.next() * 0.8) * (isDSph ? 0.6 : 1);
      let lum = 0.3 + Math.pow(rng.next(), 3) * 3.0;
      if (pt[3] === 1) lum *= 1.7 * armWeight(p, pt[0], pt[1]);
      else if (pt[3] === 2) lum *= 0.75;
      lum *= edgeTaper(p, pt) * (pt[3] === 2 ? 1 : flocc(p, pt[0], pt[1]));
      S.B[o] = col[0]; S.B[o + 1] = col[1]; S.B[o + 2] = col[2]; S.B[o + 3] = lum * surf;
      S.count = i + 1;
      if ((i & 4095) === 4095) yield;
    }
    // --- glow (unresolved light) ---
    const G = L.glow;
    for (let i = 0; i < G.cap; i++) {
      sampleClean(p, rng, pt);
      const rN = Math.hypot(pt[0], pt[1]) / R;
      popColor(pt[3], rng, col, rN);
      const o = i * 4;
      G.A[o] = pt[0]; G.A[o + 1] = pt[1]; G.A[o + 2] = pt[2] * 0.7;
      G.A[o + 3] = R * (isE ? 0.09 : 0.05) * (0.7 + rng.next() * 0.6);
      const rr = Math.hypot(pt[0], pt[1], pt[2]) / R;
      const out = isE ? 1 : 1 - smoothstepJS(0.5, 1.0, rr);
      G.B[o] = col[0]; G.B[o + 1] = col[1]; G.B[o + 2] = col[2]; G.B[o + 3] = (0.7 + 0.6 * rng.next()) * surf * out;
      G.count = i + 1;
      if ((i & 2047) === 2047) yield;
    }
    // --- HII knots (young arm regions), clustered in small complexes ---
    const K = L.knots;
    if (!isE) {
      let n = 0, guard = 0;
      while (n < K.cap && guard++ < K.cap * 60) {
        sampleClean(p, rng, pt);
        if (pt[3] !== 1) continue;
        const members = 1 + Math.floor(rng.next() * 4);
        const cs = R * 0.004;
        for (let m = 0; m < members && n < K.cap; m++, n++) {
          const o = n * 4;
          K.A[o] = pt[0] + rng.normal() * cs; K.A[o + 1] = pt[1] + rng.normal() * cs; K.A[o + 2] = pt[2] * 0.5 + rng.normal() * cs * 0.3;
          K.A[o + 3] = R * 0.0032 * (0.5 + rng.next() * 1.1);
          const c = rng.chance(0.1) ? POP_COLORS.knotO3 : (rng.chance(0.2) ? POP_COLORS.young : POP_COLORS.knot);
          K.B[o] = c[0]; K.B[o + 1] = c[1]; K.B[o + 2] = c[2]; K.B[o + 3] = (0.6 + Math.pow(rng.next(), 2) * 2.5) * surf * armWeight(p, pt[0], pt[1]) * (p.type === 'irregular' || p.magellanic ? 2.2 : 1);
        }
        K.count = n;
        if ((guard & 1023) === 1023) yield;
      }
    }
    // --- dust: clumpy clouds following the dust field (lanes on the inner edge of arms, rifts) ---
    const D = L.dust;
    if (!isE) {
      const h = p.scaleLengthLy || R / 5, hz = p.scaleHeightLy || 1000;
      let n = 0, guard = 0;
      // local dark clouds around a viewpoint (the Sun): seen from inside they form the rifts that split the band
      const ld = this.localDust;
      if (ld) {
        const c = ld.center, k = ld.count | 0;
        while (n < k && n < D.cap) {
          const r = 450 + Math.pow(rng.next(), 0.8) * (ld.radius || 3500);
          const l = rng.chance(0.6) ? rng.range(-35, 85) * Math.PI / 180 : rng.range(0, 2 * Math.PI);
          const b = rng.normal() * 0.075;
          const x = c[0] + r * Math.cos(l), y = c[1] + r * Math.sin(l), z = c[2] + r * Math.tan(b) * 0.9;
          const members = 3 + Math.floor(rng.next() * 9), cs = r * (0.035 + 0.05 * rng.next());
          const dens = 0.35 + 0.6 * rng.next();
          for (let m = 0; m < members && n < D.cap; m++, n++) {
            const o = n * 4;
            D.A[o] = x + rng.normal() * cs; D.A[o + 1] = y + rng.normal() * cs; D.A[o + 2] = z + rng.normal() * cs * 0.35;
            D.A[o + 3] = cs * (0.8 + rng.next() * 1.2);
            D.B[o] = 1; D.B[o + 1] = 1; D.B[o + 2] = 1; D.B[o + 3] = dens * (0.5 + 0.5 * rng.next());
          }
        }
        D.count = n;
      }
      const irr = p.type === 'irregular';
      while (n < D.cap && guard++ < D.cap * 20) {
        const rr = irr ? Math.abs(rng.normal()) * R * 0.45 : -h * 1.25 * Math.log(Math.max(1e-9, rng.next() * rng.next()));
        if (rr > R * 1.05) continue;
        const th = rng.range(0, Math.PI * 2), x = rr * Math.cos(th), y = rr * Math.sin(th);
        const df = dustField(p, x, y);
        if (rng.next() * 1.3 > df) continue;
        const cz = rng.normal() * hz * (irr ? 0.5 : 0.14);
        const members = 4 + Math.floor(rng.next() * 11), cs = R * (0.004 + 0.008 * rng.next());
        const dens = 0.5 + 0.7 * rng.next();
        for (let m = 0; m < members && n < D.cap; m++, n++) {
          const o = n * 4;
          D.A[o] = x + rng.normal() * cs; D.A[o + 1] = y + rng.normal() * cs; D.A[o + 2] = cz + rng.normal() * cs * 0.12;
          D.A[o + 3] = R * 0.0065 * (0.5 + rng.next() * 0.9);
          D.B[o] = 1; D.B[o + 1] = 1; D.B[o + 2] = 1;
          D.B[o + 3] = dens * (0.5 + 0.6 * rng.next());
        }
        D.count = n;
        if ((guard & 2047) === 2047) yield;
      }
    }
  }

  /** Per-frame: place the group relative to the camera and set the fade. */
  update(engine, fade, camLy) {
    this.fade = fade;
    this.uFade.value = fade;
    const vis = fade > 0.002 && this.ready;
    this.group.visible = vis;
    if (!vis || !this.frame) return;
    engine.relKm(this.center, this.group.position);
    this.group.quaternion.copy(this.quat);
    const loc = this.frame.worldToLocal([camLy.x, camLy.y, camLy.z], _loc);
    this.uCam.value.set(loc[0], loc[1], loc[2]);
    const p = this.params, R = p.radiusLy, hz = p.scaleHeightLy || R * 0.02;
    const isE = p.type === 'elliptical' || p.type === 'dwarf_sph';
    const inside = isE ? 1 - smoothstepJS(R * 0.2, R * 0.9, Math.hypot(loc[0], loc[1], loc[2]))
      : (1 - smoothstepJS(R * 0.85, R * 1.25, Math.hypot(loc[0], loc[1]))) * (1 - smoothstepJS(hz * 2, hz * 14, Math.abs(loc[2])));
    this.uInside.value = inside;
    // edge-on, the flat impostor quad shows nothing: let the particle glow layer carry the unresolved light
    const dl = Math.hypot(loc[0], loc[1], loc[2]) || 1, faceOn = Math.abs(loc[2]) / dl;
    this.uGlowOut.value = isE ? (p.type === 'dwarf_sph' ? 0.35 : 1) : LAYERS.glow.out + (0.75 - LAYERS.glow.out) * Math.pow(1 - faceOn, 3);
  }

  dispose() { for (const l of Object.values(this.layers)) l.sprite.material.dispose(); }
}
const _loc = [0, 0, 0];

/** The Milky Way: full-resolution particle model + the Sun's galactic orbit line. */
export class MilkyWay {
  constructor(engine, { stars = 420000, glow = 9000, knots = 7000, dust = 40000 } = {}) {
    this.engine = engine;
    this.params = MILKY_WAY;
    this.frame = milkyWayFrame();
    this.model = new GalaxyParticles({ stars, glow, knots, dust, renderOrder: -20 });
    this.model.setGalaxy({ ...MILKY_WAY, surfaceBrightness: 1 }, this.frame, { nearScale: 1, localDust: { center: SUN_IN_MW_LOCAL, count: 1600, radius: 3500 } });
    this.center = this.model.center;
    this.group = new THREE.Group();
    this.group.add(this.model.group);
    this.orbit = this._makeOrbit();
    engine.scene.add(this.group);
    engine.scene.add(this.orbit);
  }

  build() { this.model.buildNow(); }

  _makeOrbit() {
    const N = 720, R = 26670, pos = new Float32Array((N + 1) * 3), t = new Float32Array(N + 1);
    const sunAng = Math.PI; // Sun at local (-R, 0); moves towards +y (l = 90 deg), i.e. decreasing angle
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2; // angle behind the Sun (trail)
      const ang = sunAng + a;
      pos[i * 3] = R * Math.cos(ang); pos[i * 3 + 1] = R * Math.sin(ang); pos[i * 3 + 2] = 65;
      t[i] = i / N;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aT', new THREE.BufferAttribute(t, 1));
    const m = new THREE.LineBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const at = attribute('aT', 'float');
    const trail = float(1).sub(at).pow(2.2);
    m.colorNode = vec3(0.55, 0.85, 1.6).mul(float(0.22).add(trail.mul(2.6)));
    m.opacityNode = float(1);
    this.uOrbitFade = uniform(1);
    m.colorNode = m.colorNode.mul(this.uOrbitFade);
    const line = new THREE.Line(g, m);
    line.frustumCulled = false; line.renderOrder = -5; line.visible = false;
    line.scale.setScalar(KM_PER_LY);
    return line;
  }

  /** fade: 0..1 visibility of the particle model. */
  update(ctx, fade, camLy, orbitOn) {
    this.model.update(ctx.engine, fade, camLy);
    const o = this.orbit;
    o.visible = !!orbitOn;
    if (o.visible) {
      ctx.engine.relKm(this.center, o.position);
      o.quaternion.copy(this.model.quat);
      // fade the line out when very far from the galaxy
      const d = camLy.distanceTo(_gc.set(...this.frame.center));
      this.uOrbitFade.value = 1 - smoothstepJS(1.5e6, 4e6, d);
    }
  }
}
const _gc = new THREE.Vector3();
export function smoothstepJS(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
