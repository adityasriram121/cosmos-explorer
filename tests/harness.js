// Minimal test harness for module test pages: engine + simple fly camera.
// Usage: const { engine } = await createHarness({ startLy: [0,0,0], startKm: [0,0,3e8] }); engine.addModule(...); engine.start();
import * as THREE from 'three/webgpu';
import { Engine } from '../src/core/engine.js';

export async function createHarness({ startLy = [0, 0, 0], startKm = [0, 0, 1e8], lookAtKm = null, speedKmS = 1e6 } = {}) {
  document.body.style.margin = '0'; document.body.style.background = '#000'; document.body.style.overflow = 'hidden';
  const container = document.createElement('div'); document.body.appendChild(container);
  const engine = new Engine(container);
  await engine.init();
  engine.cam.ly.set(...startLy); engine.cam.km.set(...startKm);

  const hud = document.createElement('div');
  Object.assign(hud.style, { position: 'fixed', left: '8px', top: '8px', color: '#9cf', font: '12px monospace', pointerEvents: 'none', whiteSpace: 'pre', zIndex: 10 });
  document.body.appendChild(hud);

  const keys = new Set(); let speed = speedKmS;
  addEventListener('keydown', e => keys.add(e.code)); addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('wheel', e => { speed *= e.deltaY < 0 ? 1.25 : 0.8; });
  let drag = null; const canvas = engine.renderer.domElement;
  canvas.addEventListener('pointerdown', e => drag = { x: e.clientX, y: e.clientY });
  addEventListener('pointerup', () => drag = null);
  addEventListener('pointermove', e => {
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY };
    const q = engine.camera.quaternion;
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -dx * 0.003));
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -dy * 0.003));
  });
  if (lookAtKm) engine.camera.lookAt(new THREE.Vector3(...lookAtKm).sub(new THREE.Vector3(...startKm)));

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
  engine.addModule({
    update(ctx) {
      const c = engine.camera; c.getWorldDirection(fwd); right.set(1, 0, 0).applyQuaternion(c.quaternion); up.set(0, 1, 0).applyQuaternion(c.quaternion);
      const s = speed * ctx.dt * (keys.has('ShiftLeft') ? 10 : 1);
      if (keys.has('KeyW')) engine.cam.addScaledKm(fwd, s); if (keys.has('KeyS')) engine.cam.addScaledKm(fwd, -s);
      if (keys.has('KeyD')) engine.cam.addScaledKm(right, s); if (keys.has('KeyA')) engine.cam.addScaledKm(right, -s);
      if (keys.has('KeyR')) engine.cam.addScaledKm(up, s); if (keys.has('KeyF')) engine.cam.addScaledKm(up, -s);
      if (ctx.frame % 10 === 0) hud.textContent = `${engine.backend}  speed ${speed.toExponential(2)} km/s  (wheel)\ncam ly ${engine.cam.ly.toArray().map(v => v.toFixed(3))}\ncam km ${engine.cam.km.toArray().map(v => v.toExponential(3))}\nfps ${(1 / Math.max(ctx.dt, 1e-3)).toFixed(0)}`;
    },
  });
  return { engine, setSpeed: v => speed = v };
}
