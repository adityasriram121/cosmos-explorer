// Cosmos Explorer UI entry point.
//   initUI(engine)            — build all UI, bind events/keys, register the per-frame module.
//   showLoading(text, frac)   — usable before initUI (also driven by engine.events 'loading').
//   hideLoading()
import '../style.css';
import { el, isTyping } from './dom.js';
import { showLoading, hideLoading, loadingState } from './loading.js';
import { mountToasts, toast } from './toast.js';
import { Hud } from './hud.js';
import { Search } from './search.js';
import { InfoPanel } from './infoPanel.js';
import { Toolbar, toggleOrbits } from './toolbar.js';
import { LabelManager } from './labels.js';
import { Reticle } from './reticle.js';
import { Help } from './help.js';
import { TouchControls } from './touch.js';

export { showLoading, hideLoading, toast };

let ui = null;

export function initUI(engine) {
  if (ui) return ui;
  const root = el('div.cx-ui', { id: 'cx-ui' });
  document.body.appendChild(root);
  document.body.classList.add('cx-body');

  const select = b => engine.select(b || null);
  const goTo = b => {
    if (!b) return;
    if (engine.selected !== b) engine.select(b);
    if (engine.nav?.goTo) engine.nav.goTo(b); else toast('Navigation unavailable');
  };

  // Layers (DOM order = stacking order)
  const labels = new LabelManager(engine, root, { onSelect: select, onGo: goTo });
  const overlay = el('div.cx-overlay'); root.appendChild(overlay);
  const reticle = new Reticle(engine, overlay);
  const hud = new Hud(engine, root);
  const search = new Search(engine, root, { choose: goTo, toast });
  const info = new InfoPanel(engine, root, { toast });
  const help = new Help(root);
  const toolbar = new Toolbar(engine, root, { openHelp: () => help.toggle(), toast });
  const touch = new TouchControls(engine, document.body);
  mountToasts(root);
  engine.events.on('toast', text => toast(text, { key: 'ctl', ms: 1600 }));

  // ── selection events
  const onSelect = b => { info.show(b); reticle.setBody(b); root.classList.toggle('has-sel', !!b); };
  engine.events.on('select', onSelect);
  if (engine.selected) onSelect(engine.selected);
  engine.events.on('goto:start', b => b && toast(`Flying to ${b.name}`, { key: 'nav', ms: 2200 }));
  engine.events.on('system:enter', b => b && toast(`Entering the ${b.name} system`, { key: 'sys', ms: 2600 }));

  // ── loading screen driven by events
  let introShown = false;
  const intro = () => {
    if (introShown) return; introShown = true;
    const tip = touch.visible
      ? '<b>Tap</b> to select · <b>Double-tap</b> to fly · <b>Pinch</b> to zoom · joystick to fly'
      : '<b>WASD</b> fly · <b>Drag</b> look · <b>Wheel</b> zoom · <b>Double-click</b> to fly there · <b>?</b> help';
    setTimeout(() => toast(tip, { html: true, ms: 7000, key: 'intro' }), 700);
  };
  engine.events.on('loading', (text, fraction) => {
    if (fraction != null && fraction >= 1) { hideLoading(); intro(); }
    else showLoading(text, fraction);
  });

  // ── canvas click picking
  const isCanvas = t => t && t.tagName === 'CANVAS' && (t === engine.renderer?.domElement || engine.container?.contains?.(t));
  let down = null, lastTap = null;
  addEventListener('pointerdown', e => {
    if (e.button !== 0 || !isCanvas(e.target)) { down = null; return; }
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
  }, true);
  addEventListener('pointerup', e => {
    const d = down; down = null;
    if (!d || e.button !== 0) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 5 || performance.now() - d.t >= 350) return;
    const ctx = engine.ctx, cv = engine.renderer?.domElement;
    if (!ctx || !engine.registry?.pick) return;
    const r = cv ? cv.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1, ny = -(((e.clientY - r.top) / r.height) * 2 - 1);
    let hit = null;
    try { hit = engine.registry.pick(ctx, nx, ny); } catch (err) { console.error('pick failed', err); }
    // double-tap (touch / pen): fly to what was tapped
    const now = performance.now();
    const dbl = e.pointerType !== 'mouse' && lastTap && now - lastTap.t < 360 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40;
    lastTap = dbl ? null : { t: now, x: e.clientX, y: e.clientY };
    if (dbl && (hit || engine.selected)) { goTo(hit || engine.selected); return; }
    if (hit) engine.select(hit);
    else if (engine.selected && e.pointerType === 'mouse') engine.select(null); // a stray tap shouldn't drop the selection
  }, true);
  addEventListener('dblclick', e => {
    if (!isCanvas(e.target) || !engine.selected) return;
    goTo(engine.selected);
  });

  // ── keyboard (UI-owned keys only; WASD/RF/QE/G/H/Space belong to navigation)
  addEventListener('keydown', e => {
    if (e.key === 'F1') { e.preventDefault(); help.toggle(); return; }
    if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const S = engine.settings;
    switch (k) {
      case 'l': case 'L': S.toggle('labels'); toast(`Labels ${S.get('labels') ? 'on' : 'off'}`, { key: 'set' }); break;
      case 'o': case 'O': toast(`Orbits ${toggleOrbits(engine) ? 'on' : 'off'}`, { key: 'set' }); break;
      case 'b': case 'B': S.toggle('bloom'); toast(`Bloom ${S.get('bloom') ? 'on' : 'off'}`, { key: 'set' }); break;
      case 't': case 'T': engine.time.paused = !engine.time.paused; toolbar.tick(true); toast(engine.time.paused ? 'Time paused' : 'Time running', { key: 'time' }); break;
      case 'z': case 'Z': if (engine.nav?.zoomOut) engine.nav.zoomOut(); break;
      case '/': e.preventDefault(); search.focus(); break;
      case '?': e.preventDefault(); help.toggle(); break;
      case 'Escape':
        if (help.isOpen) help.close();
        else if (root.querySelector('.pop.open')) toolbar.closePops();
        else if (engine.selected) engine.select(null);
        break;
      default: return;
    }
  });

  // ── per-frame module: text at ~10 Hz, labels/reticle every frame
  let last = 0, firstFrame = true;
  engine.addModule({
    update(ctx) {
      hud.frame(ctx.dt || 0);
      const now = performance.now();
      if (now - last >= 100) {
        last = now;
        hud.tick(); info.tick(); toolbar.tick();
      }
      if (firstFrame) {
        firstFrame = false;
        // Fail-safe: hide a loading screen nobody finished once rendering is running.
        if (!loadingState.visible) intro();
        else {
          const check = () => {
            if (!loadingState.visible) return intro();
            if (loadingState.fraction >= 0.999 || performance.now() - loadingState.lastUpdate > 4000) { hideLoading(); intro(); }
            else setTimeout(check, 500);
          };
          setTimeout(check, 500);
        }
      }
    },
    postRender(ctx) {
      try { labels.update(ctx); } catch (e) { if (!labels._err) console.error('labels', e); labels._err = true; }
      reticle.update(ctx);
    },
  });

  ui = { engine, root, hud, search, info, toolbar, labels, reticle, help, toast, showLoading, hideLoading };
  return ui;
}
