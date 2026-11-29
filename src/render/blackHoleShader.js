// Gravitational-lensing post effect (TSL). Ray-traces null geodesics around ONE compact object per frame.
//
// Everything is done in CAMERA VIEW SPACE (camera at origin looking down -Z), with lengths in units of the
// Schwarzschild radius rs, BH at the origin of the integration frame. The CPU passes the BH direction (unit,
// view space), its distance in rs, the disk basis in view space, etc. — no matrices needed in the shader.
//
// Geodesics: Starless/Antonelli trick — Newtonian-looking ODE with an extra force  a = -1.5 h² r / |r|⁵ (rs = 1),
// h = |r × v| conserved. Velocity-Verlet with adaptive step ∝ r. Outside the integration sphere (radius R0) the
// weak-field deflection 2/b is applied analytically (and the part of the deflection outside the sphere that the
// integrator misses is added back), so the image is continuous everywhere.
import { Vector2, Vector3 } from 'three/webgpu';
import {
  Fn, If, Loop, Break, float, vec2, vec3, vec4, uniform, screenUV, select, normalize, length, dot, cross, sqrt, max, min,
  clamp, mix, smoothstep, exp, exp2, pow, abs, sin, cos, atan, log, fract, floor, step, mx_noise_float, convertToTexture,
} from 'three/tsl';

export const MAX_STEPS = 160;
const STEP_K = 0.085;   // dt = STEP_K * r

// Relative Planck radiance at 610 / 550 / 465 nm, normalised so that 6500 K is white.
const LAMBDA = [0.61, 0.55, 0.465], C2 = 14388; // µm·K
function planckCPU(T) { return LAMBDA.map(l => Math.pow(l, -5) / (Math.exp(C2 / (l * T)) - 1)); }
const WHITE = planckCPU(6500);
const PL_X = LAMBDA.map(l => C2 / l);                       // exponent numerators
const PL_A = LAMBDA.map((l, i) => Math.pow(l, -5) / WHITE[i]); // prefactors incl. white balance

export function createLensUniforms() {
  return {
    active: uniform(0), gravity: uniform(1), strength: uniform(0),
    dir: uniform(new Vector3(0, 0, -1)), dist: uniform(1e9), fgZ: uniform(-1),
    R0: uniform(30), thetaMax: uniform(0), tan: uniform(new Vector2(1, 1)),
    capR: uniform(1),
    diskN: uniform(new Vector3(0, 1, 0)), diskE1: uniform(new Vector3(1, 0, 0)), diskE2: uniform(new Vector3(0, 0, -1)),
    rin: uniform(3), rout: uniform(0), diskBright: uniform(1), diskOpacity: uniform(1), diskTemp: uniform(6500),
    diskTint: uniform(new Vector3(1, 1, 1)), beam: uniform(3), time: uniform(0), spinRate: uniform(5),
    halo: uniform(new Vector3(0, 0, 0)), haloFall: uniform(1),
    glowRad: uniform(0), glowCol: uniform(new Vector3()),
    jet: uniform(0), jetBoostP: uniform(1), jetBoostN: uniform(1),
    nsMode: uniform(0), nsColor: uniform(new Vector3(6, 7.5, 10)), magAxis: uniform(new Vector3(0, 1, 0)),
    near: uniform(1e-6), logFN: uniform(Math.log2(1e31)),
  };
}

/** Sample a texture node at uv with explicit LOD 0 (legal in non-uniform control flow). */
function sampleLod(tex, uvNode) { const t = tex.sample(uvNode); t.levelNode = float(0); return t; }

export function createLensingNode(inputColor, scenePass, U) {
  const colorTex = inputColor.isTextureNode ? inputColor : convertToTexture(inputColor);
  const depthTex = scenePass.getTextureNode('depth');

  // Blackbody chromaticity (max component = 1).
  const blackbody = Fn(([T]) => {
    const t = max(T, 400.0);
    const b = vec3(
      float(PL_A[0]).div(exp(float(PL_X[0]).div(t)).sub(1)),
      float(PL_A[1]).div(exp(float(PL_X[1]).div(t)).sub(1)),
      float(PL_A[2]).div(exp(float(PL_X[2]).div(t)).sub(1)));
    return b.div(max(b.x, max(b.y, b.z)));
  });

  const hash3 = Fn(([p]) => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453)));

  // Procedural starfield for directions that land off-screen / behind the camera.
  const starfield = Fn(([dir]) => {
    const p = dir.mul(160.0);
    const c = floor(p), f = fract(p);
    const h = hash3(c), h2 = hash3(c.add(17.31)), h3 = hash3(c.add(41.73)), h4 = hash3(c.add(5.17));
    const ctr = vec3(h2, h3, h4).mul(0.7).add(0.15);
    const dd = length(f.sub(ctr));
    const star = smoothstep(0.09, 0.0, dd).mul(step(0.8, h));
    const bright = pow(h2, 8.0).mul(6.0).add(0.25);
    const tint = mix(vec3(1.0, 0.72, 0.5), vec3(0.62, 0.78, 1.0), h3);
    return tint.mul(star.mul(bright)).add(vec3(0.002, 0.0025, 0.004));
  });

  // Background along a (view-space) direction: re-project to the screen and sample the scene.
  const bgSample = Fn(([dir]) => {
    const fz = dir.z.negate();
    const q = dir.xy.div(max(fz, 1e-5)).div(U.tan);
    const uv2 = vec2(q.x.mul(0.5).add(0.5), float(0.5).sub(q.y.mul(0.5)));
    const off = select(fz.greaterThan(1e-5), max(max(abs(q.x), abs(q.y)).sub(1.0), 0.0), float(10.0));
    const scn = sampleLod(colorTex, clamp(uv2, 0.0005, 0.9995)).rgb;
    const k = smoothstep(0.0, 0.18, off);
    return mix(scn, starfield(dir).add(scn.mul(0.15)), k);
  });

  // One Perlin octave + cheap sinusoidal lanes (the thin concentric streaks of a sheared disk).
  const turb = Fn(([a, lr, seed]) => {
    const q = vec3(cos(a).mul(2.6), sin(a).mul(2.6), lr.mul(9.0).add(seed));
    const n1 = mx_noise_float(q);
    const lanes = sin(lr.mul(70.0).add(n1.mul(9.0)).add(seed)).mul(0.2);
    return n1.mul(0.8).add(lanes);
  });

  // Accretion-disk shading at a plane crossing. Returns (premultiplied rgb, alpha).
  const diskShade = Fn(([ph, rh, vh]) => {
    const x = max(rh.div(U.rin), 1.0001);
    // Shakura–Sunyaev-like T ∝ r^-3/4 profile with a softened zero-torque inner edge (keeps the inner rim hot,
    // Interstellar-style), normalised to ~1 at its maximum.
    const prof = pow(x, -0.75).mul(pow(max(float(1).sub(pow(x, -0.5).mul(0.82)), 1e-4), 0.25)).div(0.645);
    const T = U.diskTemp.mul(prof);
    // Keplerian orbital speed and relativistic Doppler + gravitational redshift.
    const beta = min(sqrt(float(0.5).div(max(rh.sub(1.0), 0.6))), 0.92);
    const phiHat = normalize(cross(U.diskN, ph));
    const cosT = dot(phiHat, vh);                  // vh = back-traced ray dir; photon travels along -vh
    const gam = float(1).div(sqrt(float(1).sub(beta.mul(beta))));
    const delta = float(1).div(gam.mul(float(1).add(beta.mul(cosT))));
    const g = delta.mul(sqrt(max(float(1).sub(float(1).div(rh)), 0.0)));
    const col = blackbody(T.mul(g)).mul(U.diskTint);
    // Turbulent swirls: noise in (angle - Ω(r) t, log r); two phase-shifted cycles cross-faded so the
    // differential rotation never winds the pattern up indefinitely.
    const phi = atan(dot(ph, U.diskE2), dot(ph, U.diskE1));
    const lr = log(rh);
    const omega = U.spinRate.mul(pow(rh, -1.5));
    const P = float(14.0);
    const c1 = fract(U.time.div(P)), c2 = fract(U.time.div(P).add(0.5));
    const w1 = float(1).sub(abs(c1.mul(2).sub(1)));
    const sp = lr.mul(1.3);
    const n = mix(turb(phi.sub(omega.mul(c2).mul(P)).add(sp), lr, float(7.3)), turb(phi.sub(omega.mul(c1).mul(P)).add(sp), lr, float(0.0)), w1);
    const dens = clamp(n.mul(1.1).add(0.62), 0.04, 1.6);
    const edge = smoothstep(0.92, 1.12, rh.div(U.rin)).mul(float(1).sub(smoothstep(U.rout.mul(0.45), U.rout, rh)));
    const mu = max(abs(dot(vh, U.diskN)), 0.06);   // grazing view -> longer path through the (thin) disk
    const tau = U.diskOpacity.mul(dens).mul(edge).div(mu);
    const a = float(1).sub(exp(tau.negate()));
    const I = U.diskBright.mul(pow(prof, 2.6)).mul(pow(g, U.beam)).mul(dens.mul(0.7).add(0.3));
    return vec4(col.mul(I).mul(a), a);
  });

  const erf = Fn(([x]) => {
    const x2 = x.mul(x);
    const t = sqrt(float(1).sub(exp(x2.negate().mul(float(1.2732).add(x2.mul(0.147))).div(x2.mul(0.147).add(1.0)))));
    return select(x.lessThan(0.0), t.negate(), t);
  });

  // Relativistic jets along ±diskN inside the integration sphere: analytic integral of a Gaussian tube
  // along one straight ray segment (outside the sphere the jets are scene meshes).
  const jetSeg = Fn(([p, vhat, len]) => {
    const n = U.diskN;
    const q = p.sub(n.mul(dot(p, n)));
    const u = vhat.sub(n.mul(dot(vhat, n)));
    const A = max(dot(u, u), 1e-6), B = dot(q, u), C = dot(q, q);
    const sm = clamp(B.negate().div(A), 0.0, len);
    const zc = dot(p.add(vhat.mul(sm)), n);
    const az = abs(zc);
    const w = az.mul(0.015).add(0.7);
    const rho2 = max(C.sub(B.mul(B).div(A)), 0.0);
    const sa = sqrt(A).div(w);
    const s0 = B.div(A);
    const I = exp(rho2.div(w.mul(w)).negate()).mul(w.div(sqrt(A))).mul(0.8862)
      .mul(erf(len.add(s0).mul(sa)).sub(erf(s0.mul(sa))));
    const knots = sin(az.mul(0.0389).sub(U.time.mul(3.0))).mul(0.4).add(0.6);
    const base = smoothstep(2.0, 6.0, az);
    return I.mul(knots).mul(base).mul(U.jet).mul(select(zc.greaterThan(0.0), U.jetBoostP, U.jetBoostN)).mul(2.2).div(w);
  });

  const main = Fn(() => {
    const uvS = screenUV;
    const base = colorTex.sample(uvS);
    const depthRaw = depthTex.sample(uvS).x;
    const outCol = vec3(base.rgb).toVar();

    If(U.active.greaterThan(0.5), () => {
      const ndc = vec2(uvS.x.mul(2).sub(1), float(1).sub(uvS.y.mul(2)));
      const d = normalize(vec3(ndc.mul(U.tan), -1.0)).toVar();
      const w = d.sub(U.dir).toVar();
      const chord = length(w);
      const sceneZ = exp2(depthRaw.mul(U.logFN)).mul(U.near);   // log depth -> view distance (km)

      If(chord.lessThan(U.thetaMax).and(sceneZ.greaterThan(U.fgZ)), () => {
        const D = U.dist, R0 = U.R0;
        // Closest-approach vector (BH -> point of the straight ray), computed without cancellation.
        const pca = w.sub(d.mul(dot(w, w).mul(0.5))).mul(D).toVar();
        const b = max(length(pca), 1e-6).toVar();
        const tca = D.mul(dot(U.dir, d)).toVar();
        const inside = D.lessThan(R0);
        const result = vec3(0).toVar();

        If(b.lessThan(R0).and(tca.greaterThan(0.0).or(inside)), () => {
          // ---- strong field: integrate the geodesic inside the sphere of radius R0 ----
          const sIn = sqrt(max(R0.mul(R0).sub(b.mul(b)), 0.0));
          const p = select(inside, U.dir.mul(D).negate(), pca.sub(d.mul(sIn))).toVar();
          // weak-field deflection between the camera and the sphere entry (not integrated)
          const alphaIn = select(inside, float(0), b.div(R0.mul(R0.add(sIn))).sub(b.div(D.mul(D.add(tca))))).toVar();
          const v = vec3(d).toVar();
          const cr = cross(p, v);
          const k = dot(cr, cr).mul(U.gravity).mul(-1.5).toVar();
          const acc = vec3(0).toVar();
          const alpha = float(0).toVar();
          const state = float(0).toVar();
          const Rexit = R0.mul(1.001);

          Loop(MAX_STEPS, () => {
            const r2 = dot(p, p).toVar();
            const r = sqrt(r2).toVar();
            If(r.lessThan(U.capR), () => { state.assign(1); Break(); });
            If(r.greaterThan(Rexit).and(dot(p, v).greaterThan(0.0)), () => { state.assign(2); Break(); });
            If(alpha.greaterThan(0.995), () => { state.assign(3); Break(); });
            const dt = clamp(r.mul(STEP_K).mul(r.mul(0.035).add(1.0)), 0.012, 8.0).toVar();
            const a0 = p.mul(k.div(r2.mul(r2).mul(r))).toVar();
            const pN = p.add(v.mul(dt)).add(a0.mul(dt.mul(dt).mul(0.5))).toVar();
            const rN2 = dot(pN, pN).toVar();
            const a1 = pN.mul(k.div(rN2.mul(rN2).mul(sqrt(rN2)))).toVar();
            const vN = v.add(a0.add(a1).mul(dt.mul(0.5))).toVar();
            // magnetosphere / corona glow (neutron stars, quasars)
            acc.addAssign(U.halo.mul(dt.mul(exp(r.sub(U.capR).mul(U.haloFall).negate()))).mul(float(1).sub(alpha)));
            If(U.jet.greaterThan(0.0), () => {
              const seg = pN.sub(p); const sl = length(seg);
              acc.addAssign(vec3(0.55, 0.72, 1.5).mul(jetSeg(p, seg.div(max(sl, 1e-6)), sl)).mul(float(1).sub(alpha)));
            });
            // accretion-disk plane crossing
            const s0 = dot(p, U.diskN), s1 = dot(pN, U.diskN);
            If(s0.mul(s1).lessThan(0.0), () => {
              const f = s0.div(s0.sub(s1));
              const ph = mix(p, pN, f).toVar();
              const rh = length(ph).toVar();
              If(rh.greaterThan(U.rin.mul(0.9)).and(rh.lessThan(U.rout)), () => {
                const ds = diskShade(ph, rh, normalize(mix(v, vN, f))).toVar();
                acc.addAssign(ds.rgb.mul(float(1).sub(alpha)));
                alpha.addAssign(ds.a.mul(float(1).sub(alpha)));
              });
            });
            p.assign(pN); v.assign(vN);
          });

          const bg = vec3(0).toVar();
          If(state.equal(2), () => {
            const vF = normalize(v).toVar();
            const re = length(p);
            const bo = length(cross(p, vF));
            const sOut = sqrt(max(re.mul(re).sub(bo.mul(bo)), 0.0));
            const total = alphaIn.add(bo.div(re.mul(re.add(sOut)))).mul(U.gravity);
            const perp = p.sub(vF.mul(dot(p, vF)));
            const vF2 = normalize(vF.sub(perp.div(max(length(perp), 1e-6)).mul(total)));
            bg.assign(bgSample(vF2));
          }).ElseIf(state.equal(1).and(U.nsMode.greaterThan(0.5)), () => {
            // neutron-star surface (lensed: more than a hemisphere is visible)
            const np = normalize(p);
            const mu = max(dot(np, normalize(v).negate()), 0.0);
            const cap = pow(abs(dot(np, U.magAxis)), 60.0).mul(5.0);
            const gr = sqrt(max(float(1).sub(float(1).div(U.capR)), 0.05));
            const gran = mx_noise_float(np.mul(9.0).add(U.time.mul(0.3))).mul(0.12).add(1.0);
            bg.assign(U.nsColor.mul(mu.mul(0.6).add(0.4)).mul(gran).add(U.nsColor.mul(cap)).mul(gr));
          });
          result.assign(acc.add(bg.mul(float(1).sub(alpha))));
        }).Else(() => {
          // ---- weak field: analytic deflection 2/b (rs = 1), accumulated from the camera to infinity ----
          const defl = float(1).add(tca.div(D)).div(b).mul(U.gravity)
            .mul(float(1).sub(smoothstep(U.thetaMax.mul(0.8), U.thetaMax, chord)));
          const d2 = normalize(d.sub(pca.div(b).mul(defl)));
          result.assign(bgSample(d2));
        });

        outCol.assign(mix(outCol, result, U.strength));
      });
      // far-field accretion glow of the lensed object itself (drawn here, not as a scene sprite, so that the
      // lensing pass doesn't turn it into a fake Einstein ring)
      If(U.glowRad.greaterThan(0.0), () => {
        const gr = chord.div(U.glowRad);
        const shape = exp(gr.mul(gr).mul(-30)).mul(1.4).add(exp(gr.mul(-6)).mul(0.35)).mul(float(1).sub(smoothstep(0.75, 1.0, gr)));
        outCol.addAssign(U.glowCol.mul(shape));
      });
    });
    return vec4(outCol, 1.0);
  });

  return main();
}
