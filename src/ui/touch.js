// On-screen touch controls: a flight joystick (bottom-left) and rise / sink / boost / stop buttons (bottom-right).
// They write into engine.nav.virtual; gestures on the canvas itself (tap, drag, pinch) are handled by navigation + ui.js.

export class TouchControls {
  constructor(engine, parent) {
    this.engine = engine;
    const root = this.root = document.createElement('div');
    root.className = 'cx-touch';
    root.innerHTML = `
      <div class="tc-stick" aria-label="Flight joystick"><div class="tc-ring"></div><div class="tc-knob"></div><div class="tc-hint">FLY</div></div>
      <div class="tc-btns">
        <button class="tc-b" data-act="up" aria-label="Rise">▲</button>
        <button class="tc-b" data-act="down" aria-label="Sink">▼</button>
        <button class="tc-b tc-boost" data-act="boost" aria-label="Boost">⚡</button>
        <button class="tc-b" data-act="stop" aria-label="Stop">■</button>
      </div>`;
    parent.appendChild(root);
    // keep touches on the controls from reaching the canvas / page
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove', 'wheel', 'contextmenu', 'dblclick']) {
      root.addEventListener(ev, e => { if (e.target !== root) { e.stopPropagation(); if (ev !== 'pointerdown' && ev !== 'pointermove' && ev !== 'pointerup') e.preventDefault(); } }, { passive: false });
    }
    this._stick(root.querySelector('.tc-stick'));
    this._buttons(root.querySelector('.tc-btns'));

    const coarse = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && matchMedia('(hover: none)').matches;
    this.setVisible(coarse);
    engine.events.on('touch:used', () => this.setVisible(true));
  }

  setVisible(v) { this.visible = v; this.root.classList.toggle('show', v); document.body.classList.toggle('touch-ui', v); }

  get vi() { return this.engine.nav?.virtual || (this._dummy ||= { x: 0, y: 0, up: 0, boost: false }); }

  _stick(stick) {
    const knob = stick.querySelector('.tc-knob');
    let id = null, cx = 0, cy = 0;
    const R = 46;
    const set = (dx, dy) => {
      const d = Math.hypot(dx, dy), k = d > R ? R / d : 1;
      dx *= k; dy *= k;
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      // dead zone + gentle curve for fine control near the centre
      const shape = v => { const a = Math.abs(v); return a < 0.12 ? 0 : Math.sign(v) * Math.pow((a - 0.12) / 0.88, 1.4); };
      this.vi.x = shape(dx / R); this.vi.y = shape(-dy / R);
    };
    stick.addEventListener('pointerdown', e => {
      id = e.pointerId; try { stick.setPointerCapture(e.pointerId); } catch { /* synthetic */ } stick.classList.add("active");
      const r = stick.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      set(e.clientX - cx, e.clientY - cy);
    });
    stick.addEventListener('pointermove', e => { if (e.pointerId === id) set(e.clientX - cx, e.clientY - cy); });
    const release = e => { if (e.pointerId !== id) return; id = null; stick.classList.remove('active'); set(0, 0); };
    stick.addEventListener('pointerup', release);
    stick.addEventListener('pointercancel', release);
  }

  _buttons(box) {
    const hold = (btn, on, off) => {
      btn.addEventListener('pointerdown', e => { try { btn.setPointerCapture(e.pointerId); } catch { /* synthetic */ } btn.classList.add('pressed'); on(); });
      const up = () => { btn.classList.remove('pressed'); off(); };
      btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up);
    };
    for (const btn of box.querySelectorAll('[data-act]')) {
      const act = btn.dataset.act;
      if (act === 'up') hold(btn, () => this.vi.up = 1, () => this.vi.up = 0);
      if (act === 'down') hold(btn, () => this.vi.up = -1, () => this.vi.up = 0);
      if (act === 'boost') btn.addEventListener('pointerdown', () => {
        this.vi.boost = !this.vi.boost; btn.classList.toggle('on', this.vi.boost);
        this.engine.events.emit('toast', this.vi.boost ? 'Boost on (×12)' : 'Boost off');
      });
      if (act === 'stop') btn.addEventListener('pointerdown', () => {
        this.engine.nav?.stop?.(); this.vi.boost = false; box.querySelector('.tc-boost').classList.remove('on');
      });
    }
  }
}
