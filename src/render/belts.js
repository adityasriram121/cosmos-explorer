// Asteroid belt, Kuiper belt and Oort cloud particle systems.
// The caller positions `object` at the star every frame (object.position = engine.relKm(starUPos)).
// Particles are float32 km relative to the star, world-frame axes; the orbital plane is world XZ
// (ecliptic) unless `normal` is given. Belt particles orbit in the shader (Keplerian n ∝ r^-1.5)
// driven by ctx.jd, so they follow simulation time.
import * as THREE from 'three/webgpu';
import {
  attribute, uniform, float, vec3, vec4, uv, modelViewMatrix, modelViewPosition, varying,
  length, normalize, smoothstep, max, min, exp, cos, sin, fract, dot,
} from 'three/tsl';
import { KM_PER_AU, J2000 } from '../core/frames.js';
import { RNG } from '../procedural/rng.js';

const AU = KM_PER_AU;
const _q = new THREE.Vector3();
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

function quadGeo(attrs) {
  const q = new THREE.Sprite().geometry, geo = new THREE.BufferGeometry();
  geo.setIndex(q.index); geo.setAttribute('position', q.attributes.position); geo.setAttribute('uv', q.attributes.uv);
  for (const [k, v] of Object.entries(attrs)) geo.setAttribute(k, new THREE.InstancedBufferAttribute(v.array, v.size));
  return geo;
}
function makeSprite(material, geo, count, normal) {
  const s = new THREE.Sprite(material); s.geometry = geo; s.count = count; s.frustumCulled = false;
  if (normal) s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), _q.copy(normal).normalize());
  return s;
}
const softDisc = () => { const c = uv().sub(0.5), r2 = dot(c, c).mul(4); return exp(r2.mul(-4.5)).mul(float(1).sub(r2).max(0)); };
function linColor(hex) { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }

/**
 * Shared orbiting-belt material. aOrb = (r km, theta0, n rad/day, h km), aCol = (rgb, sizeKm).
 * Brightness: gain * min(1.5, dRef/d) * phase law; tiny pixel sprites with a minimum size.
 */
function beltMaterial({ dRefKm, gain, minPx, uT, uPA }) {
  const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
  const orb = attribute('aOrb', 'vec4'), col = attribute('aCol', 'vec4');
  const r = orb.x, th = orb.y.add(orb.z.mul(uT)), phi = fract(orb.y.mul(7.31)).mul(6.2831853);
  const local = vec3(r.mul(cos(th)), orb.w.mul(sin(th.add(phi))), r.mul(sin(th)).negate());
  const viewP = modelViewMatrix.mul(vec4(local, 1)).xyz;
  const d = length(viewP);
  const pxTrue = col.w.div(d.mul(uPA));
  const px = max(pxTrue, float(minPx));
  const k = float(dRefKm).div(d);
  const fall = min(float(1.5), k); // ~1/d: individual specks near you, a faint band/ring from afar
  // phase law: brighter near opposition (Sun behind the viewer)
  const toSun = normalize(modelViewPosition.sub(viewP)), toCam = normalize(viewP.negate());
  const ph = dot(toSun, toCam).mul(0.5).add(0.5);
  const phase = ph.mul(ph).mul(0.75).add(0.25);
  const uGain = uniform(gain);
  const I = varying(fall.mul(phase).mul(uGain));
  m.positionNode = local; m.sizeNode = px;
  m.colorNode = col.rgb.mul(I).mul(softDisc());
  return { material: m, uGain };
}

function orbitalRate(rKm, massSun) { const a = rKm / AU; return 2 * Math.PI / (365.25 * Math.pow(a, 1.5)) * Math.sqrt(massSun); }

function makeBelt(particles, { count, normal, massSun, dRefKm, gain, minPx, hideBeyondKm }) {
  const orb = new Float32Array(count * 4), col = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const p = particles(i);
    orb[i * 4] = p.r; orb[i * 4 + 1] = p.theta; orb[i * 4 + 2] = orbitalRate(p.r, massSun); orb[i * 4 + 3] = p.h;
    col[i * 4] = p.c[0]; col[i * 4 + 1] = p.c[1]; col[i * 4 + 2] = p.c[2]; col[i * 4 + 3] = p.size;
  }
  const uT = uniform(0), uPA = uniform(0.001);
  const { material, uGain } = beltMaterial({ dRefKm, gain, minPx, uT, uPA });
  const geo = quadGeo({ aOrb: { array: orb, size: 4 }, aCol: { array: col, size: 4 } });
  const sprite = makeSprite(material, geo, count, normal);
  const object = new THREE.Group(); object.add(sprite);
  const wp = new THREE.Vector3();
  return {
    object, sprite, uGain,
    update(ctx) {
      uT.value = ctx.jd - J2000; uPA.value = ctx.pixelAngle;
      object.getWorldPosition(wp);
      sprite.visible = wp.length() < hideBeyondKm;
    },
    dispose() { object.removeFromParent(); geo.dispose(); material.dispose(); },
  };
}

/**
 * Main asteroid belt: rocky grey-brown specks with Kirkwood gaps and differential Keplerian rotation.
 * @returns {{ object: THREE.Group, update(ctx, opts?): void, dispose(): void }}
 */
export function createAsteroidBelt({ innerKm = 2.1 * AU, outerKm = 3.3 * AU, count = 20000, thicknessKm, seed = 1, color, normal, massSun = 1, brightness = 1 } = {}) {
  const rng = new RNG(seed);
  thicknessKm = thicknessKm ?? (outerKm * 0.17);
  const span = outerKm - innerKm;
  const sol = innerKm > 1.6 * AU && innerKm < 2.6 * AU && outerKm > 2.9 * AU && outerKm < 4.2 * AU;
  // Kirkwood gaps: 3:1, 5:2, 7:3, 2:1 resonances with Jupiter
  const gaps = sol ? [[2.502, 0.03, 0.92], [2.825, 0.025, 0.85], [2.958, 0.018, 0.75], [3.279, 0.03, 0.9]].map(([a, w, k]) => [a * AU, w * AU, k])
    : [[0.33, 0.025, 0.9], [0.6, 0.02, 0.85], [0.71, 0.015, 0.7], [0.97, 0.025, 0.85]].map(([f, w, k]) => [innerKm + f * span, w * span / 1.2, k]);
  const types = [[0.42, 0.42, 0.45], [0.8, 0.63, 0.47], [0.64, 0.63, 0.62], [0.55, 0.48, 0.42]];
  const tint = color ? linColor(color) : null;
  const particles = () => {
    let r;
    for (;;) {
      r = innerKm - 0.05 * span + rng.next() * span * 1.1;
      const x = (r - innerKm) / span;
      let w = sstep(-0.06, 0.06, x) * (1 - sstep(0.92, 1.06, x)) * (1.15 - 0.5 * x);
      for (const [g, gw, k] of gaps) w *= 1 - k * Math.exp(-(((r - g) / gw) ** 2));
      if (rng.next() < w) break;
    }
    const t = rng.next();
    let c = t < 0.5 ? types[0] : t < 0.85 ? types[1] : t < 0.95 ? types[2] : types[3];
    if (tint) c = c.map((v, i) => v * 0.5 + tint[i] * 0.5 * (v / 0.6));
    const b = rng.logRange(0.35, 1.5);
    const incl = Math.abs(rng.normal()) * 0.5;
    return { r, theta: rng.range(0, Math.PI * 2), h: incl * thicknessKm * (rng.chance(0.5) ? 1 : -1), c: [c[0] * b, c[1] * b, c[2] * b], size: rng.logRange(20, 400) };
  };
  const belt = makeBelt(particles, { count, normal, massSun, dRefKm: 1.3 * AU, gain: 0.8 * brightness, minPx: 1.25, hideBeyondKm: outerKm * 4000 });
  return { object: belt.object, update: (ctx, _opts = {}) => belt.update(ctx), dispose: belt.dispose, uniforms: { gain: belt.uGain } };
}

/** Kuiper belt: icier, bluish-white (some red KBOs), thicker torus with plutinos + cold classical core. */
export function createKuiperBelt({ innerKm = 30 * AU, outerKm = 50 * AU, count = 30000, seed = 2, normal, massSun = 1, brightness = 1 } = {}) {
  const rng = new RNG(seed);
  const span = outerKm - innerKm, sol = Math.abs(innerKm / AU - 30) < 8 && Math.abs(outerKm / AU - 50) < 12;
  const plutino = sol ? 39.4 * AU : innerKm + 0.47 * span;
  const cold0 = sol ? 42.5 * AU : innerKm + 0.62 * span, cold1 = sol ? 47.5 * AU : innerKm + 0.87 * span;
  const particles = () => {
    const u = rng.next(); let r, incl;
    if (u < 0.17) { r = plutino + rng.normal() * 0.25 * AU * span / (20 * AU); incl = Math.abs(rng.normal()) * 0.17; }
    else if (u < 0.62) { r = rng.range(cold0, cold1); incl = Math.abs(rng.normal()) * 0.04; }
    else { r = innerKm + Math.pow(rng.next(), 0.7) * span * 1.35; incl = Math.abs(rng.normal()) * 0.28; }
    const ice = rng.next();
    const c = ice < 0.55 ? [0.72, 0.83, 1.0] : ice < 0.8 ? [0.9, 0.93, 1.0] : [1.0, 0.72, 0.55];
    const b = rng.logRange(0.4, 1.5);
    return { r, theta: rng.range(0, Math.PI * 2), h: r * Math.sin(incl) * (rng.chance(0.5) ? 1 : -1), c: [c[0] * b, c[1] * b, c[2] * b], size: rng.logRange(50, 600) };
  };
  const belt = makeBelt(particles, { count, normal, massSun, dRefKm: 10 * AU, gain: 0.8 * brightness, minPx: 1.25, hideBeyondKm: outerKm * 4000 });
  return { object: belt.object, update: (ctx) => belt.update(ctx), dispose: belt.dispose, uniforms: { gain: belt.uGain } };
}

/**
 * Oort cloud: faint spherical shell of icy specks (flattened inner Hills cloud) + a barely visible
 * volumetric haze, so from ~1–3 ly the shell reads as a ghostly sphere. Invisible from inside the planetary system.
 */
export function createOortCloud({ innerKm = 2000 * AU, outerKm = 100000 * AU, count = 60000, seed = 3, normal, brightness = 1 } = {}) {
  const rng = new RNG(seed);
  const uPA = uniform(0.001), uGain = uniform(brightness), uHaze = uniform(brightness);
  const hills = Math.min(outerKm, Math.max(innerKm * 3, 20000 * AU));
  // ---- specks
  const P = new Float32Array(count * 4), C = new Float32Array(count * 4);
  const v = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    let r, flat;
    if (rng.next() < 0.35) { r = innerKm * Math.pow(hills / innerKm, rng.next()); flat = 0.35 + 0.65 * (r - innerKm) / (hills - innerKm); }
    else { r = Math.cbrt(rng.range(hills ** 3, outerKm ** 3)); r = hills + (r - hills) * (0.6 + 0.4 * rng.next()); flat = 1; }
    rng.unitVector(v);
    P[i * 4] = v[0] * r; P[i * 4 + 1] = v[2] * r * flat; P[i * 4 + 2] = v[1] * r; P[i * 4 + 3] = rng.logRange(200, 2000);
    const b = rng.logRange(0.3, 1.4) * (r < hills ? 0.3 : 1), w = rng.next() * 0.25;
    C[i * 4] = (0.75 + w) * b; C[i * 4 + 1] = (0.85 + w * 0.6) * b; C[i * 4 + 2] = b; C[i * 4 + 3] = 1;
  }
  const mS = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
  {
    const pos = attribute('aPos', 'vec4'), col = attribute('aCol', 'vec4');
    const viewP = modelViewMatrix.mul(vec4(pos.xyz, 1)).xyz, d = length(viewP);
    const starD = length(modelViewPosition);
    const inside = smoothstep(float(500 * AU), float(15000 * AU), starD);
    const fall = min(float(1), float(20000 * AU).div(d));
    const I = varying(fall.mul(inside).mul(uGain).mul(0.9));
    mS.positionNode = pos.xyz; mS.sizeNode = max(pos.w.div(d.mul(uPA)), float(1.2));
    mS.colorNode = col.rgb.mul(I).mul(softDisc());
  }
  const gS = quadGeo({ aPos: { array: P, size: 4 }, aCol: { array: C, size: 4 } });
  const specks = makeSprite(mS, gS, count, normal);
  // ---- haze (world-sized soft sprites, limb-brightened shell)
  const NH = 2600, HP = new Float32Array(NH * 4), HC = new Float32Array(NH * 4);
  for (let i = 0; i < NH; i++) {
    const inner = i < NH * 0.15;
    const r = inner ? rng.range(innerKm * 2, hills) : Math.pow(rng.next(), 0.5) * 0.3 * outerKm + 0.7 * outerKm;
    rng.unitVector(v); const flat = inner ? 0.45 : 0.97;
    HP[i * 4] = v[0] * r; HP[i * 4 + 1] = v[2] * r * flat; HP[i * 4 + 2] = v[1] * r;
    HP[i * 4 + 3] = (inner ? rng.range(0.5, 1.0) * hills : rng.range(0.16, 0.3) * outerKm);
    const t = rng.next();
    HC[i * 4] = 0.55 + 0.25 * t; HC[i * 4 + 1] = 0.7 + 0.15 * t; HC[i * 4 + 2] = 1; HC[i * 4 + 3] = inner ? 0.6 : 1;
  }
  const mH = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
  {
    const pos = attribute('aPos', 'vec4'), col = attribute('aCol', 'vec4');
    const viewP = modelViewMatrix.mul(vec4(pos.xyz, 1)).xyz, d = length(viewP);
    const pxTrue = pos.w.div(d.mul(uPA)), px = max(pxTrue, float(1.5));
    const starD = length(modelViewPosition);
    const fade = smoothstep(float(0.25 * outerKm), float(0.9 * outerKm), starD)
      .mul(smoothstep(pos.w.mul(0.3), pos.w.mul(1.5), d)).mul(pxTrue.div(px).pow(2));
    const I = varying(fade.mul(col.a).mul(uHaze).mul(0.0016));
    mH.positionNode = pos.xyz; mH.sizeNode = px;
    const c = uv().sub(0.5), r2 = dot(c, c).mul(4);
    mH.colorNode = col.rgb.mul(I).mul(exp(r2.mul(-3.0)).mul(float(1).sub(r2).max(0)));
  }
  const gH = quadGeo({ aPos: { array: HP, size: 4 }, aCol: { array: HC, size: 4 } });
  const haze = makeSprite(mH, gH, NH, normal);
  const object = new THREE.Group(); object.add(haze); object.add(specks);
  return {
    object,
    update(ctx) { uPA.value = ctx.pixelAngle; },
    dispose() { object.removeFromParent(); gS.dispose(); gH.dispose(); mS.dispose(); mH.dispose(); },
    uniforms: { gain: uGain, haze: uHaze },
  };
}
