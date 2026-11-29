// Close-up star rendering: animated photosphere + corona/glare sprite (bodies agent).
// createStar({ radiusKm, teffK, seed, kind }) -> { object, update(ctx, { distKm }), dispose() }
import * as THREE from 'three/webgpu';
import {
  Fn, If, uniform, float, vec3, uv, positionLocal, positionWorld, normalWorld, time, mix, smoothstep, saturate,
  exp, pow, abs, max, length, atan, cos, sin, normalize, dot,
} from 'three/tsl';
import { starColor, cellular, fbm, fbm3, noise, seedOffset, getSphereGeometry } from './bodyShaders.js';
import { R_SUN_KM, LY_PER_PC, KM_PER_LY } from '../core/frames.js';

export { starColor };

const T_SUN = 5772;

/** Apparent magnitude of a blackbody star of given radius/teff at distance (km). */
function apparentMagKm(radiusKm, teffK, distKm) {
  const lum = (radiusKm / R_SUN_KM) ** 2 * (teffK / T_SUN) ** 4;
  const dPc = Math.max(distKm / KM_PER_LY / LY_PER_PC, 1e-12);
  return 4.83 - 2.5 * Math.log10(Math.max(lum, 1e-12)) + 5 * Math.log10(dPc) - 5;
}

function photosphereMaterial(U, opts) {
  const { teffK, kind, radiusKm } = opts;
  const so = seedOffset(opts.seed);
  const seedV = vec3(so[0], so[1], so[2]);
  const p = normalize(positionLocal);
  const V = normalize(positionWorld);
  const N = normalize(normalWorld);
  const mu = saturate(dot(N, V.negate()));
  const t = time;
  const compact = kind !== 'star';

  let surf = float(1);
  if (!compact) {
    // boiling convection: low-frequency time-varying domain warp + 3D cellular granules
    const warp = fbm3(p.mul(3.0).add(seedV).add(vec3(0, t.mul(0.011), t.mul(0.007))), 2);
    const gp = p.mul(U.granScale).add(warp.mul(0.9)).add(vec3(t.mul(0.021), t.mul(-0.013), t.mul(0.017)));
    const c1 = cellular(gp, float(0.92));
    // granules: bright rounded cells (individual brightness) separated by soft dark intergranular lanes
    const lane1 = smoothstep(0.0, 0.32, c1.y.sub(c1.x));
    const g1 = lane1.mul(float(1).sub(c1.x.mul(c1.x).mul(0.45))).mul(c1.z.mul(0.35).add(0.75));
    const c2 = cellular(gp.mul(3.1).add(13.7), float(0.92));
    const g2 = smoothstep(0.0, 0.3, c2.y.sub(c2.x)).mul(c2.z.mul(0.3).add(0.7));
    const gran = mix(float(0.72), g1, U.granFade1).mul(mix(float(1), g2.mul(0.3).add(0.8), U.granFade2));
    surf = mix(float(1), gran.mul(1.05).add(0.25), U.granContrast);
    // supergranulation / mesogranulation brightness
    surf = surf.mul(fbm(p.mul(7.0).add(seedV).add(t.mul(0.004)), 3).mul(0.16).add(1));
  } else {
    // compact objects: smooth, faint large-scale mottling / magnetic hot spots
    surf = fbm(p.mul(2.5).add(seedV).add(t.mul(0.02)), 3).mul(0.12).add(1);
  }

  // starspots + faculae (cool stars)
  let spotMul = float(1), fac = float(0), spotTint = vec3(1, 1, 1);
  if (!compact && teffK < 7500) {
    // spot groups seeded on a cellular lattice: round-ish umbrae inside filamentary penumbrae
    const ay = abs(p.y);
    const band = mix(smoothstep(0.08, 0.2, ay).mul(smoothstep(0.62, 0.42, ay)), float(1), U.spotAnyLat);
    const sq = p.mul(U.spotFreq).add(seedV.mul(1.7)).add(vec3(0, 0, t.mul(0.0008)));
    const warpS = fbm3(p.mul(U.spotFreq.mul(5)).add(seedV), 2).mul(0.18);
    const sc = cellular(sq.add(warpS), float(0.85));
    const active = smoothstep(U.spotThr, U.spotThr.add(0.04), sc.z.mul(band));
    const rad = sc.z.mul(0.9).sub(0.45).abs().mul(0.5).add(0.12);
    const dd = sc.x.div(rad).add(noise(p.mul(U.spotFreq.mul(14))).mul(0.12));
    const pen = smoothstep(1.0, 0.85, dd).mul(active);
    const umb = smoothstep(0.5, 0.38, dd).mul(active);
    const fil = noise(p.mul(320).add(seedV)).mul(0.5).add(0.5);
    spotMul = mix(mix(float(1), fil.mul(0.22).add(0.5), pen), float(0.07), umb);
    spotTint = mix(mix(vec3(1, 1, 1), vec3(1, 0.8, 0.6), pen), vec3(1, 0.55, 0.3), umb);
    fac = smoothstep(2.6, 1.1, dd).mul(active).mul(float(1).sub(pen)).mul(pow(float(1).sub(mu), 1.4)).mul(0.7)
      .mul(fbm(p.mul(90).add(seedV), 2).mul(0.6).add(0.7));
  }

  // limb darkening (quadratic law) + limb reddening
  const om = float(1).sub(mu);
  const ld = max(float(1).sub(om.mul(U.limbA)).sub(om.mul(om).mul(U.limbB)), 0.0);
  // blackbody-like colour ramp: cooler (dimmer) regions — limb, lanes, spots — shift to deep orange/red,
  // hot granule centres towards the star's white-hot colour.
  const deep = pow(U.color, U.deepPow);
  const Iraw = ld.mul(surf).mul(spotMul);
  const cool = deep.mul(vec3(1.0, 0.52, 0.26));
  const hotc = mix(deep, U.color, 0.3);
  const ramp = mix(cool, hotc, smoothstep(0.15, 1.05, Iraw));
  const tint = mix(ramp, hotc, U.limbRedden.oneMinus().mul(0.7));
  const rgb = tint.mul(spotTint).mul(U.bright).mul(Iraw).add(hotc.mul(fac).mul(U.bright));
  const m = new THREE.MeshBasicNodeMaterial();
  m.colorNode = rgb;
  m.fog = false;
  return m;
}

function coronaMaterial(U, opts) {
  const so = seedOffset(opts.seed + 7);
  const seedV = vec3(so[0], so[1], so[2]);
  const q = uv().sub(0.5).mul(2);
  const rN = length(q);
  const rPx = rN.mul(U.halfPx);
  const rL = rPx.div(max(U.limbPx, 1e-5)); // radius in limb radii
  const ang = atan(q.y, q.x);
  const t = time;
  const above = max(rL.sub(1), 0);
  const ca = cos(ang), sa = sin(ang);

  // K-corona with streamers + chromosphere/prominences — evaluated only when the disc is resolved
  const coronaRGB = Fn(() => {
    const res = vec3(0).toVar();
    If(U.limbPx.greaterThan(2.0).and(rL.lessThan(14)), () => {
      const st = fbm(vec3(ca.mul(3.5), sa.mul(3.5), rL.mul(0.06).sub(t.mul(0.004))).add(seedV), 3).mul(0.5).add(0.5);
      const fine = abs(noise(vec3(ca.mul(26), sa.mul(26), rL.mul(0.08).add(t.mul(0.006))).add(seedV))).oneMinus();
      const streamers = pow(saturate(st), 3.0).mul(2.4).add(0.25).mul(pow(fine, 3.0).mul(0.9).add(0.45));
      const rc = max(rL, 1.0);
      const corona = pow(rc, -3.2).mul(streamers).mul(U.coronaI).mul(smoothstep(0.96, 1.0, rL)).mul(smoothstep(2.0, 6.0, U.limbPx));
      res.addAssign(U.color.mul(corona));
      If(U.limbPx.greaterThan(6.0).and(rL.lessThan(1.4)), () => {
        const chromo = exp(above.div(0.012).negate()).mul(smoothstep(0.985, 1.0, rL));
        const prom = smoothstep(0.42, 0.75, fbm(vec3(ca.mul(7), sa.mul(7), above.mul(10).sub(t.mul(0.015))).add(seedV.mul(0.3)), 4).mul(0.5).add(0.5))
          .mul(exp(above.div(0.05).negate())).mul(smoothstep(1.0, 1.008, rL));
        const resolved = smoothstep(6, 30, U.limbPx);
        res.addAssign(U.promColor.mul(chromo.mul(0.9).add(prom.mul(U.prom))).mul(U.coronaI).mul(resolved).mul(2.2));
      });
    });
    return res;
  })();

  // point-source glare: core + halo + diffraction spikes (all in pixel units)
  const core = exp(rPx.div(U.coreW).pow(2).negate()).mul(U.coreI);
  const halo = exp(rPx.div(U.halfPx.mul(0.2)).negate()).mul(U.coreI.mul(0.11))
    .add(float(1).div(rPx.div(1.6).pow(2).add(1)).mul(U.coreI.mul(0.08)));
  const px = abs(q.x.mul(U.halfPx)), py = abs(q.y.mul(U.halfPx));
  const L = U.halfPx.mul(0.55);
  const sp = exp(py.div(0.75).negate()).mul(exp(px.div(L).negate()))
    .add(exp(px.div(0.75).negate()).mul(exp(py.div(L).negate())));
  const d1 = abs(q.x.add(q.y)).mul(U.halfPx).mul(0.7071), d2 = abs(q.x.sub(q.y)).mul(U.halfPx).mul(0.7071);
  const sp2 = exp(d1.div(0.6).negate()).mul(exp(d2.div(L.mul(0.5)).negate()))
    .add(exp(d2.div(0.6).negate()).mul(exp(d1.div(L.mul(0.5)).negate())));
  const spikes = sp.add(sp2.mul(0.35)).mul(U.coreI).mul(U.spikes).mul(0.32);

  const edge = smoothstep(1.0, 0.75, rN);
  const white = mix(U.color, vec3(1, 1, 1), 0.45);
  const rgb = U.color.mul(halo).add(white.mul(core.add(spikes))).add(coronaRGB).mul(edge).mul(U.glowGain);
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  m.colorNode = rgb;
  m.opacityNode = float(1);
  m.fog = false;
  return m;
}

function beamMaterial(U) {
  // pulsar beam: open cone, apex at origin pointing -Y (local), fading with distance
  const along = saturate(positionLocal.y.negate());
  const V = normalize(positionWorld);
  const N = normalize(normalWorld);
  const thru = pow(float(1).sub(abs(dot(N, V))), 0.6).oneMinus().add(0.15);
  const rgb = U.color.mul(vec3(0.75, 0.85, 1.25)).mul(exp(along.mul(-4.0))).mul(thru).mul(U.beamI);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  m.colorNode = rgb;
  return m;
}

/**
 * @param {{radiusKm:number, teffK:number, seed?:number, kind?:'star'|'white_dwarf'|'neutron_star'}} o
 */
export function createStar({ radiusKm, teffK, seed = 1, kind = 'star' }) {
  teffK = teffK || T_SUN;
  const color = starColor(Math.min(teffK, 40000));
  const isGiant = radiusKm > 4 * R_SUN_KM;
  const rSun = radiusKm / R_SUN_KM;
  const hot = smooth01((teffK - 6500) / 4000); // 0 cool convective .. 1 hot radiative

  const U = {
    color: uniform(color.clone()),
    bright: uniform(kind === 'star' ? 2.1 - 0.4 * hot : kind === 'white_dwarf' ? 3.2 : 4.5),
    granScale: uniform(kind === 'star' ? clampN(62 / Math.pow(Math.max(rSun, 0.05), 0.42), 5, 95) : 4),
    granFade1: uniform(1), granFade2: uniform(1),
    granContrast: uniform(kind === 'star' ? 0.75 - 0.6 * hot : 0),
    spotThr: uniform(rSun < 0.7 ? 0.55 : isGiant ? 0.6 : 0.68), spotFreq: uniform(rSun < 0.7 ? 3.0 : isGiant ? 2.0 : 6.0),
    spotAnyLat: uniform(rSun < 0.7 || isGiant ? 1 : 0),
    deepPow: uniform(kind === 'star' ? 3.0 - 1.0 * hot : 1.6),
    limbA: uniform(0.74 - 0.4 * hot), limbB: uniform(0.16 - 0.1 * hot),
    limbRedden: uniform(kind === 'star' ? 0.9 - 0.7 * hot : 0.2),
    // corona sprite
    halfPx: uniform(10), limbPx: uniform(1), coreW: uniform(1.2), coreI: uniform(5),
    coronaI: uniform(0.8), prom: uniform(kind === 'star' && teffK < 7500 ? 1 : 0.25),
    promColor: uniform(new THREE.Color(1.0, 0.32, 0.38).lerp(color, 0.25 + 0.5 * hot)),
    spikes: uniform(1), glowGain: uniform(1), beamI: uniform(1.6),
  };

  const object = new THREE.Group();
  object.name = 'star';
  const photoMat = photosphereMaterial(U, { teffK, kind, radiusKm, seed });
  const sphere = new THREE.Mesh(getSphereGeometry(), photoMat);
  sphere.scale.setScalar(radiusKm);
  sphere.renderOrder = 0;
  object.add(sphere);

  const coronaMat = coronaMaterial(U, { seed });
  const sprite = new THREE.Sprite(coronaMat);
  sprite.frustumCulled = false;
  sprite.renderOrder = 4;
  object.add(sprite);

  let beams = null, beamMat = null;
  if (kind === 'neutron_star') {
    beamMat = beamMaterial(U);
    const g = new THREE.ConeGeometry(1, 1, 48, 1, true);
    g.translate(0, -0.5, 0);
    beams = new THREE.Group();
    for (const s of [1, -1]) {
      const b = new THREE.Mesh(g, beamMat);
      b.scale.set(radiusKm * 600, radiusKm * 6000, radiusKm * 600);
      if (s < 0) b.rotation.z = Math.PI;
      b.frustumCulled = false;
      beams.add(b);
    }
    beams.rotation.z = 0.5;
    const spin = new THREE.Group(); spin.add(beams); object.add(spin);
    beams.userData.spin = spin;
    beams.userData.geo = g;
  }

  const baseBright = U.bright.value;
  const lumGain = kind === 'neutron_star' ? 3 : 1;

  function update(ctx, { distKm } = {}) {
    const d = Math.max(distKm ?? object.position.length(), radiusKm * 1.0001);
    const pa = ctx.pixelAngle || 1e-3;
    const sb = ctx.engine?.settings?.get?.('starBrightness') ?? 1;
    const sinA = Math.min(radiusKm / d, 0.9999);
    const limbPlane = radiusKm / Math.sqrt(1 - sinA * sinA); // limb radius projected on the plane through the centre
    const pxPerKm = 1 / (pa * d);
    const limbPx = limbPlane * pxPerKm;
    // apparent brightness drives the minimum glow size and core intensity
    const m = apparentMagKm(radiusKm, teffK, d) - 2.5 * Math.log10(lumGain);
    const x = -(m + 7.6);
    const glowPx = clampN(8 * Math.pow(10, 0.05 * x), 4.5, 170);
    const coreI = clampN(4.2 * Math.pow(10, 0.12 * x), 2.2, 45) * sb;
    const halfPx = Math.max(limbPx * 7, glowPx);
    U.halfPx.value = halfPx;
    U.limbPx.value = limbPx;
    U.coreW.value = Math.max(1.15, limbPx * 0.85);
    U.coreI.value = coreI / (1 + (limbPx / 2.5) ** 2);
    U.spikes.value = 1 / (1 + (limbPx / 40) ** 2);
    const sizeDim = 0.36 + 0.64 / (1 + limbPx / 50); // gentle 'eye adaptation' for huge discs
    U.bright.value = baseBright * sizeDim * sb;
    U.coronaI.value = baseBright * 0.12 * sb;
    const halfWorld = halfPx / pxPerKm;
    sprite.scale.set(halfWorld * 2, halfWorld * 2, 1);
    // photosphere: hide when sub-pixel; fade granulation octaves as they fall below ~2px
    sphere.visible = limbPx > 0.25;
    const g = U.granScale.value;
    U.granFade1.value = smooth01((limbPx / g - 1.2) / 2.5);
    U.granFade2.value = smooth01((limbPx / (g * 3.1) - 1.2) / 2.5);
    if (beams) {
      beams.userData.spin.rotation.y = (performance.now() / 1000) * 2.4;
      U.beamI.value = 1.6 * sb;
    }
  }

  function dispose() {
    photoMat.dispose(); coronaMat.dispose();
    if (beamMat) { beamMat.dispose(); beams.userData.geo.dispose(); }
    object.removeFromParent();
  }

  return { object, update, dispose, uniforms: U };
}

function clampN(v, a, b) { return Math.min(Math.max(v, a), b); }
function smooth01(x) { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); }
