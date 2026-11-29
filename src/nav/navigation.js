// Free-flight camera (WASD + mouse look), distance-scaled speed, autopilot "go to", follow mode, zoom-out ladder.
import * as THREE from 'three/webgpu';
import { KM_PER_LY, KM_PER_AU, GALACTIC_CENTER_LY, GALACTIC_NORTH, raDecToWorld, galacticToWorld } from '../core/frames.js';
import { UPos } from '../core/upos.js';

const MAX_DIST_LY = 8e8;
const LEVELS = [
  { id: 'planet', name: 'Planet' },
  { id: 'system', name: 'Star system' },
  { id: 'neighborhood', name: 'Stellar neighborhood' },
  { id: 'galaxy', name: 'Milky Way' },
  { id: 'localGroup', name: 'Local Group' },
  { id: 'virgo', name: 'Virgo Supercluster' },
  { id: 'laniakea', name: 'Laniakea' },
];

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const smoother = t => t * t * t * (t * (t * 6 - 15) + 10);

export class Navigation {
  constructor(engine, { systems = null } = {}) {
    this.engine = engine; this.systems = systems;
    this.levels = LEVELS;
    this.vel = new THREE.Vector3();
    this.keys = new Set();
    this.speedMult = 1;
    this.follow = null;      // { body, offset: Vector3 km }
    this.autopilot = null;
    this.speedKmS = 0; this.nearestKm = Infinity; this.locationName = '';
    this._look = { dx: 0, dy: 0 }; this._orbit = { dx: 0, dy: 0 };
    this._lookVel = { x: 0, y: 0 };   // smoothed look (rad/s-ish), gives a buttery feel
    this._roll = 0;
    this._zoomLog = 0;                // pending zoom, in natural-log distance units
    // on-screen touch controls write here: x = strafe, y = forward(+)/back(-), up = rise/sink, boost
    this.virtual = { x: 0, y: 0, up: 0, boost: false };
    this.pointerLocked = false;
    this._bindInput();
  }

  get isAutopilot() { return !!this.autopilot; }
  get levelId() { try { return LEVELS[this.currentLevelIndex()].id; } catch { return null; } }
  get autopilotActive() { return !!this.autopilot; }

  _bindInput() {
    const canvas = this.engine.renderer.domElement;
    const typing = e => { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
    const S = this.engine.settings;
    const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF', 'KeyQ', 'KeyE', 'KeyC', 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown']);
    addEventListener('keydown', e => {
      if (typing(e)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) { this.keys.clear(); return; } // never fight browser shortcuts (Ctrl+W!)
      if (MOVE_KEYS.has(e.code)) { this.keys.add(e.code); if (e.code.startsWith('Arrow') || e.code.startsWith('Page')) e.preventDefault(); }
      if (e.repeat) return;
      if (e.code === 'KeyG' && this.engine.selected) this.goTo(this.engine.selected);
      if (e.code === 'KeyH') this.goHome();
      if (e.code === 'Space') { e.preventDefault(); this.stop(); }
      if (e.code === 'KeyV') this.togglePointerLock();
      if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoomStep(-1);
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoomStep(1);
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('visibilitychange', () => this.keys.clear());

    // ---- pointers: mouse, pen and touch through one path
    const pts = new Map(); // id -> {x, y, type, button}
    let pinch = null;       // {d, mx, my}
    const pinchState = () => {
      const [a, b] = [...pts.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    };
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType, button: e.button });
      try { canvas.setPointerCapture?.(e.pointerId); } catch { /* synthetic */ }
      if (pts.size === 2) pinch = pinchState();
      if (e.pointerType === 'touch') this.engine.events.emit('touch:used');
    });
    const end = e => { pts.delete(e.pointerId); pinch = pts.size === 2 ? pinchState() : null; try { canvas.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ } };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointermove', e => {
      if (this.pointerLocked) return; // handled by mousemove below
      const p = pts.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (pts.size >= 2) {
        // two fingers: pinch = zoom, move together = look
        const s = pinchState();
        if (pinch && pinch.d > 0 && s.d > 0) this._zoomLog += Math.log(pinch.d / s.d);
        if (pinch) { this._look.dx += (s.mx - pinch.mx) * 0.5; this._look.dy += (s.my - pinch.my) * 0.5; }
        pinch = s;
        return;
      }
      const wantsOrbit = p.button === 2 || e.altKey || (p.type === 'touch' && this.follow && S.get('touchOrbit'));
      if (wantsOrbit) { this._orbit.dx += dx; this._orbit.dy += dy; }
      else { this._look.dx += dx; this._look.dy += dy; }
      if (this.autopilot && (Math.abs(dx) + Math.abs(dy) > 2)) this.autopilot.userLook = true;
    });
    // ---- pointer lock: continuous mouse-look like a game (V to toggle, Esc to leave)
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === canvas;
      this.engine.events.emit('toast', this.pointerLocked ? 'Mouse-look on · move the mouse to look · V or Esc to exit' : 'Mouse-look off');
    });
    document.addEventListener('mousemove', e => {
      if (!this.pointerLocked) return;
      this._look.dx += e.movementX; this._look.dy += e.movementY;
    });
    // ---- wheel: zoom toward the focused object (default) or change flight speed; Shift swaps
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
      const zoom = !!S.get('wheelZoom') !== e.shiftKey;
      if (zoom) {
        // accelerating zoom: a quick spin of the wheel covers many orders of magnitude
        const now = performance.now();
        this._wheelBoost = now - (this._wheelT || 0) < 140 ? Math.min((this._wheelBoost || 1) * 1.18, 5) : 1;
        this._wheelT = now;
        this._zoomLog += THREE.MathUtils.clamp(dy, -300, 300) * 0.0022 * this._wheelBoost;
      }
      else {
        this.speedMult = THREE.MathUtils.clamp(this.speedMult * Math.pow(1.0018, -dy), 0.001, 1000);
        this.engine.events.emit('toast', `Flight speed ×${this.speedMult < 10 ? this.speedMult.toFixed(2) : Math.round(this.speedMult)}`);
      }
    }, { passive: false });
  }

  togglePointerLock() {
    const canvas = this.engine.renderer.domElement;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    else canvas.requestPointerLock?.();
  }

  /** Zoom by one notch: dir -1 = in, +1 = out. */
  zoomStep(dir) { this._zoomLog += dir * 0.35; }

  /** What the wheel/pinch zooms toward: the followed body, else the selected one if it's roughly in view. */
  _zoomTarget() {
    if (this.follow) return this.follow.body;
    const b = this.engine.selected; if (!b) return null;
    const rel = this.engine.relKm(b.upos, _v);
    const fwd = _v2.set(0, 0, -1).applyQuaternion(this.engine.camera.quaternion);
    const ang = Math.acos(THREE.MathUtils.clamp(rel.clone().normalize().dot(fwd), -1, 1));
    return ang < (this.engine.camera.fov * Math.PI / 180) * 0.75 ? b : null;
  }

  _applyZoom(dt) {
    if (Math.abs(this._zoomLog) < 1e-5 || this.autopilot) { if (this.autopilot) this._zoomLog = 0; return; }
    const step = this._zoomLog * (1 - Math.exp(-dt / 0.11));
    this._zoomLog -= step;
    const e = this.engine, t = this._zoomTarget();
    if (t) {
      const off = this.follow && this.follow.body === t ? this.follow.offset : e.cam.subToKm(t.upos, new THREE.Vector3());
      const len = off.length() || 1;
      const vol = VOLUMETRIC_KINDS.has(t.kind);
      const minD = vol ? t.radiusKm * 0.02 : t.radiusKm * 1.003 + 0.02;
      const maxD = MAX_DIST_LY * KM_PER_LY; // no per-system limit: scroll from a planet out to Laniakea
      const nl = THREE.MathUtils.clamp(len * Math.exp(step), minD, maxD);
      off.multiplyScalar(nl / len);
      if (!(this.follow && this.follow.body === t)) { e.cam.copy(t.upos); e.cam.addKm(off); }
    } else {
      // nothing focused: dolly along the view direction, scaled by distance to the nearest thing
      const fwd = _v.set(0, 0, -1).applyQuaternion(e.camera.quaternion);
      const d = -step * Math.max(this.nearestKm, 1) * 1.2;
      if (this.follow) this.follow.offset.addScaledVector(fwd, d); else e.cam.addScaledKm(fwd, d);
    }
  }

  // ---------------------------------------------------------------- public API
  stop() { this.autopilot = null; this.vel.set(0, 0, 0); this.speedMult = 1; }

  lookAt(body, duration = 1.2) {
    if (!body) return;
    this.autopilot = { kind: 'look', body, t: 0, duration, q0: this.engine.camera.quaternion.clone() };
  }

  goTo(body, opts = {}) {
    if (!body) return;
    const e = this.engine;
    this.engine.select(body);
    const view = this.viewDistance(body);
    const rel = e.cam.subToKm(body.upos, new THREE.Vector3()); // body -> camera
    let D0 = rel.length();
    if (!(D0 > 0)) { rel.set(0, 0, 1); D0 = view * 3; }
    const startDir = rel.clone().normalize();
    // finish on the lit side of planets/moons
    let endDir = startDir.clone();
    const star = this.systems?.starOf?.(body);
    if (star && star !== body && (body.kind === 'planet' || body.kind === 'moon' || body.kind === 'dwarf_planet' || body.kind === 'asteroid' || body.kind === 'comet')) {
      const toStar = star.upos.subToKm(body.upos, new THREE.Vector3()).normalize();
      endDir.addScaledVector(toStar, 1.4).normalize();
      // elevate above the body's own equator (ring plane) for a nicer angle
      const pole = this.systems?.poleOf?.(body) || new THREE.Vector3(0, 1, 0);
      const s = endDir.dot(pole) >= 0 ? 1 : -1;
      endDir.addScaledVector(pole, 0.55 * s).normalize();
    }
    const ratio = Math.max(1.0001, D0 / view);
    const duration = opts.duration ?? THREE.MathUtils.clamp(2.2 + 0.42 * Math.log(ratio), 2.5, 14);
    this.follow = null;
    this.autopilot = { kind: 'goto', body, t: 0, duration, D0, D1: view, startDir, endDir, q0: e.camera.quaternion.clone() };
    e.events.emit('goto:start', body);
  }

  /** Fly so that the camera ends at `toUPos` looking at `lookUPos`. */
  flyTo(toUPos, lookUPos, opts = {}) {
    const e = this.engine;
    const L = lookUPos.clone();
    const rel0 = e.cam.subToKm(L, new THREE.Vector3()), rel1 = toUPos.subToKm(L, new THREE.Vector3());
    const D0 = Math.max(rel0.length(), 1), D1 = Math.max(rel1.length(), 1);
    const ratio = Math.max(D0 / D1, D1 / D0);
    const duration = opts.duration ?? THREE.MathUtils.clamp(2.5 + 0.4 * Math.log(ratio), 3, 12);
    this.follow = null;
    this.autopilot = { kind: 'point', look: L, t: 0, duration, D0, D1, startDir: rel0.normalize(), endDir: rel1.normalize(), q0: e.camera.quaternion.clone(), followBody: opts.followBody || null };
    e.events.emit('goto:start', null);
  }

  goHome() {
    const earth = this.engine.registry.get('sol/earth');
    if (earth) this.goTo(earth);
  }

  viewDistance(body) {
    if (body.viewDistanceKm) return body.viewDistanceKm;
    const k = { star: 6, planet: 3.2, moon: 3.2, dwarf_planet: 3.2, asteroid: 4, comet: 30, white_dwarf: 30 }[body.kind] ?? 3;
    return Math.max(body.radiusKm * k, 1);
  }

  currentLevelIndex() {
    const e = this.engine;
    const sys = this.systems?.currentSystem?.();
    const dSun = e.cam.distanceLy(UPos.ly(0, 0, 0));
    const gc = UPos.ly(...GALACTIC_CENTER_LY);
    if (sys) {
      const dStarKm = e.cam.distanceKm(sys.starBody.upos);
      if (this.follow && this.follow.body.kind !== 'star' && this.follow.offset.length() < this.follow.body.radiusKm * 60) return 0;
      if (dStarKm < 0.02 * KM_PER_LY) return 1;
    }
    if (e.cam.distanceLy(gc) < 1500 + 0 && dSun > 20000) return 3;
    const dGC = e.cam.distanceLy(gc);
    if (dGC < 26670 + 3000 && dSun < 3000) return 2;
    if (dGC < 300000) return 3;
    if (dSun < 15e6) return 4;
    if (dSun < 250e6) return 5;
    return 6;
  }

  zoomOut() {
    const i = Math.min(this.currentLevelIndex() + 1, LEVELS.length - 1);
    this.zoomTo(LEVELS[i].id);
  }

  zoomTo(id) {
    const e = this.engine;
    const sun = UPos.ly(0, 0, 0);
    const fromSide = (center, normal, dist, elevDeg, azRef) => {
      // place camera `dist` (km) away from center, elevated elevDeg above the plane with normal `normal`
      const n = normal.clone().normalize();
      let side = azRef ? azRef.clone() : new THREE.Vector3(1, 0, 0);
      side.addScaledVector(n, -side.dot(n)).normalize();
      const el = elevDeg * Math.PI / 180;
      const dir = side.multiplyScalar(Math.cos(el)).addScaledVector(n, Math.sin(el)).normalize();
      return center.clone().addScaledKm(dir, dist);
    };
    if (id === 'planet') {
      const sys = this.systems?.currentSystem?.();
      const target = this.follow?.body && this.follow.body.kind !== 'star' ? this.follow.body : (sys && sys.isSolar ? e.registry.get('sol/earth') : sys?.firstPlanetBody?.()) || e.registry.get('sol/earth');
      return this.goTo(target);
    }
    if (id === 'system') {
      const sys = this.systems?.currentSystem?.() || this.systems?.solar;
      const star = sys?.starBody || e.registry.get('sol/sun');
      const extent = Math.max(sys?.extentKm?.() || 40 * KM_PER_AU, 1e7);
      const camDir = e.cam.subToKm(star.upos, new THREE.Vector3());
      const normal = sys?.planeNormal?.() || new THREE.Vector3(0, 1, 0);
      const to = fromSide(star.upos, normal, extent * 2.3, 38, camDir.lengthSq() > 0 ? camDir : null);
      return this.flyTo(to, star.upos);
    }
    if (id === 'neighborhood') {
      const sys = this.systems?.currentSystem?.();
      const c = sys ? sys.starBody.upos.clone() : e.cam.clone();
      const to = fromSide(c, GALACTIC_NORTH_V, 60 * KM_PER_LY, 30, e.cam.subToKm(c, new THREE.Vector3()));
      return this.flyTo(to, c);
    }
    if (id === 'galaxy') {
      const gc = UPos.ly(...GALACTIC_CENTER_LY);
      const sunDir = sun.subToKm(gc, new THREE.Vector3());
      const to = fromSide(gc, GALACTIC_NORTH_V, 120000 * KM_PER_LY, 52, sunDir);
      return this.flyTo(to, gc);
    }
    if (id === 'localGroup') {
      const m31 = new THREE.Vector3(...raDecToWorld(10.6847, 41.2690, 2.54e6));
      const c = UPos.ly(m31.x * 0.42, m31.y * 0.42, m31.z * 0.42);
      const perp = new THREE.Vector3().crossVectors(m31, GALACTIC_NORTH_V).normalize();
      const to = c.clone().addScaledKm(perp.addScaledVector(GALACTIC_NORTH_V, 0.6).normalize(), 3.2e6 * KM_PER_LY);
      return this.flyTo(to, c);
    }
    if (id === 'virgo') {
      const virgo = new THREE.Vector3(...raDecToWorld(187.7, 12.4, 54e6));
      const c = UPos.ly(virgo.x * 0.5, virgo.y * 0.5, virgo.z * 0.5);
      const perp = new THREE.Vector3().crossVectors(virgo, new THREE.Vector3(0, 1, 0)).normalize();
      const to = c.clone().addScaledKm(perp.addScaledVector(new THREE.Vector3(0, 1, 0), 0.5).normalize(), 150e6 * KM_PER_LY);
      return this.flyTo(to, c);
    }
    if (id === 'laniakea') {
      const ga = new THREE.Vector3(...galacticToWorld(307.8, 9.3, 160e6));
      const c = UPos.ly(ga.x * 0.6, ga.y * 0.6, ga.z * 0.6);
      const perp = new THREE.Vector3().crossVectors(ga, GALACTIC_NORTH_V).normalize();
      const to = c.clone().addScaledKm(perp.addScaledVector(GALACTIC_NORTH_V, 0.7).normalize(), 620e6 * KM_PER_LY);
      return this.flyTo(to, c);
    }
  }

  // ---------------------------------------------------------------- per frame
  update(ctx) {
    const e = this.engine, cam = e.cam, camera = e.camera, dt = ctx.dt;
    this.nearestKm = Math.max(e.registry.nearestKm(ctx), 1e-3);

    if (this.autopilot) { this._stepAutopilot(ctx); }
    else {
      // ---- rotation (mouse/touch look with smoothing, arrow keys, roll)
      const S = e.settings;
      const sens = (S.get('lookSensitivity') ?? 1) * (camera.fov / 60);
      const inv = S.get('invertLook') ? -1 : 1;
      const k = this.keys;
      const ax = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
      const ay = (k.has('ArrowDown') ? 1 : 0) - (k.has('ArrowUp') ? 1 : 0);
      // target angular velocity (rad/s) from this frame's pointer motion + arrow keys
      const tx = (this._look.dx * 0.0022 * sens) / Math.max(dt, 1e-3) + ax * 1.1 * sens;
      const ty = (this._look.dy * 0.0022 * sens * inv) / Math.max(dt, 1e-3) + ay * 1.1 * sens * inv;
      const a = 1 - Math.exp(-dt / (this.pointerLocked ? 0.025 : 0.045));
      this._lookVel.x += (tx - this._lookVel.x) * a;
      this._lookVel.y += (ty - this._lookVel.y) * a;
      if (Math.abs(this._lookVel.x) + Math.abs(this._lookVel.y) > 1e-5) {
        _q.setFromAxisAngle(_v.set(0, 1, 0), -this._lookVel.x * dt); camera.quaternion.multiply(_q);
        _q.setFromAxisAngle(_v.set(1, 0, 0), -this._lookVel.y * dt); camera.quaternion.multiply(_q);
      }
      const roll = (this.keys.has('KeyQ') ? 1 : 0) - (this.keys.has('KeyE') ? 1 : 0);
      this._roll += (roll * 1.4 - this._roll) * Math.min(1, dt * 8);
      if (Math.abs(this._roll) > 1e-4) { _q.setFromAxisAngle(_v.set(0, 0, 1), this._roll * dt); camera.quaternion.multiply(_q); }
      camera.quaternion.normalize();

      // ---- orbit around followed/selected body (right drag)
      const pivot = this.follow?.body || e.selected;
      if (pivot && (this._orbit.dx || this._orbit.dy)) {
        const off = cam.subToKm(pivot.upos, new THREE.Vector3());
        const up = _v2.set(0, 1, 0).applyQuaternion(camera.quaternion);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
        const qa = new THREE.Quaternion().setFromAxisAngle(up, -this._orbit.dx * 0.004);
        const qb = new THREE.Quaternion().setFromAxisAngle(right, -this._orbit.dy * 0.004);
        const qq = qa.multiply(qb);
        off.applyQuaternion(qq); camera.quaternion.premultiply(qq);
        if (this.follow) this.follow.offset.copy(off); else { cam.copy(pivot.upos); cam.addKm(off); }
      }

      // ---- translation (keys + on-screen touch joystick)
      const vi = this.virtual;
      const f = THREE.MathUtils.clamp((k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0) + vi.y, -1, 1);
      const r = THREE.MathUtils.clamp((k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + vi.x, -1, 1);
      const u = THREE.MathUtils.clamp((k.has('KeyR') || k.has('PageUp') ? 1 : 0) - (k.has('KeyF') || k.has('PageDown') ? 1 : 0) + vi.up, -1, 1);
      const boost = (k.has('ShiftLeft') || k.has('ShiftRight') || vi.boost ? 12 : 1) * (k.has('KeyC') ? 0.08 : 1);
      const base = THREE.MathUtils.clamp(this.nearestKm * 0.75, 0.002, 5e7 * KM_PER_LY) * this.speedMult * boost;
      const target = _v.set(r, u, -f);
      if (target.lengthSq() > 1) target.normalize();
      if (target.lengthSq() > 0) target.multiplyScalar(base).applyQuaternion(camera.quaternion);
      const tau = target.lengthSq() > 0 ? 0.25 : 0.12;
      this.vel.lerp(target, 1 - Math.exp(-dt / tau));
      if (this.vel.lengthSq() < 1e-12) this.vel.set(0, 0, 0);
      // don't overshoot into the nearest surface in one frame
      let step = this.vel.length() * dt;
      const maxStep = this.nearestKm * 0.9 + 0.001;
      if (step > maxStep && this.vel.dot(_v2.set(0, 0, -1).applyQuaternion(camera.quaternion)) > 0) this.vel.multiplyScalar(maxStep / step);
      if (this.follow) this.follow.offset.addScaledVector(this.vel, dt);
      else cam.addScaledKm(this.vel, dt);
      this._orbit.dx = this._orbit.dy = 0;
    }
    this._look.dx = this._look.dy = 0;
    this._applyZoom(dt);

    // ---- follow: ride along with a moving body
    if (this.follow) {
      const b = this.follow.body;
      if (!e.registry.get(b.id) && !b.data.keepFollow) this.follow = null;
      else {
        cam.copy(b.upos); cam.addKm(this.follow.offset);
        // stay locked on the body however far you zoom; flying off with WASD or going elsewhere ends it
      }
    }

    this._collide(ctx);
    this._anchor();
    this.speedKmS = this.autopilot ? (this._apSpeed || 0) : this.vel.length();
    if (ctx.frame % 15 === 0) this.locationName = this._location();
  }

  _stepAutopilot(ctx) {
    const e = this.engine, ap = this.autopilot, camera = e.camera;
    ap.t += ctx.dt;
    const s = Math.min(1, ap.t / ap.duration), w = smoother(s);
    const prev = e.cam.clone();
    if (ap.kind === 'look') {
      const dir = e.relKm(ap.body.upos, _v).normalize();
      const qt = lookQuat(dir, camera);
      camera.quaternion.copy(ap.q0).slerp(qt, smoother(s));
      if (s >= 1) this.autopilot = null;
      return;
    }
    const center = ap.kind === 'goto' ? ap.body.upos : ap.look;
    const D = Math.exp(Math.log(ap.D0) + (Math.log(ap.D1) - Math.log(ap.D0)) * w);
    const dir = slerpDir(ap.startDir, ap.endDir, w, _v2);
    e.cam.copy(center); e.cam.addScaledKm(dir, D);
    // orientation: turn toward the target during the first ~35%
    if (!ap.userLook) {
      const toTarget = dir.clone().negate();
      const qt = lookQuat(toTarget, camera);
      const ws = smoother(Math.min(1, s / 0.35));
      camera.quaternion.copy(ap.q0).slerp(qt, ws);
      if (s > 0.35) camera.quaternion.copy(qt);
    }
    this._apSpeed = e.cam.distanceKm(prev) / Math.max(ctx.dt, 1e-3);
    if (s >= 1) {
      this.autopilot = null; this.vel.set(0, 0, 0); this.speedMult = 1;
      if (ap.kind === 'goto') { this.follow = { body: ap.body, offset: e.cam.subToKm(ap.body.upos, new THREE.Vector3()) }; e.events.emit('goto:end', ap.body); }
      else e.events.emit('goto:end', null);
    }
  }

  _collide(ctx) {
    const e = this.engine;
    for (const b of e.registry.bodies.values()) {
      if (b.data.solid === false || !(b.kind === 'planet' || b.kind === 'moon' || b.kind === 'dwarf_planet' || b.kind === 'star' || b.kind === 'asteroid')) continue;
      const rel = e.cam.subToKm(b.upos, _v);
      const d = rel.length(), min = b.radiusKm * 1.0008 + 0.05;
      if (d < min && d > 0) {
        rel.multiplyScalar(min / d);
        if (this.follow && this.follow.body === b) this.follow.offset.copy(rel);
        else { e.cam.copy(b.upos); e.cam.addKm(rel); }
        this.vel.set(0, 0, 0);
      }
    }
    // universe bounds
    const lyPos = e.cam.toLy(_v);
    const dist = lyPos.length();
    if (dist > MAX_DIST_LY) { e.cam.ly.copy(lyPos.multiplyScalar(MAX_DIST_LY / dist)); e.cam.km.set(0, 0, 0); this.vel.set(0, 0, 0); }
  }

  /** Keep the camera's ly anchor equal to the nearby star system's anchor for precision. */
  _anchor() {
    const cam = this.engine.cam;
    const a = this.systems?.anchorFor?.(cam);
    if (a) { if (!cam.ly.equals(a)) cam.rebase(a); }
    else if (cam.km.lengthSq() > 1e22) cam.fold(); // > 1e11 km (~0.01 ly)
  }

  _location() {
    const e = this.engine;
    const f = this.follow?.body;
    if (f && this.follow.offset.length() < f.radiusKm * 80) {
      const verb = (f.kind === 'galaxy' || f.kind === 'nebula' || f.kind === 'cluster' || f.kind === 'supercluster' || f.kind === 'galaxy_group' || f.kind === 'structure') ? 'Exploring' : (f.kind === 'star' ? 'Near' : 'Orbiting');
      return `${verb} ${f.name}`;
    }
    const sys = this.systems?.currentSystem?.();
    if (sys) return sys.name;
    const g = e.galaxies?.galaxyAt?.(e.cam.toLy(_v));
    if (g) return `Interstellar space · ${g.name || 'Milky Way'}`;
    const d = e.cam.distanceLy(UPos.ly(0, 0, 0));
    if (d < 5e6) return 'Intergalactic space · Local Group';
    if (d < 6e7) return 'Virgo Supercluster';
    if (d < 2.6e8) return 'Laniakea Supercluster';
    return 'The cosmic web';
  }
}

const VOLUMETRIC_KINDS = new Set(['galaxy', 'nebula', 'cluster', 'galaxy_group', 'supercluster', 'structure', 'void']);
const GALACTIC_NORTH_V =new THREE.Vector3(...GALACTIC_NORTH).normalize();

function lookQuat(dir, camera) {
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  if (Math.abs(up.dot(dir.clone().normalize())) > 0.999) up.set(0, 0, 1);
  _m.lookAt(new THREE.Vector3(0, 0, 0), dir, up);
  return new THREE.Quaternion().setFromRotationMatrix(_m);
}

function slerpDir(a, b, t, out) {
  const d = THREE.MathUtils.clamp(a.dot(b), -1, 1);
  if (d > 0.9999) return out.copy(a).lerp(b, t).normalize();
  const th = Math.acos(d), s = Math.sin(th);
  return out.copy(a).multiplyScalar(Math.sin((1 - t) * th) / s).addScaledVector(b, Math.sin(t * th) / s).normalize();
}
