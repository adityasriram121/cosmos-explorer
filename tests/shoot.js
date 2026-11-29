// Dev helper for automated visual checks even when the window is hidden.
// In the console: const s = await import('/tests/shoot.js'); await s.visit('saturn', 'saturn');
const e = window.cosmos;
const nf = e.renderer._nodes?.nodeFrame;
let rt = null;

export async function step(n) { for (let i = 0; i < n; i++) { nf?.update(); e._frame(); await new Promise(r => setTimeout(r, 12)); } }

export async function shot(name, frames = 30) {
  await step(frames);
  const W = e.renderer.domElement.width, H = e.renderer.domElement.height;
  if (!rt || rt.width !== W || rt.height !== H) { rt = new (e.scenePass.renderTarget.constructor)(W, H); rt.texture.colorSpace = 'srgb'; }
  nf?.update(); e.renderer.setRenderTarget(rt); e._frame(); e.renderer.setRenderTarget(null);
  const px = await e.renderer.readRenderTargetPixelsAsync(rt, 0, 0, W, H);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const img = new ImageData(W, H); img.data.set(px.subarray(0, W * H * 4));
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  c.getContext('2d').putImageData(img, 0, 0);
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return name;
}

async function waitAutopilot() { const t0 = performance.now(); while (e.nav.autopilot && performance.now() - t0 < 20000) await step(1); }

export async function visit(q, name, frames = 40) {
  const r = e.registry.search(q, 3)[0]; if (!r) return 'not found: ' + q;
  const b = await r.resolve(); e.nav.goTo(b, { duration: 1.0 }); await waitAutopilot();
  await shot(name, frames); return b.name;
}

export async function zoom(id, frames = 40) {
  e.nav.zoomTo(id); if (e.nav.autopilot) e.nav.autopilot.duration = 1; await waitAutopilot();
  await shot('z_' + id, frames); return id;
}
