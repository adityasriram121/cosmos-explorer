// Loading screen: usable before initUI(). showLoading(text, fraction) / hideLoading().
import { el, setText } from './dom.js';

let root = null, bar = null, label = null, pct = null, hideTimer = 0;
export const loadingState = { visible: false, fraction: 0, lastUpdate: 0 };

function starShadows(n, spread) {
  // A single element's box-shadows make a cheap static star field.
  const out = [];
  for (let i = 0; i < n; i++) {
    const x = (Math.random() * 100).toFixed(2), y = (Math.random() * 100).toFixed(2);
    const a = (0.25 + Math.random() * 0.75).toFixed(2);
    const hue = Math.random() < 0.2 ? '255,214,170' : (Math.random() < 0.3 ? '180,205,255' : '255,255,255');
    out.push(`${x}vw ${y}vh 0 ${Math.random() < 0.08 ? spread : 0}px rgba(${hue},${a})`);
  }
  return out.join(',');
}

function build() {
  if (root) return;
  const stars1 = el('div.ld-stars'); stars1.style.boxShadow = starShadows(260, 0.6);
  const stars2 = el('div.ld-stars.ld-stars2'); stars2.style.boxShadow = starShadows(60, 1);
  bar = el('div.ld-bar-fill');
  label = el('div.ld-text', { text: 'Initialising…' });
  pct = el('span.ld-pct', { text: '0%' });
  root = el('div.cx-loading', { role: 'status', 'aria-live': 'polite' },
    stars1, stars2,
    el('div.ld-glow'),
    el('div.ld-center',
      el('div.ld-brand', el('span.ld-title', { text: 'COSMOS' }), el('span.ld-sub', { text: 'EXPLORER' })),
      el('div.ld-bar', bar),
      el('div.ld-row', label, pct),
    ),
  );
  document.body.appendChild(root);
}

export function showLoading(text, fraction) {
  if (!document.body) { addEventListener('DOMContentLoaded', () => showLoading(text, fraction), { once: true }); return; }
  build();
  clearTimeout(hideTimer);
  root.classList.remove('done', 'gone');
  loadingState.visible = true;
  loadingState.lastUpdate = performance.now();
  if (text != null) setText(label, String(text));
  if (fraction != null && isFinite(fraction)) {
    const f = Math.max(0, Math.min(1, fraction));
    loadingState.fraction = f;
    bar.style.transform = `scaleX(${f})`;
    setText(pct, `${Math.round(f * 100)}%`);
  }
}

export function hideLoading() {
  loadingState.visible = false;
  if (!root) return;
  bar.style.transform = 'scaleX(1)';
  setText(pct, '100%');
  root.classList.add('done');
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => root && root.classList.add('gone'), 1100);
}
