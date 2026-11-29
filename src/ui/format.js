// Adaptive unit formatting for speeds, distances, dates.
import { KM_PER_AU, KM_PER_LY, C_KMS } from '../core/frames.js';

/** Number with ~3 significant figures; thousands separators for big integers. */
export function sig(v, digits = 3) {
  if (!isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a >= 1e15) return v.toExponential(2).replace('e+', 'e');
  if (a >= 10 ** digits) return Math.round(v).toLocaleString('en-US');
  const dec = Math.max(0, digits - 1 - Math.floor(Math.log10(a)));
  return v.toFixed(Math.min(dec, 6));
}

/** Distance in km → "384,400 km" / "5.20 AU" / "4.24 ly" / "2.54 Mly". */
export function formatDistance(km) {
  if (km == null || !isFinite(km)) return '—';
  if (km < 0) return 'surface';
  if (km < 1) return `${sig(km * 1000)} m`;
  if (km < 1e7) return `${sig(km)} km`;
  const au = km / KM_PER_AU;
  if (au < 5000) return `${sig(au)} AU`;
  const ly = km / KM_PER_LY;
  if (ly < 1e4) return `${sig(ly)} ly`;
  if (ly < 1e6) return `${sig(ly / 1e3)} kly`;
  if (ly < 1e9) return `${sig(ly / 1e6)} Mly`;
  return `${sig(ly / 1e9)} Gly`;
}

/** Speed in km/s → m/s, km/s, ×c, AU/s, ly/s, kly/s, Mly/s. */
export function formatSpeed(kms) {
  if (kms == null || !isFinite(kms)) return '—';
  const v = Math.abs(kms);
  if (v < 1e-6) return '0 m/s';
  if (v < 1) return `${sig(v * 1000)} m/s`;
  if (v < 1e4) return `${sig(v)} km/s`;
  if (v < KM_PER_AU) return `${sig(v / C_KMS)} × c`;
  const au = v / KM_PER_AU;
  if (au < 1e4) return `${sig(au)} AU/s`;
  const ly = v / KM_PER_LY;
  if (ly < 1e3) return `${sig(ly)} ly/s`;
  if (ly < 1e6) return `${sig(ly / 1e3)} kly/s`;
  return `${sig(ly / 1e6)} Mly/s`;
}

const pad = n => String(n).padStart(2, '0');
/** Date → { date: '2026-11-27', time: '21:58:03' } in UTC. Handles years outside 0..9999. */
export function formatUTC(d) {
  if (!(d instanceof Date) || isNaN(d)) return { date: '—', time: '' };
  const y = d.getUTCFullYear();
  const ys = y < 0 ? `${-y + 1} BCE` : (y > 9999 ? String(y) : String(y).padStart(4, '0'));
  return {
    date: `${ys}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`,
  };
}

/** Time-scale (sim s / real s) → human label. */
export function formatRate(scale, paused) {
  if (paused) return 'Paused';
  const a = Math.abs(scale), sign = scale < 0 ? '−' : '';
  const units = [[31557600, 'yr'], [2629800, 'month'], [86400, 'day'], [3600, 'h'], [60, 'min'], [1, 's']];
  if (a === 1) return scale < 0 ? 'Reverse real-time' : 'Real-time';
  if (a === 0) return 'Stopped';
  for (const [s, u] of units) {
    if (a >= s * 0.999) { const n = a / s; return `${sign}${sig(n, 2).replace(/\.0+$/, '')} ${u}/s`; }
  }
  return `${sign}${sig(a, 2)}×`;
}
