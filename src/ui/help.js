// Help overlay: controls reference.
import { el } from './dom.js';
import { icon } from './icons.js';

const SECTIONS = [
  ['Flight', [
    [['W', 'A', 'S', 'D'], 'Move forward / left / back / right'],
    [['R', 'F'], 'Move up / down'],
    [['Q', 'E'], 'Roll'],
    [['Shift'], 'Boost ×12 (hold)'],
    [['C'], 'Slow / precise (hold)'],
    [['Space'], 'Stop'],
    [['Drag'], 'Look around'],
    [['Right-drag'], 'Orbit the focused object'],
    [['← ↑ ↓ →'], 'Look with the keyboard'],
    [['V'], 'Mouse-look mode (Esc exits)'],
  ]],
  ['Explore', [
    [['Click'], 'Select object'],
    [['Double-click'], 'Fly to object'],
    [['Wheel', '+', '−'], 'Zoom toward / away from it'],
    [['Shift+Wheel'], 'Change flight speed'],
    [['G'], 'Go to selected'],
    [['H'], 'Home (Earth)'],
    [['Z'], 'Zoom out one scale level'],
    [['/'], 'Search'],
    [['Esc'], 'Deselect / close'],
  ]],
  ['Touch', [
    [['Tap'], 'Select object'],
    [['Double-tap'], 'Fly to object'],
    [['Drag'], 'Orbit focused object / look'],
    [['Pinch'], 'Zoom'],
    [['Two-finger drag'], 'Look around'],
    [['Joystick'], 'Fly (bottom-left)'],
    [['▲ ▼ ⚡'], 'Rise, sink, boost'],
  ]],
  ['View & time', [
    [['L'], 'Toggle labels'],
    [['O'], 'Toggle orbits'],
    [['B'], 'Toggle bloom'],
    [['T'], 'Pause / resume time'],
    [['?', 'F1'], 'This help'],
  ]],
];

export class Help {
  constructor(parent) {
    const cols = SECTIONS.map(([title, rows]) => el('div.hp-col',
      el('div.hp-sec', { text: title }),
      ...rows.map(([keys, what]) => el('div.hp-row',
        el('span.hp-keys', null, ...keys.map(k => el('kbd', { text: k }))),
        el('span.hp-what', { text: what }))),
    ));
    this.card = el('div.hp-card.glass', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Controls' },
      el('div.hp-head',
        el('div', null, el('div.hp-title', { text: 'Controls' }), el('div.hp-subtitle', { text: 'Fly anywhere from the surface of Earth to the edge of Laniakea.' })),
        el('button.ib', { title: 'Close (Esc)', 'aria-label': 'Close help', html: icon('close'), onclick: () => this.close() })),
      el('div.hp-cols', ...cols),
      el('div.hp-foot', { html: 'Prefer the wheel to set speed? Change it under <b>Layers → Controls</b>. Distances are to scale. Objects tagged <b>Documented</b> come from real catalogues; everything else is procedurally generated.' }));
    this.root = el('div.cx-help', { onclick: e => { if (e.target === this.root) this.close(); } }, this.card);
    parent.appendChild(this.root);
    this.isOpen = false;
  }
  open() { this.isOpen = true; this.root.classList.add('open'); }
  close() { this.isOpen = false; this.root.classList.remove('open'); }
  toggle() { this.isOpen ? this.close() : this.open(); }
}
