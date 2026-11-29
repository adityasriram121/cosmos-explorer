export class Emitter {
  constructor() { this._h = new Map(); }
  on(ev, fn) { if (!this._h.has(ev)) this._h.set(ev, new Set()); this._h.get(ev).add(fn); return () => this.off(ev, fn); }
  off(ev, fn) { this._h.get(ev)?.delete(fn); }
  emit(ev, ...args) { const s = this._h.get(ev); if (s) for (const fn of [...s]) { try { fn(...args); } catch (e) { console.error(`[event ${ev}]`, e); } } }
}

/** Observable settings store. settings.on(key, fn(value)) ; emits 'change' (key, value) too. */
export class Settings extends Emitter {
  constructor(defaults) { super(); this._v = { ...defaults }; }
  get(k) { return this._v[k]; }
  set(k, v) { if (this._v[k] === v) return; this._v[k] = v; this.emit(k, v); this.emit('change', k, v); }
  toggle(k) { this.set(k, !this._v[k]); }
  all() { return { ...this._v }; }
}
