// Transient toasts (bottom-centre, above the toolbar).
import { el } from './dom.js';

let host = null;
export function mountToasts(parent) { host = el('div.cx-toasts', { 'aria-live': 'polite' }); parent.appendChild(host); }

/** toast(text, { ms, html, key }) — same key replaces the previous toast of that key. */
export function toast(text, { ms = 1800, html = false, key = null } = {}) {
  if (!host) return;
  if (key) for (const n of host.children) if (n.dataset.key === key) { n.remove(); break; }
  const n = el('div.cx-toast', key ? { dataset: { key } } : null);
  if (html) n.innerHTML = text; else n.textContent = text;
  host.appendChild(n);
  requestAnimationFrame(() => n.classList.add('in'));
  setTimeout(() => { n.classList.remove('in'); n.classList.add('out'); setTimeout(() => n.remove(), 450); }, ms);
  while (host.children.length > 3) host.firstChild.remove();
}
