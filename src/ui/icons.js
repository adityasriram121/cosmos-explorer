// Inline SVG icons (stroke = currentColor). 24×24 viewBox.
const P = {
  star: '<path d="M12 2.5l2.2 7.3 7.3 2.2-7.3 2.2L12 21.5l-2.2-7.3L2.5 12l7.3-2.2z" fill="currentColor" stroke="none"/>',
  planet: '<circle cx="12" cy="12" r="5.2"/><path d="M3.2 15.4c-1-1.7 2.6-4.6 8-6.5s10.1-2 11 -.3c.6 1-.6 2.6-3 4.1"/>',
  moon: '<path d="M15.5 3.6A8.6 8.6 0 1 0 20.4 15a7 7 0 0 1-4.9-11.4z"/>',
  rock: '<path d="M7 5l6-1.5 5.5 4 1 6.5-4 5-7 .5L4 14.5 4.5 8z"/>',
  comet: '<circle cx="16.5" cy="7.5" r="3"/><path d="M14.3 9.7L4 20M13.2 7.2L6 11.5M16.8 10.8L12.5 18"/>',
  galaxy: '<path d="M12 12c0-2.2 2.6-3.2 4.5-2 2.6 1.6 2 5.6-.8 7-3.9 2-8.6-.8-8.9-5.2C6.5 6.6 11 3.2 15.8 4.2"/><path d="M12 12c0 2.2-2.6 3.2-4.5 2-2.6-1.6-2-5.6.8-7"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  hole: '<circle cx="12" cy="12" r="3.2" fill="currentColor"/><ellipse cx="12" cy="12" rx="9.5" ry="3.4"/>',
  pulsar: '<circle cx="12" cy="12" r="2.4" fill="currentColor"/><path d="M12 2.5v6M12 15.5v6M5.5 7.5l3 2M15.5 14.5l3 2"/>',
  nebula: '<path d="M7 18.5a4 4 0 0 1-.6-7.9 5.6 5.6 0 0 1 10.8-1.3 4.6 4.6 0 0 1 .3 9.2z"/>',
  cluster: '<circle cx="8" cy="9" r="2" fill="currentColor"/><circle cx="16" cy="8" r="1.6" fill="currentColor"/><circle cx="12" cy="15.5" r="2.2" fill="currentColor"/><circle cx="17.5" cy="16" r="1.1" fill="currentColor"/><circle cx="6.5" cy="16.5" r="1" fill="currentColor"/>',
  web: '<path d="M4 6l7 3 8-4M11 9l2 7-8 3M13 16l6 2M19 5l-1 6-5 5M4 6l1 13"/><circle cx="11" cy="9" r="1.3" fill="currentColor"/><circle cx="13" cy="16" r="1.3" fill="currentColor"/>',
  ring: '<circle cx="12" cy="12" r="7"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  home: '<path d="M3.5 11L12 4l8.5 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5.5h4V20"/>',
  zoomOut: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8.5" stroke-dasharray="2.5 2.5"/><path d="M12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2"/>',
  layers: '<path d="M12 3.5l9 5-9 5-9-5z"/><path d="M3 12.5l9 5 9-5"/><path d="M3 16.5l9 5 9-5" opacity=".55"/>',
  ladder: '<path d="M4 20h4v-4h4v-4h4V8h4V4"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5.5v13M16 5.5v13" stroke-width="3"/>',
  faster: '<path d="M5 6.5v11l7-5.5zM12.5 6.5v11l7-5.5z" fill="currentColor" stroke="none"/>',
  slower: '<path d="M19 6.5v11L12 12zM11.5 6.5v11L4.5 12z" fill="currentColor" stroke="none"/>',
  reverse: '<path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5"/>',
  now: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.4 9.4a2.7 2.7 0 1 1 3.7 2.5c-.7.3-1.1 1-1.1 1.7v.6"/><circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  goto: '<path d="M5 19L19 5M9 5h10v10"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  labels: '<path d="M4 6.5h10l5 5.5-5 5.5H4z"/><circle cx="8" cy="12" r="1.2" fill="currentColor"/>',
  orbits: '<ellipse cx="12" cy="12" rx="9.5" ry="5" transform="rotate(-20 12 12)"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="20" cy="9" r="1.4" fill="currentColor"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5"/>',
};

export function icon(name, cls = '') {
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.ring}</svg>`;
}
