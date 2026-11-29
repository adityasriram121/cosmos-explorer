import { julianDateNow, jdToDate } from './frames.js';
/** Simulation clock. jd = Julian Date (TT ~ UTC for our purposes). scale = sim seconds per real second. */
export class SimTime {
  constructor() { this.jd = julianDateNow(); this.scale = 1; this.paused = false; }
  advance(realDt) { const simDt = this.paused ? 0 : realDt * this.scale; this.jd += simDt / 86400; return simDt; }
  setNow() { this.jd = julianDateNow(); }
  get date() { return jdToDate(this.jd); }
}
