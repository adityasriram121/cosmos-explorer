// Resolve a site-absolute asset path ("/data/x") against the deploy base (e.g. "/cosmos-explorer/" on GitHub Pages).
const BASE = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/';
export function asset(p) {
  if (!p || /^(https?:|data:|blob:)/.test(p)) return p;
  return BASE.replace(/\/$/, '') + '/' + p.replace(/^\//, '');
}
