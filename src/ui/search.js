// Search box (top-centre): live registry search, quick picks, keyboard navigation.
import { el, escapeHtml } from './dom.js';
import { kindInfo } from './kinds.js';
import { icon } from './icons.js';
import { normalizeName } from '../core/registry.js';

const QUICK = [
  { group: 'Solar System', items: [['Earth', 'planet', 'Home'], ['Moon', 'moon'], ['Mars', 'planet'], ['Jupiter', 'planet'], ['Saturn', 'planet'], ['Sun', 'star']] },
  { group: 'Stars', items: [['Proxima Centauri', 'star'], ['Sirius', 'star'], ['Betelgeuse', 'star'], ['Vega', 'star']] },
  { group: 'Deep sky', items: [['Orion Nebula', 'nebula'], ['Pleiades', 'cluster'], ['Sgr A*', 'black_hole'], ['M87*', 'black_hole']] },
  { group: 'Beyond', items: [['Milky Way', 'galaxy'], ['Andromeda Galaxy', 'galaxy'], ['Virgo Cluster', 'cluster'], ['Laniakea', 'supercluster']] },
];

export class Search {
  constructor(engine, parent, { choose, toast } = {}) {
    this.engine = engine; this.chooseCb = choose; this.toast = toast;
    this.input = el('input.sr-input', {
      type: 'text', placeholder: 'Search the universe…', spellcheck: false, autocomplete: 'off',
      'aria-label': 'Search', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'cx-sr-list',
    });
    this.clearBtn = el('button.sr-clear', { title: 'Clear', html: icon('close'), onclick: () => { this.input.value = ''; this.run(); this.input.focus(); } });
    this.list = el('div.sr-list', { id: 'cx-sr-list', role: 'listbox' });
    this.drop = el('div.sr-drop', null, this.list);
    this.root = el('div.cx-search.glass',
      el('div.sr-bar', el('span.sr-ico', { html: icon('search') }), this.input, this.clearBtn, el('kbd.sr-kbd', { text: '/' })),
      this.drop);
    parent.appendChild(this.root);
    this.results = []; this.active = -1; this.timer = 0; this.open = false;

    this.input.addEventListener('focus', () => { this.setOpen(true); this.run(); });
    this.input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== this.input) this.setOpen(false); }, 120));
    this.input.addEventListener('input', () => { this._stale = true; clearTimeout(this.timer); this.timer = setTimeout(() => this.run(), 45); this.root.classList.toggle('has-q', !!this.input.value); });
    this.input.addEventListener('keydown', e => this.onKey(e));
    this.list.addEventListener('pointerdown', e => e.preventDefault());   // keep focus while clicking
    this.list.addEventListener('click', e => {
      const it = e.target.closest('[data-i]'); if (!it) return;
      const r = this.results[+it.dataset.i]; if (r) this.choose(r);
    });
    this.list.addEventListener('pointermove', e => {
      const it = e.target.closest('[data-i]'); if (it && +it.dataset.i !== this.active) this.setActive(+it.dataset.i, false);
    });
  }

  focus() { this.input.focus(); this.input.select(); }
  setOpen(v) { this.open = v; this.root.classList.toggle('open', v); this.input.setAttribute('aria-expanded', String(v)); }

  onKey(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); this.setActive(Math.min(this.results.length - 1, this.active + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); this.setActive(Math.max(0, this.active - 1)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(this.timer); if (this._stale) this.run();
      const r = this.results[this.active >= 0 ? this.active : 0]; if (r) this.choose(r);
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      if (this.input.value) { this.input.value = ''; this.root.classList.remove('has-q'); this.run(); } else this.input.blur();
    }
    e.stopPropagation(); // never let navigation keys fire while typing
  }

  setActive(i, scroll = true) {
    const prev = this.list.querySelector('.active'); if (prev) prev.classList.remove('active');
    this.active = i;
    const n = this.list.querySelector(`[data-i="${i}"]`);
    if (n) { n.classList.add('active'); if (scroll) n.scrollIntoView({ block: 'nearest' }); }
  }

  /** Find the best registry result for a display name. */
  findByName(name) {
    const reg = this.engine.registry; if (!reg) return null;
    let res = []; try { res = reg.search(name, 8); } catch (e) { console.error(e); }
    const q = normalizeName(name);
    return res.find(r => normalizeName(r.name) === q) || res.find(r => normalizeName(r.name).startsWith(q)) || res[0] || null;
  }

  run() {
    this._stale = false;
    const q = this.input.value.trim();
    if (!q) return this.renderQuick();
    let res = [];
    try { res = this.engine.registry?.search(q, 30) || []; } catch (e) { console.error('search', e); }
    this.results = res;
    if (!res.length) { this.list.innerHTML = `<div class="sr-empty">No matches for “${escapeHtml(q)}”</div>`; this.active = -1; return; }
    const qn = q.toLowerCase();
    let html = '';
    res.forEach((r, i) => {
      const k = kindInfo(r.kind);
      const name = String(r.name || r.id);
      const ln = name.toLowerCase();
      let at = ln.startsWith(qn) ? 0 : ln.indexOf(' ' + qn);
      at = at > 0 ? at + 1 : at === 0 ? 0 : ln.indexOf(qn);
      const nameHtml = at >= 0 ? `${escapeHtml(name.slice(0, at))}<mark>${escapeHtml(name.slice(at, at + q.length))}</mark>${escapeHtml(name.slice(at + q.length))}` : escapeHtml(name);
      html += `<div class="sr-item" role="option" data-i="${i}" style="--c:${k.color}">
        <span class="sr-kico">${icon(k.icon)}</span>
        <span class="sr-main"><span class="sr-name">${nameHtml}</span>${r.subtitle ? `<span class="sr-subt">${escapeHtml(r.subtitle)}</span>` : ''}</span>
        <span class="sr-kind">${escapeHtml(k.label)}</span></div>`;
    });
    this.list.innerHTML = html;
    this.setActive(0, false);
    this.list.scrollTop = 0;
  }

  renderQuick() {
    const results = []; let html = '';
    for (const g of QUICK) {
      html += `<div class="sr-group"><div class="sr-gtitle">${g.group}</div><div class="sr-chips">`;
      for (const [name, kind, note] of g.items) {
        const r = this.findByName(name);
        const k = kindInfo(r?.kind || kind);
        const i = results.length;
        results.push(r ? { ...r } : { id: null, name, kind, missing: true });
        html += `<button class="sr-chip${r ? '' : ' missing'}" data-i="${i}" style="--c:${k.color}" title="${escapeHtml(r?.subtitle || k.label)}">
          <span class="sr-dot"></span>${escapeHtml(name)}${note ? `<em>${note}</em>` : ''}</button>`;
      }
      html += '</div></div>';
    }
    html += `<div class="sr-hint"><kbd>↑</kbd><kbd>↓</kbd> navigate · <kbd>Enter</kbd> fly · <kbd>Esc</kbd> close</div>`;
    this.results = results; this.active = -1;
    this.list.innerHTML = html;
  }

  async choose(r) {
    if (r.missing || !r.resolve) {
      const found = this.findByName(r.name);
      if (!found) { this.toast?.(`${r.name} isn't in the catalogue yet`); return; }
      r = found;
    }
    this.input.value = ''; this.root.classList.remove('has-q');
    this.input.blur(); this.setOpen(false);
    try {
      const body = await r.resolve();
      if (!body) { this.toast?.(`Couldn't locate ${r.name}`); return; }
      this.chooseCb?.(body);
    } catch (e) { console.error('resolve failed', e); this.toast?.(`Couldn't locate ${r.name}`); }
  }
}
