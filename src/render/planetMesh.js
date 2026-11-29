// Close-up planet / moon rendering (bodies agent).
// createPlanet({ radiusKm, render, axialTiltDeg, seed }) -> { object, update(ctx, {...}), dispose() }
//
// Hierarchy (root is positioned by the caller, never rotated/scaled by us):
//   root
//    ├─ tilt (rotation about world X by axialTilt)
//    │   ├─ spin (rotation.y = rotationAngle)
//    │   │   ├─ surface  (unit sphere scaled R, oblate in Y)
//    │   │   └─ clouds   (slightly larger, extra rotation)
//    │   ├─ atmosphere shell (single-scattering, analytic, in "sphere space")
//    │   └─ ring (XZ plane of tilt frame)
//    └─ dot sprite (sub-pixel point representation)
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, float, vec2, vec3, vec4, uv, positionLocal, positionWorld, modelWorldMatrix, time, texture,
  mix, smoothstep, saturate, exp, pow, abs, max, min, length, normalize, dot, sqrt, select, Loop, cos, sin, fract, log,
} from 'three/tsl';
import {
  cellular, fbm, fbm3, noise, ridged, seedOffset, col, hexColor, paletteNode, perturbNormal, hgPhase,
  craterField, rotY, getSphereGeometry, getRingGeometry,
} from './bodyShaders.js';
import { asset } from '../core/asset.js';

const TAU = Math.PI * 2;

/** Analytic world-space normal of the (oblate) unit-sphere mesh: robust under any parent rotation. */
const sphereNormalWorld = (U) => {
  const p = positionLocal;
  return normalize(modelWorldMatrix.mul(vec4(p.x, p.y.mul(U.invFlat2), p.z, 0)).xyz);
};
const _white = new THREE.Color(1, 1, 1);
const _qW = new THREE.Quaternion(), _m4 = new THREE.Matrix4(), _m4b = new THREE.Matrix4();

// ------------------------------------------------------------------ textures

let _manifestP = null;
function normalizeManifest(m) {
  if (!m || typeof m !== 'object') return null;
  const src = m.textures || m.files || m.keys || m;
  const out = {};
  const put = (k, u) => { if (!k) return; out[k] = u ? (/^(https?:|\/)/.test(u) ? u : '/textures/' + u) : null; };
  if (Array.isArray(src)) {
    for (const e of src) {
      if (typeof e === 'string') { const k = e.replace(/\.(jpe?g|png|webp|ktx2)$/i, ''); put(k, e === k ? null : e); }
      else if (e && (e.key || e.name)) put(e.key || e.name, e.url || e.file || e.path || e.src);
    }
  } else {
    for (const [k, v] of Object.entries(src)) {
      if (typeof v === 'string') put(k, v);
      else if (v && typeof v === 'object') put(k, v.url || v.file || v.path || v.src);
      else if (v === true) put(k, null);
    }
  }
  return out;
}
/** Promise<{key: url|null}|null> — fetched once. */
export function loadTextureManifest() {
  if (!_manifestP) {
    _manifestP = fetch(asset('/textures/manifest.json'))
      .then(r => (r.ok ? r.json() : null)).then(normalizeManifest).catch(() => null);
  }
  return _manifestP;
}

const _texCache = new Map();
const _loader = new THREE.TextureLoader();
function loadUrl(url, srgb) {
  url = asset(url);
  const k = url + '|' + srgb;
  if (!_texCache.has(k)) {
    _texCache.set(k, new Promise((res) => {
      _loader.load(url, (t) => {
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = 8;
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.ClampToEdgeWrapping;
        t.needsUpdate = true;
        res(t);
      }, undefined, () => res(null));
    }));
  }
  return _texCache.get(k);
}
async function getTexture(key, srgb = true) {
  if (!key) return null;
  const man = await loadTextureManifest();
  if (!man || !(key in man)) return null;
  const url = man[key];
  if (url) return loadUrl(url, srgb);
  return (await loadUrl(`/textures/${key}.jpg`, srgb)) || loadUrl(`/textures/${key}.png`, srgb);
}
/** Average colour of a texture image (for the far-away dot). */
function averageColor(tex) {
  try {
    const img = tex.image; const c = document.createElement('canvas'); c.width = 16; c.height = 8;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 16, 8);
    const d = g.getImageData(0, 0, 16, 8).data; let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
    return new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
  } catch { return null; }
}

// ------------------------------------------------------------------ defaults

const DEFAULT_COLORS = {
  earthlike: ['#0a2550', '#4a7a35', '#8d7b52', '#cdb07c'],
  ocean: ['#06244e', '#2f6b4a', '#a89a70', '#d8c89a'],
  rocky: ['#8c847a', '#5a534c', '#b0a69a'],
  cratered: ['#8e8a84', '#5e5a55', '#b7b2aa'],
  moon_rocky: ['#9a9893', '#56534f', '#bcb9b2'],
  desert: ['#b8582c', '#6e3420', '#dba06a', '#3d2a22'],
  ice: ['#eef2f5', '#cdbba0', '#8a4528'],
  moon_icy: ['#e8ebec', '#c6b296', '#86472c'],
  lava: ['#1b1512', '#3b2c25', '#ff6a1a'],
  volcanic: ['#e6cf62', '#d9963a', '#f3efd6', '#a1402a', '#2a1d16'],
  gas_giant: ['#e9d6b0', '#c98e5c', '#8a4f33', '#f7f0e3', '#c4532f'],
  hot_jupiter: ['#3e2a26', '#5c3a2d', '#22191a', '#7d4c36'],
  ice_giant: ['#8ccbdc', '#62a9c4', '#c4ecf2'],
};
const TYPE_ALIAS = { terrestrial: 'rocky', barren: 'rocky', mercury: 'cratered', moon: 'moon_rocky', icy: 'ice', gas: 'gas_giant', jovian: 'gas_giant', neptunian: 'ice_giant', super_earth: 'earthlike', water: 'ocean' };

function colorsFor(spec, type) {
  const def = DEFAULT_COLORS[type] || DEFAULT_COLORS.rocky;
  const given = Array.isArray(spec.colors) ? spec.colors.filter(Boolean) : [];
  return def.map((d, i) => given.length ? (given[i] || given[i % given.length] || d) : d);
}

// ------------------------------------------------------------------ surface models (TSL)

/**
 * Builds the TSL surface description for one body.
 * Returns { albedo: vec3, h: float (height, planet radii) | null, ocean: float|null, emissive: vec3|null,
 *           night: vec3|null, law: 'lambert'|'lunar'|'gas' }
 */
function surfaceModel(type, spec, tex, U, seedV, C) {
  const p = normalize(positionLocal);
  const t = time;
  const lod = U.lod; // planet radius in pixels
  const fade = (freq) => smoothstep(1.0, 4.0, lod.div(freq));
  const lat = p.y;
  const alat = abs(lat);

  // ---------- textured
  if (tex.day) {
    const c = texture(tex.day, uv()).rgb;
    const S = { albedo: c, h: null, ocean: null, emissive: null, night: null, law: 'lambert' };
    if (type === 'earthlike' || type === 'ocean') {
      const sum = c.r.add(c.g).add(c.b).add(1e-4);
      S.ocean = smoothstep(0.42, 0.62, c.b.div(sum)).mul(smoothstep(0.35, 0.05, c.b));
      // texture-derived relief only while texels are minified; procedural micro-relief when magnified
      const texBump = smoothstep(650, 260, lod);
      const land = float(1).sub(S.ocean);
      const q = p.add(seedV);
      const det = fbm(q.mul(520).add(fbm3(q.mul(60), 2).mul(0.5)), 5).mul(fade(520 * 0.4));
      S.albedo = c.mul(det.mul(0.18).mul(land).add(1));
      S.h = land.mul(dot(c, vec3(0.3, 0.5, 0.2)).mul(0.004).mul(texBump).add(det.mul(0.0006)));
      if (tex.night) S.night = texture(tex.night, uv()).rgb.mul(vec3(1.0, 0.82, 0.55)).mul(2.6);
    } else if (['rocky', 'cratered', 'moon_rocky', 'desert', 'moon_icy', 'ice'].includes(type)) {
      // luminance-as-height bump + procedural micro detail when close
      const lum = dot(c, vec3(0.3, 0.55, 0.15));
      const det = fbm(p.mul(220).add(seedV), 4).mul(fade(220));
      S.albedo = c.mul(det.mul(0.16).add(1));
      const cr = craterField(p, 120, 0.5, seedV).h.div(120).mul(fade(120));
      S.h = lum.mul(0.006).mul(smoothstep(650, 260, lod)).add(det.mul(0.0004)).add(cr.mul(0.5));
      S.law = 'lunar';
    } else if (type === 'gas_giant' || type === 'ice_giant' || type === 'hot_jupiter') {
      S.law = 'gas';
    }
    if (spec.emissive) S.emissive = col(spec.emissive).mul(0.0);
    return S;
  }

  const P = (i) => col(C[i]);

  // ---------- earthlike / ocean
  if (type === 'earthlike' || type === 'ocean') {
    const q = p.add(seedV);
    const warp = fbm3(q.mul(1.4), 3).mul(0.4);
    const hRaw = fbm(q.add(warp).mul(2.1), 8, 2.03, 0.52).add(fbm(q.mul(0.7), 2).mul(0.35));
    const sea = float(type === 'ocean' ? 0.32 : 0.02);
    const land = smoothstep(sea, sea.add(0.012), hRaw);
    const elev = saturate(hRaw.sub(sea).div(0.55));
    const humid = fbm(q.mul(3.2).add(7.1), 4).mul(0.5).add(0.5).sub(abs(abs(lat).sub(0.3)).mul(0.6)).add(0.25);
    const temp = float(1).sub(alat.mul(1.15)).sub(elev.mul(0.9)).add(noise(q.mul(6)).mul(0.08));
    const lowland = mix(P(3), P(1), smoothstep(0.25, 0.6, humid)); // dry -> green
    const forest = P(1).mul(0.62);
    let landC = mix(lowland, forest, smoothstep(0.55, 0.85, humid).mul(smoothstep(0.1, 0.4, temp)));
    landC = mix(landC, P(2), smoothstep(0.35, 0.75, elev));
    landC = mix(landC, vec3(0.92, 0.94, 0.97), smoothstep(0.16, 0.05, temp)); // snow / tundra
    const shallow = P(0).mul(vec3(1.6, 2.4, 1.6)).add(vec3(0.0, 0.05, 0.06));
    const oceanC = mix(P(0).mul(0.75), shallow, smoothstep(sea.sub(0.12), sea, hRaw));
    const ice = smoothstep(0.80, 0.86, alat.add(noise(q.mul(5)).mul(0.06)).add(fbm(q.mul(14), 2).mul(0.02)));
    const albedo = mix(mix(oceanC, landC, land), vec3(0.9, 0.93, 0.97), ice);
    const detail = fbm(q.mul(90), 3).mul(fade(90)).mul(land);
    return {
      albedo: albedo.mul(detail.mul(0.12).add(1)),
      h: land.mul(elev.add(detail.mul(0.05))).mul(0.01),
      ocean: float(1).sub(land).mul(float(1).sub(ice)),
      emissive: null, night: null, law: 'lambert',
    };
  }

  // ---------- rocky / cratered / moon_rocky
  if (type === 'rocky' || type === 'cratered' || type === 'moon_rocky') {
    const q = p.add(seedV);
    const baseN = fbm(q.mul(2.5), 5).mul(0.5).add(0.5);
    const maria = type === 'cratered' ? float(0) : smoothstep(0.12, 0.32, fbm(q.mul(1.1).add(3.3), 4));
    let albedo = mix(P(0), P(2), smoothstep(0.35, 0.75, baseN));
    albedo = mix(albedo, P(1), maria.mul(0.85));
    let h = fbm(q.mul(6), 5).mul(0.004).mul(float(1).sub(maria.mul(0.7)));
    let fresh = float(0);
    const scales = [3, 7, 16, 36, 80, 180];
    const dens = type === 'rocky' ? 0.42 : 0.62;
    for (let i = 0; i < scales.length; i++) {
      const s = scales[i];
      const cf = craterField(p, s, dens, seedV.add(i * 17.3));
      const f = fade(s * 1.5);
      const mariaDamp = i < 3 ? float(1).sub(maria.mul(0.6)) : float(1);
      h = h.add(cf.h.div(s).mul(0.55).mul(f).mul(mariaDamp));
      fresh = max(fresh, cf.fresh.mul(f).mul(i < 2 ? 0.6 : 1));
    }
    // bright ray systems of fresh craters
    albedo = mix(albedo, P(2).mul(1.35), saturate(fresh).mul(0.55));
    albedo = albedo.mul(fbm(q.mul(40), 3).mul(fade(40)).mul(0.1).add(1));
    return { albedo, h, ocean: null, emissive: null, night: null, law: 'lunar' };
  }

  // ---------- desert (Mars-like)
  if (type === 'desert') {
    const q = p.add(seedV);
    const warp = fbm3(q.mul(1.6), 3).mul(0.35);
    const n1 = fbm(q.add(warp).mul(2.4), 6).mul(0.5).add(0.5);
    let albedo = mix(P(1), P(0), smoothstep(0.3, 0.55, n1));
    albedo = mix(albedo, P(2), smoothstep(0.62, 0.8, n1));
    albedo = mix(albedo, P(3), smoothstep(0.25, 0.1, n1).mul(0.7)); // dark basaltic plains
    // canyons (ridged lines) carved deep
    const can = pow(ridged(q.add(warp.mul(0.5)).mul(2.2)), 18).mul(smoothstep(0.5, 0.2, alat));
    const can2 = pow(ridged(q.mul(5.5).add(9.1)), 26).mul(0.6);
    // dunes: wind-aligned ripples in dark lowlands
    const dir = normalize(vec3(1, 0.25, 0.6));
    const dunesArg = dot(q.add(fbm3(q.mul(8), 2).mul(0.15)), dir).mul(240);
    const dunes = abs(sin(dunesArg)).mul(fade(240)).mul(smoothstep(0.45, 0.25, n1));
    let h = n1.mul(0.006).sub(can.mul(0.006)).sub(can2.mul(0.002)).add(dunes.mul(0.00015));
    for (const [s, i] of [[6, 0], [15, 1], [40, 2], [100, 3]]) {
      const cf = craterField(p, s, 0.35, seedV.add(i * 5.1));
      h = h.add(cf.h.div(s).mul(0.45).mul(fade(s * 1.5)));
    }
    albedo = mix(albedo, albedo.mul(0.55), saturate(can.add(can2)));
    const cap = smoothstep(0.86, 0.9, alat.add(fbm(q.mul(7), 3).mul(0.05)));
    albedo = mix(albedo, vec3(0.93, 0.9, 0.86), cap);
    albedo = albedo.mul(fbm(q.mul(60), 3).mul(fade(60)).mul(0.14).add(1));
    return { albedo, h, ocean: null, emissive: null, night: null, law: 'lunar' };
  }

  // ---------- ice / moon_icy (Europa-like lineae)
  if (type === 'ice' || type === 'moon_icy') {
    const q = p.add(seedV);
    const mott = fbm(q.mul(3), 5).mul(0.5).add(0.5);
    let albedo = mix(P(0), P(1), smoothstep(0.4, 0.75, mott).mul(0.8));
    const l1 = pow(ridged(q.mul(2.2).add(fbm3(q.mul(1.5), 2).mul(0.3))), 14);
    const l2 = pow(ridged(q.mul(4.7).add(4.4)), 28).mul(0.85);
    const l3 = pow(ridged(q.mul(11).add(2.2)), 80).mul(0.6).mul(fade(11 * 6));
    const l4 = pow(ridged(q.mul(27).add(8.2)), 90).mul(0.5).mul(fade(27 * 6));
    const lines = saturate(l1.add(l2).add(l3).add(l4));
    albedo = mix(albedo, P(2), lines.mul(0.85));
    const chaos = smoothstep(0.25, 0.4, fbm(q.mul(5).add(1.7), 4)).mul(0.6);
    albedo = mix(albedo, P(1).mul(0.8), chaos);
    let h = lines.mul(0.0012).add(mott.mul(0.0015));
    if (type === 'moon_icy') {
      for (const [s, i] of [[8, 0], [22, 1], [60, 2]]) {
        const cf = craterField(p, s, 0.3, seedV.add(i * 3.7));
        h = h.add(cf.h.div(s).mul(0.35).mul(fade(s * 1.5)));
        albedo = mix(albedo, vec3(0.97, 0.98, 1.0), cf.fresh.mul(fade(s * 1.5)).mul(0.5));
      }
    }
    return { albedo, h, ocean: null, emissive: null, night: null, law: 'lunar' };
  }

  // ---------- lava world
  if (type === 'lava') {
    const q = p.add(seedV);
    const flow = vec3(t.mul(0.004), t.mul(-0.003), t.mul(0.002));
    const crust = fbm(q.mul(4), 5).mul(0.5).add(0.5);
    const c1 = cellular(q.mul(6).add(fbm3(q.mul(1.7), 3).mul(1.4)).add(flow), float(1));
    const c2 = cellular(q.mul(23).add(flow.mul(2)), float(1));
    const crack = float(1).sub(smoothstep(0.0, 0.035, c1.y.sub(c1.x))).add(float(1).sub(smoothstep(0.0, 0.025, c2.y.sub(c2.x))).mul(0.55).mul(fade(23 * 3)));
    const lakes = smoothstep(0.3, 0.5, fbm(q.mul(1.6).add(5.5), 4)).mul(smoothstep(0.35, -0.1, fbm(q.mul(14).add(2.0), 3))).mul(0.75);
    const pulse = sin(t.mul(0.6).add(crust.mul(12))).mul(0.15).add(0.85);
    const heat = saturate(crack.mul(smoothstep(0.15, 0.65, crust).mul(0.7).add(0.3)).add(lakes.mul(0.85))).mul(pulse);
    const hot = spec.emissive ? col(spec.emissive) : P(2);
    // incandescence: dull red -> orange -> yellow with temperature
    const glowCol = mix(mix(vec3(0.6, 0.04, 0.01), hot, smoothstep(0.2, 0.6, heat)), vec3(1.0, 0.75, 0.3), smoothstep(0.75, 1.0, heat));
    const albedo = mix(P(0), P(1), crust).mul(float(1).sub(heat.mul(0.8)));
    const crustGlow = smoothstep(0.55, 0.0, c1.y.sub(c1.x)).mul(0.06); // faint warm glow through thin crust near cracks
    return {
      albedo, h: crust.mul(0.004).sub(heat.mul(0.002)), ocean: null,
      emissive: glowCol.mul(pow(heat, 2.0).mul(1.5).add(crustGlow)), night: null, law: 'lunar',
    };
  }

  // ---------- volcanic (Io-like)
  if (type === 'volcanic') {
    const q = p.add(seedV);
    const n1 = fbm(q.mul(2.8), 5).mul(0.5).add(0.5);
    const n2 = fbm(q.mul(6).add(2.2), 4).mul(0.5).add(0.5);
    let albedo = mix(P(1), P(0), smoothstep(0.35, 0.6, n1));
    albedo = mix(albedo, P(2), smoothstep(0.6, 0.78, n2).mul(0.8)); // SO2 frost
    albedo = mix(albedo, P(1).mul(vec3(1.0, 0.7, 0.5)), smoothstep(0.8, 0.95, alat)); // reddish poles
    const vc = cellular(q.mul(5), float(0.8));
    const pr = vc.z; // per-volcano random
    const active = smoothstep(0.45, 0.55, pr);
    const r = vc.x.div(pr.mul(0.12).add(0.1));
    const patera = smoothstep(1.0, 0.8, r);
    const halo = exp(r.sub(2.0).mul(r.sub(2.0)).mul(-1.2)).mul(active);
    albedo = mix(albedo, P(3), halo.mul(0.65));
    albedo = mix(albedo, P(4), patera);
    const heat = smoothstep(0.55, 0.0, r).mul(active).mul(sin(t.mul(1.3).add(pr.mul(40))).mul(0.25).add(0.75));
    return {
      albedo, h: n1.mul(0.003).sub(patera.mul(0.002)), ocean: null,
      emissive: vec3(1.0, 0.38, 0.08).mul(heat).mul(4.0), night: null, law: 'lunar',
    };
  }

  // ---------- gas giants / hot jupiters / ice giants
  if (type === 'gas_giant' || type === 'hot_jupiter' || type === 'ice_giant') {
    const ice = type === 'ice_giant';
    const sv = seedV.mul(0.05);
    // differential rotation: longitude shift depends on latitude (jets)
    const jet = sin(lat.mul(ice ? 9 : 21).add(sv.x)).mul(t.mul(0.0025));
    const pr = rotY(p, jet);
    // turbulence stretched along longitude
    const turbP = vec3(pr.x.mul(3), pr.y.mul(ice ? 8 : 14), pr.z.mul(3)).add(seedV);
    const turb = fbm3(turbP.add(vec3(t.mul(0.002), 0, 0)), 4);
    const eddy = fbm(vec3(pr.x.mul(9), pr.y.mul(30), pr.z.mul(9)).add(turb.mul(0.8)).add(seedV), 4).mul(fade(30));
    const wl = lat.add(turb.x.mul(ice ? 0.015 : 0.04)).add(eddy.mul(0.012));
    const bandsA = noise(vec3(wl.mul(ice ? 5 : 11), sv.y, sv.z)).mul(0.5).add(0.5);
    const bandsB = noise(vec3(wl.mul(ice ? 13 : 31), sv.z, sv.x)).mul(0.5).add(0.5);
    const zones = sin(wl.mul(ice ? 9.0 : 23.0).add(sv.x.mul(3))).mul(0.5).add(0.5);
    const b = saturate(bandsA.mul(0.45).add(bandsB.mul(0.2)).add(zones.mul(ice ? 0.2 : 0.35)).add(eddy.mul(0.18)));
    let albedo = ice
      ? mix(mix(P(1), P(0), b), P(2), smoothstep(0.75, 0.95, b).mul(0.5))
      : paletteNode([P(2), P(1), P(0), P(3)], smoothstep(0.2, 0.8, b));
    // polar darkening / haze
    albedo = mix(albedo, albedo.mul(ice ? 0.85 : 0.7).mul(vec3(0.85, 0.9, 1.0)), smoothstep(0.65, 0.95, alat));
    // storms: a big oval + small white ovals
    const sLat = ice ? -0.38 : -0.36;
    const sLon = sv.y.mul(20);
    const cdir = normalize(vec3(cos(sLon).mul(Math.sqrt(1 - sLat * sLat)), float(sLat), sin(sLon).mul(Math.sqrt(1 - sLat * sLat))));
    const dv = pr.sub(cdir);
    const east = normalize(vec3(sin(sLon).negate(), 0, cos(sLon)));
    const ex = dot(dv, east), ey = dv.y;
    const er = sqrt(ex.mul(ex).div(ice ? 0.012 : 0.010).add(ey.mul(ey).div(ice ? 0.003 : 0.0028)));
    const swirl = sin(er.mul(14).sub(turb.y.mul(4))).mul(0.5).add(0.5);
    const spot = smoothstep(1.0, 0.75, er);
    const spotCol = ice ? P(1).mul(0.35) : P(4);
    albedo = mix(albedo, mix(spotCol, spotCol.mul(1.25), swirl), spot.mul(ice ? 0.8 : 0.9));
    if (!ice) {
      // string of white ovals
      const ovLat = 0.55;
      const oc = cellular(vec3(pr.x.mul(10), pr.y.mul(10).sub(ovLat * 10), pr.z.mul(10)).add(seedV), float(0.6));
      const ov = smoothstep(0.32, 0.18, oc.x).mul(smoothstep(0.06, 0.0, abs(lat.sub(-ovLat * 0.8)))).mul(smoothstep(0.6, 0.8, oc.z));
      albedo = mix(albedo, P(3).mul(1.08), ov);
    } else {
      // bright methane cirrus streaks
      const streak = pow(saturate(noise(vec3(pr.x.mul(4), pr.y.mul(60), pr.z.mul(4)).add(seedV))), 3).mul(smoothstep(0.15, 0.45, alat)).mul(smoothstep(0.7, 0.5, alat));
      albedo = mix(albedo, vec3(0.95, 0.98, 1.0), streak.mul(0.7));
    }
    const S = { albedo, h: null, ocean: null, emissive: null, night: null, law: 'gas' };
    if (type === 'hot_jupiter') {
      const glow = spec.emissive ? col(spec.emissive) : vec3(1.0, 0.32, 0.08);
      S.emissiveBase = glow.mul(b.mul(0.7).add(0.3)).mul(eddy.mul(0.3).add(1));
    }
    return S;
  }

  return surfaceModel('rocky', spec, tex, U, seedV, colorsFor(spec, 'rocky'));
}

// ring density/colour -> vec4(rgb, alpha) for radial coordinate u in 0..1
function ringSampler(ringSpec, tex, seed) {
  const rc = col(ringSpec.color || '#d8c8a8');
  const opacity = ringSpec.opacity ?? 0.8;
  const so = seedOffset(seed + 31);
  if (tex.ring) {
    return (u) => {
      const s = texture(tex.ring, vec2(saturate(u), 0.5));
      const inside = smoothstep(0.0, 0.004, u).mul(smoothstep(1.0, 0.996, u));
      return vec4(s.rgb, s.a.mul(inside).mul(Math.min(1, opacity / 0.8)));
    };
  }
  if (opacity <= 0.35) {
    // narrow ringlets (Uranus / Neptune)
    const pos = []; let x = 0.15 + (so[0] + 48) / 97 * 0.1;
    for (let i = 0; i < 6; i++) { pos.push(Math.min(0.98, x)); x += 0.1 + ((so[(i + 1) % 3] + 48) / 97) * 0.12; }
    return (u) => {
      let d = float(0);
      pos.forEach((c, i) => {
        const w = i === pos.length - 1 ? 0.012 : 0.004 + 0.002 * (i % 3);
        const e = u.sub(c).div(w);
        d = d.add(exp(e.mul(e).negate()).mul(i === pos.length - 1 ? 1.0 : 0.7));
      });
      const dust = smoothstep(0.0, 0.2, u).mul(smoothstep(1.0, 0.7, u)).mul(0.06);
      const inside = smoothstep(0.0, 0.01, u).mul(smoothstep(1.0, 0.99, u));
      return vec4(rc, saturate(d.add(dust)).mul(inside).mul(Math.max(opacity, 0.02) * 1.6));
    };
  }
  const gap = 0.56 + ((so[1] + 48) / 97) * 0.08;
  const sv = vec3(so[0], so[1], so[2]);
  return (u) => {
    const f1 = noise(vec3(u.mul(170), sv.y, 0)).mul(0.5).add(0.5);
    const f2 = noise(vec3(u.mul(640), sv.z, 1)).mul(0.5).add(0.5);
    const cRing = smoothstep(0.0, 0.05, u).mul(0.22);
    const bRing = smoothstep(0.24, 0.3, u).mul(smoothstep(gap, gap - 0.02, u)).mul(0.75);
    const aRing = smoothstep(gap + 0.04, gap + 0.06, u).mul(smoothstep(0.985, 0.95, u)).mul(0.55);
    const ge = u.sub(0.9).div(0.006);
    const encke = float(1).sub(exp(ge.mul(ge).negate()).mul(0.9));
    const dens = cRing.add(bRing).add(aRing).mul(encke).mul(f1.mul(0.45).add(0.55)).mul(f2.mul(0.3).add(0.7));
    const colr = mix(rc.mul(0.75), rc.mul(1.1), f1).mul(mix(vec3(0.85, 0.82, 0.8), vec3(1, 1, 1), smoothstep(0.2, 0.5, u)));
    const inside = smoothstep(0.0, 0.004, u).mul(smoothstep(1.0, 0.996, u));
    return vec4(colr, saturate(dens.mul(opacity * 1.25)).mul(inside));
  };
}

// ------------------------------------------------------------------ materials

function surfaceMaterial(type, spec, tex, U, opts) {
  const { seedV, C, ring, ringSample, hasAtmo, atmoColor, cloudFn } = opts;
  const S = surfaceModel(type, spec, tex, U, seedV, C);
  const N0 = sphereNormalWorld(U);
  const Vd = normalize(positionWorld);
  const Vo = Vd.negate();
  const L = U.sunDir;
  const N = S.h ? perturbNormal(positionWorld, N0, S.h.mul(U.radius).mul(U.relief)) : N0;
  const mu0g = dot(N0, L);
  const mu0 = saturate(dot(N, L));
  const mu = saturate(dot(N, Vo));
  const term = smoothstep(-0.03, 0.07, mu0g); // soft terminator (finite stellar disc + refraction)
  let diffuse;
  if (S.law === 'lunar') {
    const ls = mu0.mul(2).div(mu0.add(mu).add(0.05)); // Lommel-Seeliger (normalised)
    diffuse = mix(mu0, ls, 0.45);
  } else if (S.law === 'gas') {
    diffuse = mu0.mul(mix(float(1), pow(mu.max(0.001), 0.22), 0.65));
  } else {
    diffuse = mu0;
  }
  diffuse = diffuse.mul(term);

  // ring shadow on the planet
  let shadow = float(1);
  if (ring) {
    const ps = U.w2t.mul(N0);
    const s = U.sunTilt;
    const tt = ps.y.negate().div(s.y.add(select(s.y.greaterThanEqual(0), 1e-5, -1e-5)));
    const q = ps.add(s.mul(tt));
    const r = length(vec2(q.x, q.z));
    const u = r.sub(U.ringIn).div(U.ringOut.sub(U.ringIn));
    const a = ringSample(u).a;
    shadow = float(1).sub(a.mul(0.9).mul(select(tt.greaterThan(0), 1, 0)));
  }
  // cloud shadow
  let cover = float(0);
  if (cloudFn) {
    cover = cloudFn(true);
    shadow = shadow.mul(float(1).sub(cover.mul(0.55)));
  }

  const light = U.sunColor.mul(diffuse).mul(shadow).mul(U.exposure);
  let rgb = S.albedo.mul(light);

  // warm sub-surface-ish terminator glow for atmospheric bodies
  if (hasAtmo) {
    const tg = mu0g.div(0.09);
    rgb = rgb.add(S.albedo.mul(U.sunColor).mul(atmoColor.mul(0.25).add(vec3(0.9, 0.45, 0.2))).mul(exp(tg.mul(tg).negate())).mul(0.07).mul(U.atmoStrength.min(1.5)));
  }
  // ocean specular glint (sun glitter), with wave-perturbed normal
  if (S.ocean) {
    const wave = fbm3(normalize(positionLocal).mul(400), 2).mul(0.018).mul(smoothstep(1, 4, U.lod.div(400)));
    const Nw = normalize(N0.add(wave));
    const H = normalize(L.add(Vo));
    const nh = saturate(dot(Nw, H));
    const fres = pow(float(1).sub(saturate(dot(H, Vo))), 5).mul(0.95).add(0.05);
    const glint = pow(nh, 220).mul(14).add(pow(nh, 28).mul(0.35));
    rgb = rgb.add(U.sunColor.mul(glint).mul(fres).mul(S.ocean).mul(term).mul(shadow).mul(vec3(1.0, 0.95, 0.85)));
  }
  // city lights on the night side
  if (S.night) {
    const dark = smoothstep(0.06, -0.18, mu0g);
    rgb = rgb.add(S.night.mul(dark).mul(float(1).sub(cover.mul(0.75))));
  }
  if (S.emissive) rgb = rgb.add(S.emissive);
  if (S.emissiveBase) {
    // hot jupiter: thermal glow, strongest on the night side and at the (east-shifted) hot spot
    const night = smoothstep(0.25, -0.35, mu0g);
    rgb = rgb.add(S.emissiveBase.mul(night.mul(0.42).add(0.03)));
  }

  const m = new THREE.MeshBasicNodeMaterial();
  m.colorNode = rgb;
  m.fog = false;
  return m;
}

function cloudMaterial(tex, U, opts) {
  const { cloudFn, atmoColor } = opts;
  const alpha = cloudFn(false);
  const N0 = sphereNormalWorld(U);
  const Vo = normalize(positionWorld).negate();
  const mu0g = dot(N0, U.sunDir);
  const lit = smoothstep(-0.12, 0.25, mu0g).mul(saturate(mu0g.add(0.15).div(1.15)));
  const tg = mu0g.sub(0.02).div(0.12);
  const sunset = mix(vec3(1, 1, 1), vec3(1.0, 0.55, 0.3).mul(atmoColor.mul(0.2).add(0.8)), exp(tg.mul(tg).negate()));
  const rim = pow(float(1).sub(saturate(dot(N0, Vo))), 3).mul(0.15);
  const rgb = vec3(1, 1, 1).mul(U.sunColor).mul(sunset).mul(lit.add(rim.mul(lit))).mul(0.85).mul(U.exposure.add(0.1));
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  m.colorNode = rgb;
  m.opacityNode = alpha;
  m.fog = false;
  return m;
}

function atmosphereMaterial(U, atm) {
  const strength = atm.strength;
  const H = atm.H, top = atm.top;
  const c = hexColor(atm.color || '#6fa8ff');
  const mx = Math.max(c.r, c.g, c.b, 1e-4);
  const tauV = 0.26 * Math.pow(strength, strength > 1 ? 4.8 : 3); // thick atmospheres become opaque cloud decks
  const betaR = vec3(c.r / mx, c.g / mx, c.b / mx).mul(tauV / H);
  const betaM = float((0.03 * Math.pow(strength, 4) + 0.01) / H);
  const mieCol = vec3(c.r / mx, c.g / mx, c.b / mx).mul(0.35).add(0.65);
  const STEPS = 12, LSTEPS = 4;

  const shade = Fn(() => {
    const P = positionLocal.mul(top);
    const D = U.atmoW2L.mul(positionWorld);
    const tc = length(D);
    const v = D.div(tc);
    const s = U.atmoSun;
    const outside = U.atmoOutside.greaterThan(0.5);
    const O = select(outside, P, P.sub(v.mul(tc))).toVar();
    const tTop = select(outside, dot(P, v).mul(-2), tc);
    const b = dot(O, v), cc = dot(O, O).sub(1);
    const disc = b.mul(b).sub(cc);
    const tH = b.negate().sub(sqrt(max(disc, 0)));
    const tHit = select(disc.greaterThan(0).and(tH.greaterThan(0)), tH, 1e9);
    const tEnd = max(min(tTop, tHit), 0);
    const ds = tEnd.div(STEPS);
    const odV = vec3(0).toVar();
    const insc = vec3(0).toVar();
    const betaE = betaR.add(betaM);
    Loop(STEPS, ({ i }) => {
      const x = O.add(v.mul(ds.mul(float(i).add(0.5))));
      const r = length(x);
      const rho = exp(max(r.sub(1), 0).div(-H));
      odV.addAssign(rho.mul(ds).mul(0.5));
      // optical depth toward the sun
      const bs = dot(x, s);
      const cs = dot(x, x).sub(top * top);
      const tS = bs.negate().add(sqrt(max(bs.mul(bs).sub(cs), 0)));
      const dl = tS.div(LSTEPS);
      const odS = float(0).toVar();
      Loop({ start: 0, end: LSTEPS, name: 'j' }, ({ j }) => {
        const y = x.add(s.mul(dl.mul(float(j).add(0.5))));
        odS.addAssign(exp(max(length(y).sub(1), 0).div(-H)).mul(dl));
      });
      // planet shadow (soft)
      const dmin = sqrt(max(dot(x, x).sub(bs.mul(bs)), 0));
      const lit = select(bs.lessThan(0), smoothstep(0.995, 1.004, dmin), float(1));
      const T = exp(betaE.mul(odV.add(odS)).negate());
      insc.addAssign(T.mul(rho).mul(ds).mul(lit));
      odV.addAssign(rho.mul(ds).mul(0.5));
    });
    const cosT = dot(v, s);
    const phR = cosT.mul(cosT).add(1).mul(0.75);
    const phM = hgPhase(cosT, 0.72);
    const L = betaR.mul(phR).add(mieCol.mul(betaM).mul(phM)).mul(insc).mul(U.sunColor).mul(U.atmoGain);
    const Tv = exp(betaE.mul(odV).negate());
    const a = float(1).sub(dot(Tv, vec3(1 / 3)));
    return vec4(L, saturate(a));
  });
  const out = shade();
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  m.colorNode = out.rgb;
  m.opacityNode = out.a;
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
  m.blendEquation = THREE.AddEquation;
  m.premultipliedAlpha = false;
  m.fog = false;
  return m;
}

function ringMaterial(U, ringSample, oblate) {
  const Q = positionLocal; // tilt-local, planet radii (ring lies in XZ plane)
  const r = length(vec2(Q.x, Q.z));
  const u = r.sub(U.ringIn).div(U.ringOut.sub(U.ringIn));
  const smp = ringSample(u);
  const alpha0 = min(smp.a, 0.995);
  const tau = log(float(1).sub(alpha0)).negate().max(1e-4);
  const s = U.sunTilt;
  const v = normalize(U.w2t.mul(positionWorld)); // view dir in tilt frame
  const mu0 = abs(s.y).max(0.03);
  const mu = abs(v.y).max(0.06);
  const litSide = s.y.mul(v.y).lessThan(0); // camera on the sunlit face
  const refl = mu0.div(mu0.add(mu)).mul(float(1).sub(exp(tau.mul(float(1).div(mu0).add(float(1).div(mu))).negate())));
  const dmu = mu0.sub(mu);
  const tr = select(abs(dmu).greaterThan(1e-3),
    mu0.div(dmu).mul(exp(tau.div(mu0).negate()).sub(exp(tau.div(mu).negate()))),
    tau.div(mu0).mul(exp(tau.div(mu0).negate())));
  const cosT = dot(v, s);
  const dusty = float(1).sub(saturate(tau.div(1.2)));
  const phase = float(1).sub(cosT.mul(0.55)).mul(0.9).add(hgPhase(cosT, 0.65).mul(dusty.mul(0.6).add(0.08)));
  const I = select(litSide, refl, tr).mul(phase);
  // planet shadow on the ring (oblate spheroid approximated in squashed space)
  const ss = normalize(vec3(s.x, s.y.div(1 - oblate), s.z));
  const bq = dot(Q, ss);
  const dmin = sqrt(max(dot(Q, Q).sub(bq.mul(bq)), 0));
  const shadow = select(bq.lessThan(0), smoothstep(0.985, 1.015, dmin), float(1));
  const cover = float(1).sub(exp(tau.div(mu).negate()));
  const rgb = smp.rgb.mul(I).mul(U.sunColor).mul(shadow).mul(U.ringGain);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.colorNode = rgb;
  m.opacityNode = saturate(cover);
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
  m.blendEquation = THREE.AddEquation;
  m.fog = false;
  return m;
}

function dotMaterial(U) {
  const q = uv().sub(0.5).mul(2);
  const r2 = dot(q, q);
  const prof = exp(r2.mul(-7.0)).add(exp(r2.mul(-2.2)).mul(0.12));
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  m.colorNode = U.dotColor.mul(prof).mul(U.dotI);
  m.opacityNode = float(1);
  m.fog = false;
  return m;
}

// ------------------------------------------------------------------ factory

/**
 * @param {{radiusKm:number, render?:object, axialTiltDeg?:number, seed?:number}} o
 */
export function createPlanet({ radiusKm, render = {}, axialTiltDeg = 0, seed }) {
  const spec = render || {};
  let type = TYPE_ALIAS[spec.type] || spec.type || 'rocky';
  if (!DEFAULT_COLORS[type]) type = 'rocky';
  seed = (seed ?? spec.seed ?? 1) >>> 0;
  const R = radiusKm;
  const oblate = Math.min(Math.max(spec.oblateness || 0, 0), 0.3);
  const C = colorsFor(spec, type);
  const so = seedOffset(seed);
  const seedV = vec3(so[0], so[1], so[2]);

  const hasAtmo = !!(spec.atmosphere && (spec.atmosphere.strength ?? 1) > 0);
  const atmStrength = hasAtmo ? Math.min(Math.max(spec.atmosphere.strength ?? 1, 0.05), 2.5) : 0;
  const atmH = 0.0042 + 0.011 * Math.pow(atmStrength, 1.6);
  const atm = hasAtmo ? { color: spec.atmosphere.color, strength: atmStrength, H: atmH, top: 1 + atmH * 7 } : null;
  const atmoColorC = hexColor(spec.atmosphere?.color || '#6fa8ff');
  const atmoColor = vec3(atmoColorC.r, atmoColorC.g, atmoColorC.b);

  const ringSpec = spec.ring && spec.ring.outerKm > spec.ring.innerKm ? spec.ring : null;
  const wantsClouds = spec.clouds === true || !!spec.cloudTexture || (spec.clouds !== false && (type === 'earthlike' || type === 'ocean'));

  const U = {
    sunDir: uniform(new THREE.Vector3(1, 0, 0)),
    sunColor: uniform(new THREE.Color(1, 1, 1)),
    sunTilt: uniform(new THREE.Vector3(1, 0, 0)),
    atmoSun: uniform(new THREE.Vector3(1, 0, 0)),
    w2t: uniform(new THREE.Matrix3()),
    atmoW2L: uniform(new THREE.Matrix3()),
    atmoOutside: uniform(1),
    atmoGain: uniform(0.45),
    exposure: uniform(0.85),
    invFlat2: uniform(1 / ((1 - oblate) * (1 - oblate))),
    atmoStrength: uniform(atmStrength),
    cloudOffset: uniform(0),
    radius: uniform(R),
    relief: uniform(1.0),
    lod: uniform(100),
    ringIn: uniform(ringSpec ? ringSpec.innerKm / R : 1.2),
    ringOut: uniform(ringSpec ? ringSpec.outerKm / R : 2.2),
    ringGain: uniform(ringSpec && (ringSpec.opacity ?? 0.8) <= 0.35 && !ringSpec.texture ? 0.9 : 3.2),
    dotColor: uniform(new THREE.Color()),
    dotI: uniform(0),
  };

  // hierarchy
  const root = new THREE.Group(); root.name = 'planet';
  const tilt = new THREE.Group(); tilt.rotation.x = axialTiltDeg * Math.PI / 180; root.add(tilt);
  const spin = new THREE.Group(); tilt.add(spin);
  const surface = new THREE.Mesh(getSphereGeometry(), new THREE.MeshBasicNodeMaterial());
  surface.scale.set(R, R * (1 - oblate), R);
  spin.add(surface);

  // constant frame matrices
  tilt.updateMatrix();
  const qT = tilt.quaternion.clone();
  const m4 = new THREE.Matrix4().makeRotationFromQuaternion(qT.clone().invert());
  U.w2t.value.setFromMatrix4(m4);
  if (atm) {
    const sInv = new THREE.Matrix4().makeScale(1 / R, 1 / (R * (1 - oblate)), 1 / R);
    U.atmoW2L.value.setFromMatrix4(sInv.multiply(m4));
  }

  let clouds = null, atmosphere = null, ring = null;
  const cloudR = 1 + (atm ? Math.min(atm.H * 1.6, 0.012) : 0.006);
  if (wantsClouds) {
    clouds = new THREE.Mesh(getSphereGeometry(), new THREE.MeshBasicNodeMaterial());
    clouds.scale.set(R * cloudR, R * cloudR * (1 - oblate), R * cloudR);
    clouds.renderOrder = 1;
    spin.add(clouds);
  }
  if (atm) {
    atmosphere = new THREE.Mesh(getSphereGeometry(), atmosphereMaterial(U, atm));
    atmosphere.scale.set(R * atm.top, R * atm.top * (1 - oblate), R * atm.top);
    atmosphere.renderOrder = 2;
    tilt.add(atmosphere);
  }
  if (ringSpec) {
    ring = new THREE.Mesh(getRingGeometry(ringSpec.innerKm / R, ringSpec.outerKm / R), new THREE.MeshBasicNodeMaterial());
    ring.scale.setScalar(R);
    ring.renderOrder = 3;
    tilt.add(ring);
  }
  const dotMat = dotMaterial(U);
  const dot_ = new THREE.Sprite(dotMat);
  dot_.frustumCulled = false; dot_.renderOrder = 5;
  root.add(dot_);

  // dot colour
  const avg = new THREE.Color(C[0]);
  if (type === 'earthlike' || type === 'ocean') avg.set('#7d9ccc');
  else if (type === 'gas_giant' || type === 'hot_jupiter') avg.set(C[0]).lerp(new THREE.Color(C[1]), 0.4);
  if (hasAtmo) avg.lerp(atmoColorC, 0.15 * Math.min(atmStrength, 1));
  U.dotColor.value.copy(avg);
  let albedoScale = ({ earthlike: 0.45, ocean: 0.4, gas_giant: 0.55, ice_giant: 0.5, hot_jupiter: 0.25, lava: 0.25, volcanic: 0.6, ice: 0.8, moon_icy: 0.7, desert: 0.3, rocky: 0.18, cratered: 0.14, moon_rocky: 0.14 })[type] || 0.3;
  if (hasAtmo && atmStrength > 1.2) albedoScale = Math.max(albedoScale, 0.7);
  const emissiveDot = (type === 'lava' || type === 'hot_jupiter') ? 0.12 : 0;

  let disposed = false;
  const mats = { surface: null, clouds: null, ring: null };

  function build(tex) {
    const ringSample = ringSpec ? ringSampler(ringSpec, tex, seed) : null;
    let cloudFn = null;
    if (wantsClouds) {
      if (tex.clouds) {
        cloudFn = (forShadow) => {
          const off = forShadow ? U.cloudOffset.div(TAU) : float(0);
          const c = texture(tex.clouds, uv().sub(vec2(off, 0))).rgb;
          return smoothstep(0.06, 0.75, dot(c, vec3(0.33, 0.34, 0.33))).mul(0.97);
        };
      } else {
        cloudFn = (forShadow) => {
          let pc = normalize(positionLocal);
          if (forShadow) pc = rotY(pc, U.cloudOffset.negate());
          const q = pc.add(seedV.mul(0.7));
          const swirl = fbm3(q.mul(2.2).add(vec3(0, 0, time.mul(0.003))), 3).mul(0.45);
          const n = fbm(q.mul(3.4).add(swirl), forShadow ? 4 : 6).mul(0.5).add(0.5);
          const det = forShadow ? float(0) : fbm(q.mul(26).add(swirl.mul(2)), 3).mul(smoothstep(1, 4, U.lod.div(26)));
          const lat = abs(pc.y);
          const belts = cos(lat.mul(10.5)).mul(0.08).add(smoothstep(0.85, 0.7, lat).mul(0.05));
          const cov = (type === 'ocean' ? 0.57 : 0.6);
          return smoothstep(cov, cov + 0.2, n.add(belts).add(det.mul(0.08))).mul(0.95);
        };
      }
    }
    const opts = { seedV, C, ring: !!ringSpec, ringSample, hasAtmo, atmoColor, cloudFn };
    const sm = surfaceMaterial(type, spec, tex, U, opts);
    const old = { ...mats };
    surface.material = mats.surface = sm;
    if (clouds) clouds.material = mats.clouds = cloudMaterial(tex, U, opts);
    if (ring) ring.material = mats.ring = ringMaterial(U, ringSample, oblate);
    for (const k in old) old[k]?.dispose();
    if (tex.day) { const a = averageColor(tex.day); if (a) U.dotColor.value.copy(a).multiplyScalar(1 / Math.max(a.r, a.g, a.b, 0.05)); }
  }
  build({});

  // textures (async, silent fallback)
  const keys = { day: spec.texture, night: spec.nightTexture, clouds: spec.cloudTexture, ring: ringSpec?.texture };
  if (Object.values(keys).some(Boolean)) {
    Promise.all(Object.entries(keys).map(async ([k, key]) => [k, await getTexture(key, k !== 'clouds')]))
      .then((list) => {
        if (disposed) return;
        const tex = {}; for (const [k, t] of list) if (t) tex[k] = t;
        if (tex.ring) tex.ring.wrapS = THREE.ClampToEdgeWrapping;
        if (Object.keys(tex).length) build(tex);
      }).catch(() => {});
  }

  // per-frame
  const tmpV = new THREE.Vector3(), toCam = new THREE.Vector3(), sq = new THREE.Vector3();
  const invQ = qT.clone().invert();
  let lastRot = null, cloudOff = 0;

  function update(ctx, { sunDirWorld, sunColor, rotationAngle = 0, distKm } = {}) {
    if (disposed) return;
    const d = Math.max(distKm ?? root.position.length(), 1e-6);
    const pa = ctx.pixelAngle || 1e-3;
    if (sunDirWorld) U.sunDir.value.copy(sunDirWorld).normalize();
    // illumination is a softened version of the (saturated) star colour: planets stay readable under red/blue suns
    if (sunColor) { U.sunColor.value.copy(sunColor); const mx = Math.max(sunColor.r, sunColor.g, sunColor.b, 1e-6); U.sunColor.value.lerp(_white.setScalar(mx), 0.4); }
    spin.rotation.y = rotationAngle;
    // clouds drift slightly faster than the surface (unwrapped delta accumulation)
    if (lastRot !== null) {
      let dr = rotationAngle - lastRot;
      if (dr > Math.PI || dr < -Math.PI) dr = Math.atan2(Math.sin(dr), Math.cos(dr));
      cloudOff = (cloudOff + dr * 0.04) % TAU;
    }
    lastRot = rotationAngle;
    if (clouds) { clouds.rotation.y = cloudOff; U.cloudOffset.value = cloudOff; }

    // frames: use the tilt group's WORLD orientation, so a parent that orients the planet (real pole) is respected
    tilt.updateWorldMatrix(true, false);
    tilt.getWorldQuaternion(_qW); invQ.copy(_qW).invert();
    _m4.makeRotationFromQuaternion(invQ);
    U.w2t.value.setFromMatrix4(_m4);
    if (atm) U.atmoW2L.value.setFromMatrix4(_m4b.makeScale(1 / R, 1 / (R * (1 - oblate)), 1 / R).multiply(_m4));
    tmpV.copy(U.sunDir.value).applyQuaternion(invQ);
    U.sunTilt.value.copy(tmpV);
    sq.set(tmpV.x, tmpV.y / (1 - oblate), tmpV.z).normalize();
    U.atmoSun.value.copy(sq);
    if (atmosphere) {
      tmpV.copy(root.position).negate().applyMatrix3(U.atmoW2L.value);
      const outside = tmpV.length() > atm.top * 0.9995;
      U.atmoOutside.value = outside ? 1 : 0;
      const side = outside ? THREE.FrontSide : THREE.BackSide;
      if (atmosphere.material.side !== side) { atmosphere.material.side = side; atmosphere.material.needsUpdate = true; }
    }

    // level of detail + far-away dot
    const diskPx = R / (d * pa);
    U.lod.value = diskPx;
    const showBody = diskPx > 0.35;
    surface.visible = showBody;
    if (clouds) clouds.visible = showBody;
    if (atmosphere) atmosphere.visible = showBody;
    if (ring) ring.visible = (ringSpec.outerKm / d / pa) > 0.5;

    const fade = 1 - smooth01((diskPx - 1.2) / 2.2);
    if (fade > 0.002) {
      toCam.copy(root.position).negate();
      const lc = toCam.length();
      if (lc > 0) toCam.multiplyScalar(1 / lc); else toCam.set(0, 0, 1);
      const cosA = Math.min(Math.max(U.sunDir.value.dot(toCam), -1), 1);
      const al = Math.acos(cosA);
      const phase = ((Math.PI - al) * cosA + Math.sin(al)) / Math.PI;
      const b = clampN(1.25 * Math.pow(diskPx / 2, 0.3), 0.06, 1.3) * (0.12 + 0.88 * phase) * (0.35 + albedoScale) + emissiveDot;
      U.dotI.value = b * fade * (ctx.engine?.settings?.get?.('starBrightness') ?? 1) ** 0.5;
      const sizePx = Math.max(2.6, diskPx * 2.4);
      const w = sizePx * pa * d;
      dot_.scale.set(w, w, 1);
      dot_.position.copy(toCam).multiplyScalar(R * 1.08);
      dot_.visible = true;
    } else dot_.visible = false;
  }

  function dispose() {
    disposed = true;
    for (const k in mats) mats[k]?.dispose();
    atmosphere?.material.dispose();
    dotMat.dispose();
    root.removeFromParent();
  }

  return { object: root, update, dispose, uniforms: U, type };
}

function clampN(v, a, b) { return Math.min(Math.max(v, a), b); }
function smooth01(x) { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); }
