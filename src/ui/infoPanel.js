// Info panel (right): details for engine.selected, live distance, Wikipedia summary.
import { Vector3 } from 'three/webgpu';
import { el, setText, escapeHtml } from './dom.js';
import { kindInfo } from './kinds.js';
import { icon } from './icons.js';
import { formatDistance, sig } from './format.js';
import { C_KMS, R_SUN_KM } from '../core/frames.js';

const wikiCache = new Map(); // title -> Promise<summary|null>

function wikiTitle(w) {
  if (!w) return null;
  const s = String(w);
  if (/^https?:/i.test(s)) {
    const m = s.match(/wikipedia\.org\/wiki\/([^?#]+)/i);
    return m ? decodeURIComponent(m[1]).replace(/_/g, ' ') : null;
  }
  return s;
}
function wikiPageUrl(title) { return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`; }

export function fetchWikiSummary(title) {
  if (wikiCache.has(title)) return wikiCache.get(title);
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
  const p = fetch(url, { headers: { Accept: 'application/json' } })
    .then(r => (r.ok ? r.json() : null))
    .then(j => (j && (j.extract || j.thumbnail) ? j : null))
    .catch(() => null);
  p.then(v => { if (!v) setTimeout(() => wikiCache.delete(title), 30000); }); // allow a retry later
  wikiCache.set(title, p);
  return p;
}

function lightTime(km) {
  const s = km / C_KMS;
  if (!isFinite(s) || s < 0) return '';
  if (s < 1) return `${sig(s * 1000)} light-ms`;
  if (s < 60) return `${sig(s)} light-seconds`;
  if (s < 3600) return `${sig(s / 60)} light-minutes`;
  if (s < 86400 * 2) return `${sig(s / 3600)} light-hours`;
  if (s < 86400 * 365.25) return `${sig(s / 86400)} light-days`;
  return '';
}

function derivedFacts(b) {
  const f = [];
  const st = b.star;
  if (st) {
    if (st.spect) f.push(['Spectral type', st.spect]);
    if (st.teffK) f.push(['Temperature', `${Math.round(st.teffK).toLocaleString('en-US')} K`]);
    if (st.radiusSun) f.push(['Radius', `${sig(st.radiusSun)} R☉`]);
    if (st.massSun) f.push(['Mass', `${sig(st.massSun)} M☉`]);
    if (st.lumSun) f.push(['Luminosity', `${sig(st.lumSun)} L☉`]);
    if (st.absMag != null && isFinite(st.absMag)) f.push(['Absolute magnitude', sig(st.absMag)]);
    if (st.exoplanets) f.push(['Known planets', String(Array.isArray(st.exoplanets) ? st.exoplanets.length : st.exoplanets)]);
  } else if (b.radiusKm) {
    const r = b.radiusKm;
    f.push(['Radius', r > R_SUN_KM * 50 ? formatDistance(r) : `${sig(r)} km`]);
  }
  return f;
}

export class InfoPanel {
  constructor(engine, parent, { toast } = {}) {
    this.engine = engine; this.toast = toast;
    this.kind = el('span.ip-kind');
    this.tag = el('span.ip-tag');
    this.name = el('h2.ip-name');
    this.sub = el('div.ip-sub');
    this.dist = el('span.ip-dist-v'); this.lt = el('span.ip-dist-lt');
    this.desc = el('p.ip-desc');
    this.facts = el('div.ip-facts');
    this.wiki = el('div.ip-wiki');
    this.collapseBtn = el('button.ib.ip-collapse', { title: 'Collapse', 'aria-label': 'Collapse panel', html: icon('chevron'), onclick: () => this.root.classList.toggle('collapsed') });
    this.gotoBtn = el('button.btn.primary', { html: `${icon('goto')}<span>Go to</span>`, onclick: () => this.body && this.goTo(this.body) });
    this.lookBtn = el('button.btn', { html: `${icon('eye')}<span>Look at</span>`, onclick: () => this.body && this.engine.nav?.lookAt?.(this.body) });
    this.root = el('aside.cx-info.glass', { 'aria-label': 'Object information' },
      el('div.ip-head',
        el('div.ip-badges', this.kind, this.tag),
        el('div.ip-hbtns', this.collapseBtn, el('button.ib', { title: 'Close (Esc)', 'aria-label': 'Close', html: icon('close'), onclick: () => engine.select(null) }))),
      this.name, this.sub,
      el('div.ip-dist', el('span.ip-dist-l', { text: 'Distance' }), this.dist, this.lt),
      el('div.ip-actions', this.gotoBtn, this.lookBtn),
      el('div.ip-scroll', this.desc, this.facts, this.wiki),
    );
    parent.appendChild(this.root);
    this.body = null; this.rel = new Vector3();
  }

  goTo(b) {
    if (!this.engine.nav?.goTo) { this.toast?.('Navigation unavailable'); return; }
    this.engine.nav.goTo(b);
  }

  show(b) {
    this.body = b || null;
    this.root.classList.toggle('on', !!b);
    if (!b) return;
    const k = kindInfo(b.kind);
    this.root.style.setProperty('--c', k.color);
    this.kind.innerHTML = `${icon(k.icon)}<span>${escapeHtml(k.label)}</span>`;
    const real = b.real !== false;
    this.tag.className = 'ip-tag ' + (real ? 'real' : 'proc');
    this.tag.textContent = real ? 'Documented' : 'Procedurally generated';
    setText(this.name, b.name || b.id || 'Unnamed');
    // subtitle: parent / spectral class / data.subtitle
    const parent = b.parentId ? this.engine.registry?.get(b.parentId) : null;
    const subParts = [];
    if (b.data?.subtitle) subParts.push(b.data.subtitle);
    else if (parent) subParts.push(`${b.kind === 'moon' ? 'Moon' : 'Orbits'} ${b.kind === 'moon' ? 'of ' : ''}${parent.name}`);
    if (b.star?.spect && !subParts.some(s => s.includes(b.star.spect))) subParts.push(`${b.star.spect}-type`);
    setText(this.sub, subParts.join(' · '));
    this.sub.style.display = subParts.length ? '' : 'none';

    this.desc.textContent = b.description || (real ? '' : 'A procedurally generated object — not a documented astronomical body. Its properties are synthesised from physically motivated models.');
    this.desc.style.display = this.desc.textContent ? '' : 'none';

    const facts = (b.facts && b.facts.length) ? b.facts : derivedFacts(b);
    this.facts.innerHTML = facts.length
      ? `<table>${facts.map(([l, v]) => `<tr><th>${escapeHtml(l)}</th><td>${escapeHtml(v)}</td></tr>`).join('')}</table>`
      : '';
    this.facts.style.display = facts.length ? '' : 'none';

    this.renderWiki(b);
    this.root.querySelector('.ip-scroll').scrollTop = 0;
    this.lastDist = -1;
    this.tick();
  }

  renderWiki(b) {
    const w = this.wiki; w.innerHTML = '';
    if (b.real === false) { w.style.display = 'none'; return; }
    w.style.display = '';
    const title = wikiTitle(b.wiki);
    if (!b.wiki) {
      const href = `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(b.name || '')}`;
      w.innerHTML = `<a class="wk-link" href="${href}" target="_blank" rel="noopener noreferrer">${icon('search')}Search Wikipedia</a>`;
      return;
    }
    if (!title) { // non-Wikipedia URL
      w.innerHTML = `<a class="wk-link" href="${escapeHtml(b.wiki)}" target="_blank" rel="noopener noreferrer">More information ${icon('external')}</a>`;
      return;
    }
    const page = wikiPageUrl(title);
    w.innerHTML = `<div class="wk-card loading"><div class="wk-head"><span class="wk-w">W</span><span>From Wikipedia</span></div>
      <div class="wk-sk"><i></i><i></i><i></i></div></div>
      <a class="wk-link" href="${page}" target="_blank" rel="noopener noreferrer">Open Wikipedia ${icon('external')}</a>`;
    const card = w.querySelector('.wk-card');
    fetchWikiSummary(title).then(data => {
      if (this.body !== b) return;
      card.classList.remove('loading');
      if (!data) { card.innerHTML = `<div class="wk-head"><span class="wk-w">W</span><span>From Wikipedia</span></div><div class="wk-err">Summary unavailable right now — open the article instead.</div>`; return; }
      const thumb = data.thumbnail?.source;
      card.innerHTML = `<div class="wk-head"><span class="wk-w">W</span><span>From Wikipedia</span></div>
        ${thumb ? `<img class="wk-img" src="${escapeHtml(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
        <p class="wk-ext">${escapeHtml(data.extract || '')}</p>`;
      const img = card.querySelector('img'); if (img) img.onerror = () => img.remove();
      const href = data.content_urls?.desktop?.page; if (href) w.querySelector('.wk-link').href = href;
    });
  }

  /** ~10 Hz: live distance. */
  tick() {
    const b = this.body; if (!b || !b.upos) return;
    const d = Math.max(0, this.engine.relKm(b.upos, this.rel).length() - (b.radiusKm || 0));
    setText(this.dist, formatDistance(d));
    setText(this.lt, lightTime(d));
  }
}
