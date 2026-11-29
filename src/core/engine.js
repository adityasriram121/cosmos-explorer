import * as THREE from 'three/webgpu';
import { pass, uniform, float, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { UPos } from './upos.js';
import { Emitter, Settings } from './events.js';
import { Registry } from './registry.js';
import { SimTime } from './time.js';

/**
 * Engine: renderer, floating-origin camera, module loop, post-processing chain.
 *
 * SCENE UNITS ARE KILOMETRES, RELATIVE TO THE CAMERA. The three.js camera always sits at (0,0,0);
 * only its rotation changes. Every frame each module sets object.position = engine.relKm(upos).
 * The true camera position is `engine.cam` (a UPos).
 */
export class Engine {
  constructor(container) {
    this.container = container;
    this.events = new Emitter();
    this.settings = new Settings({
      labels: true, orbitsPlanets: true, orbitsMoons: true, orbitsDwarf: false, orbitGalactic: false,
      belts: true, oortCloud: true, starBrightness: 1.0, galaxyBrightness: 1.0, bloom: true,
      lensing: true, procedural: true, exposure: 1.0,
      // controls
      wheelZoom: true, invertLook: false, lookSensitivity: 1.0, touchOrbit: true,
    });
    // remember control preferences between visits
    const KEEP = ['wheelZoom', 'invertLook', 'lookSensitivity', 'touchOrbit'];
    try {
      const saved = JSON.parse(localStorage.getItem('cosmos.controls') || '{}');
      for (const k of KEEP) if (k in saved) this.settings.set(k, saved[k]);
    } catch { /* private mode etc. */ }
    this.settings.on('change', k => {
      if (!KEEP.includes(k)) return;
      try { localStorage.setItem('cosmos.controls', JSON.stringify(Object.fromEntries(KEEP.map(x => [x, this.settings.get(x)])))); } catch { /* ignore */ }
    });
    this.registry = new Registry(this);
    this.time = new SimTime();
    this.cam = new UPos();
    this.modules = [];
    this.postEffects = [];
    this.frame = 0;
    this.selected = null;
  }

  async init() {
    const renderer = new THREE.WebGPURenderer({ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    await renderer.init();
    this.renderer = renderer;
    this.backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
    this.container.appendChild(renderer.domElement);
    renderer.domElement.id = 'gl';

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 1e-6, 1e25);
    this.camera.position.set(0, 0, 0);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.width = w; this.height = h;
    if (!w || !h) return; // hidden window: keep the old drawing buffer
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer?.setSize(w, h);
    this.events.emit('resize', w, h);
  }

  /** Camera-relative position in scene units (km). */
  relKm(upos, out = new THREE.Vector3()) { return upos.subToKm(this.cam, out); }

  addModule(m) { this.modules.push(m); return m; }

  select(body) { this.selected = body || null; this.events.emit('select', this.selected); }

  /**
   * Register a post-processing stage. fn(inputColorNode, { scenePass, engine }) -> outputColorNode.
   * Lower order runs first. Must be called before engine.start().
   */
  addPostEffect(order, fn) { this.postEffects.push({ order, fn }); }

  buildPipeline() {
    const scenePass = pass(this.scene, this.camera);
    this.scenePass = scenePass;
    let node = scenePass.getTextureNode('output');
    for (const { fn } of this.postEffects.sort((a, b) => a.order - b.order)) node = fn(node, { scenePass, engine: this });
    this.bloomStrength = uniform(0.9);
    this.bloomNode = bloom(node, 0.9, 0.55, 0.32);
    this.bloomNode.strength = this.bloomStrength;
    const bloomOn = uniform(1);
    this.settings.on('bloom', v => bloomOn.value = v ? 1 : 0);
    const out = node.add(this.bloomNode.mul(bloomOn));
    this.pipeline = new THREE.RenderPipeline(this.renderer, vec4(out.rgb, float(1)));
  }

  start() {
    this.buildPipeline();
    this._last = performance.now();
    this.renderer.setAnimationLoop(() => this._frame());
  }

  makeCtx(dt, simDt) {
    const c = this.camera;
    const pixelAngle = (c.fov * Math.PI / 180) / this.height;
    return { engine: this, dt, simDt, jd: this.time.jd, camera: c, cam: this.cam, pixelAngle, width: this.width, height: this.height, frame: this.frame };
  }

  _frame() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this._last) / 1000); this._last = now;
    if (window.innerWidth !== this.width || window.innerHeight !== this.height) this.resize();
    if (!this.width || !this.height) return; // hidden / zero-size canvas
    const simDt = this.time.advance(dt);
    this.camera.updateMatrixWorld();
    const ctx = this.makeCtx(dt, simDt);
    this.ctx = ctx;
    for (const m of this.modules) { if (m.preUpdate) { try { m.preUpdate(ctx); } catch (e) { if (!m._perr) console.error(m.constructor?.name, e); m._perr = true; } } }
    for (const m of this.modules) { if (m.update) { try { m.update(ctx); } catch (e) { if (!m._err) console.error(m.constructor?.name, e); m._err = true; } } }
    this.camera.updateMatrixWorld();
    this.renderer.toneMappingExposure = this.settings.get('exposure');
    this.pipeline.render();
    for (const m of this.modules) m.postRender?.(ctx);
    this.frame++;
  }
}
