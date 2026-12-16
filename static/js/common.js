// Shared by the private app and the public (shared) library page.

const ICONS = {
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>',
  film: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 7.5h4M3 12h18M3 16.5h4M17 7.5h4M17 16.5h4"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 6.5a5.5 5.5 0 0 0-5.5 5.5"/>',
  tv: '<rect x="2.5" y="7" width="19" height="13" rx="2"/><path d="m16.5 2.5-4.5 4.5-4.5-4.5"/>',
  gamepad: '<path d="M6 11h4M8 9v4"/><circle cx="15" cy="12" r=".9" fill="currentColor"/><circle cx="18" cy="10" r=".9" fill="currentColor"/><path d="M17.3 5H6.7a4 4 0 0 0-3.96 3.46l-.74 5.5A3 3 0 0 0 7 16.5L9 15h6l2 1.5a3 3 0 0 0 5-2.54l-.74-5.5A4 4 0 0 0 17.3 5z"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13.5 8v8M17 8v8"/>',
  camera: '<path d="M14.5 4h-5L7.5 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3.5z"/><circle cx="12" cy="13" r="3.5"/>',
  chart: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-9"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  settings: '<path d="M4 6h9M19 6h1M4 12h3M13 12h7M4 18h11M21 18h-1"/><circle cx="16" cy="6" r="2.5"/><circle cx="10" cy="12" r="2.5"/><circle cx="17.5" cy="18" r="2.5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  library: '<path d="m16 6 4 14M12 6v14M8 8v12M4 4v16"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
  backspace: '<path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z"/><path d="m17 9-6 6M11 9l6 6"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M10 13h4M7 16h10"/>',
};

export const icon = (name, cls = '') =>
  `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

// Key order = chart order (colors validated for neighbours); TAB_ORDER is the order shown in tabs and menus.
export const TYPES = {
  book: { label: 'Livre', plural: 'Livres', icon: 'book', creator: 'Auteur(s)', publisher: 'Éditeur', format: 'Broché, Poche, BD…', extra: ['pages'], done: 'Lu', dones: 'lus', unit: 'tome' },
  boardgame: { label: 'Jeu de société', plural: 'Jeux de société', icon: 'dice', creator: 'Auteur(s)', publisher: 'Éditeur', format: 'Jeu de base, Extension…', extra: ['players', 'playtime'], done: 'Joué', dones: 'joués', unit: 'extension' },
  // Films are grouped in sagas (Mad Max, Alien…), ordered by year: no volume number.
  movie: { label: 'Film', plural: 'Films', icon: 'film', creator: 'Réalisation', publisher: 'Studio', format: 'DVD, Blu-ray, 4K…', extra: ['runtime'], done: 'Vu', dones: 'vus', unit: 'volet', disc: true, series: 'Saga', seriesHint: 'Ex. Mad Max', volumes: false },
  tv: { label: 'Série TV', plural: 'Séries TV', icon: 'tv', creator: 'Création', publisher: 'Studio', format: 'DVD, Blu-ray, 4K…', extra: [], done: 'Vu', dones: 'vues', unit: 'saison', disc: true },
  music: { label: 'CD', plural: 'CD', icon: 'disc', creator: 'Artiste', publisher: 'Label', format: 'CD, Vinyle…', extra: ['runtime'], done: 'Écouté', dones: 'écoutés', unit: 'volume' },
  videogame: { label: 'Jeu vidéo', plural: 'Jeux vidéo', icon: 'gamepad', creator: 'Développeur', publisher: 'Éditeur', format: 'Plateforme : PS5, Switch…', extra: ['players'], done: 'Terminé', dones: 'terminés', unit: 'épisode' },
  other: { label: 'Autre', plural: 'Autres', icon: 'box', creator: 'Créateur', publisher: 'Marque', format: 'Format', extra: [], done: 'Fait', dones: 'faits', unit: 'volume' },
};
export const typeOf = (t) => TYPES[t] || TYPES.other;
export const seriesLabel = (t) => typeOf(t).series || 'Série';
export const TAB_ORDER = ['music', 'movie', 'tv', 'videogame', 'boardgame', 'book', 'other'];
export const typeEntries = () => TAB_ORDER.map((k) => [k, TYPES[k]]);

// Library tabs: films and TV series share one tab, with a filter to pick one of them.
export const TAB_GROUPS = { screen: { plural: 'Films & séries', icon: 'film', types: ['movie', 'tv'] } };
const TABS = ['music', 'screen', 'videogame', 'boardgame', 'book', 'other'];
/** Media types shown in a tab ('' = all: none listed). */
export const tabTypes = (tab) => TAB_GROUPS[tab]?.types || (TYPES[tab] ? [tab] : []);
/** The tab a media type is shown in: 'movie' -> 'screen'. */
export const tabOf = (type) => Object.keys(TAB_GROUPS).find((g) => TAB_GROUPS[g].types.includes(type)) || (TYPES[type] ? type : '');
const tabInfo = (tab) => TAB_GROUPS[tab] || TYPES[tab];

export const STATUSES = {
  owned: { label: 'Possédé' },
  wishlist: { label: 'Souhaité' },
  lent: { label: 'Prêté' },
  ordered: { label: 'Commandé' },
};

// Status of the work itself (series or standalone), shared by all profiles.
export const WORK_STATUSES = {
  ongoing: 'En cours de parution',
  production: 'En production',
  ended: 'Terminé',
};
export const WORK_SHORT = { ongoing: 'En cours', production: 'En production', ended: 'Terminé' };
export const STEELBOOK = { 1: 'Oui', 0: 'Non' };
export const fmtVolume = (v) => (v === null || v === undefined || v === '' ? '' : String(v).replace('.', ','));

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const fmtNum = (n) => new Intl.NumberFormat('fr-FR').format(n);
export const fmtPrice = (n) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n);
export const fmtDate = (s) => s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
export const fmtRuntime = (m) => m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;

// ------------------------------------------------------------------ API

export async function api(path, { method = 'GET', body } = {}) {
  const opts = { method, headers: {} };
  if (body instanceof Blob) {
    opts.body = body;
    opts.headers['content-type'] = body.type || 'image/jpeg';
  } else if (body !== undefined) {
    opts.body = JSON.stringify(body);
    opts.headers['content-type'] = 'application/json';
  }
  const r = await fetch(path, opts);
  if (!r.ok) {
    const detail = (await r.json().catch(() => ({}))).detail;
    const err = new Error(typeof detail === 'string' ? detail : detail?.message || `Erreur ${r.status}`);
    err.status = r.status;
    err.detail = detail;
    throw err;
  }
  return r.status === 204 ? null : r.json();
}

// ------------------------------------------------------------------ items: covers, cards, rows

const PORTRAIT = new Set(['book', 'movie', 'tv']);

export function coverHTML(item, extraClass = '') {
  const t = typeOf(item.media_type);
  const style = `style="--tc: var(--t-${TYPES[item.media_type] ? item.media_type : 'other'})"`;
  let inner;
  if (item.cover) {
    const src = esc(item.cover);
    inner = PORTRAIT.has(item.media_type)
      ? `<img src="${src}" alt="" loading="lazy" onerror="this.parentNode.classList.add('broken');this.remove()">`
      : `<img src="${src}" alt="" loading="lazy" style="position:absolute;inset:0;filter:blur(14px) saturate(1.2);transform:scale(1.25);opacity:.75" onerror="this.remove()">`
        + `<img src="${src}" alt="" loading="lazy" style="position:relative;object-fit:contain" onerror="this.parentNode.classList.add('broken');this.remove()">`;
  } else {
    inner = `<div class="ph">${icon(t.icon)}<div class="t">${esc(item.title)}</div><div class="c">${esc(firstCreator(item))}</div></div>`;
  }
  return `<div class="cover ${extraClass}" ${style}>${inner}</div>`;
}

// A broken remote image falls back to the generated placeholder.
new MutationObserver(() => {
  for (const el of document.querySelectorAll('.cover.broken:not(.fixed)')) {
    el.classList.add('fixed');
    el.querySelectorAll('img').forEach((i) => i.remove());
    el.insertAdjacentHTML('afterbegin', `<div class="ph">${icon('image')}</div>`);
  }
}).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['class'] });

export const firstCreator = (item) => (item.creators || '').split(',')[0].trim();

export function starsHTML(rating) {
  if (!rating) return '';
  return `<span class="stars" aria-label="${rating} sur 5">${'★'.repeat(rating)}<span class="off">${'★'.repeat(5 - rating)}</span></span>`;
}

function badgesHTML(item, { volume = false } = {}) {
  const b = [];
  if (volume && item.volume != null) b.push(`<span class="badge vol">T${esc(fmtVolume(item.volume))}</span>`);
  if (item.status !== 'owned' && STATUSES[item.status]) b.push(`<span class="badge">${STATUSES[item.status].label}</span>`);
  if (item.steelbook === 1) b.push('<span class="badge steel">Steelbook</span>');
  return b.length ? `<span class="badges">${b.join('')}</span>` : '';
}

const typeVar = (item) => `--tc: var(--t-${TYPES[item.media_type] ? item.media_type : 'other'})`;

export function cardHTML(item, { volume = false, readToggle = false } = {}) {
  const t = typeOf(item.media_type);
  // Films of a saga keep their own title; numbered volumes show "Tome 3".
  volume = volume && t.volumes !== false;
  // Inside a series, skip titles that only repeat the series name ("One Piece – Tome 3").
  const ownTitle = volume && item.series && !norm(item.title).startsWith(norm(item.series)) ? item.title : '';
  const by = ownTitle || [firstCreator(item), item.year].filter(Boolean).join(' · ');
  const read = item.read
    ? `<span class="read-mark" title="${t.done}">${icon('check')}</span>` : '';
  const toggle = readToggle
    ? `<span class="read-toggle ${item.read ? 'on' : ''}" role="checkbox" aria-checked="${!!item.read}" tabindex="0" data-read-toggle="${item.id}" title="${item.read ? t.done : 'Marquer ' + t.done.toLowerCase()}">${icon('check')}</span>` : read;
  return `<div class="card" data-id="${item.id}" role="button" tabindex="0" title="${esc(item.title)}">
    <div style="position:relative">${coverHTML(item)}${badgesHTML(item, { volume })}${toggle}<span class="type-pill" style="${typeVar(item)}" title="${t.label}">${icon(t.icon)}</span></div>
    <div class="meta"><div class="title">${esc(volume ? `Tome ${fmtVolume(item.volume) || '?'}` : item.title)}</div><div class="by">${esc(by) || '&nbsp;'}</div>${starsHTML(item.rating)}</div>
  </div>`;
}

export function rowHTML(item, collectionName = '', { volume = false } = {}) {
  const t = typeOf(item.media_type);
  return `<button class="row ${volume ? 'vol-row' : ''}" data-id="${item.id}">
    ${coverHTML(item)}
    <div style="min-width:0"><div class="t">${volume && item.volume != null ? `<span class="muted">T${esc(fmtVolume(item.volume))} · </span>` : ''}${esc(item.title)}${item.steelbook === 1 ? ' <span class="mini-badge">Steelbook</span>' : ''}</div><div class="s">${esc(item.creators || '')}</div></div>
    <div class="s hide-m">${t.label}${item.format ? ' · ' + esc(item.format) : ''}</div>
    <div class="s">${item.year || ''}</div>
    <div class="s hide-m">${esc(collectionName)}</div>
    <div class="hide-m">${item.read ? `<span class="read-chip">${icon('check')} ${t.done}</span>` : starsHTML(item.rating)}</div>
  </button>`;
}

// ------------------------------------------------------------------ series grouping

const byVolume = (a, b) => (a.volume ?? 1e9) - (b.volume ?? 1e9) || (a.year || 0) - (b.year || 0) || String(a.title).localeCompare(String(b.title), 'fr');

/** Turn a flat, sorted item list into entries: standalone items and series groups (volumes sorted by number). */
export function groupEntries(items, sortFn) {
  const groups = new Map();
  const entries = [];
  for (const it of items) {
    if (!it.series) { entries.push({ item: it }); continue; }
    let g = groups.get(it.work_id);
    if (!g) {
      g = { series: it.series, workId: it.work_id, status: it.work_status, items: [] };
      groups.set(it.work_id, g);
      entries.push(g);
    }
    g.items.push(it);
  }
  for (const g of groups.values()) {
    g.items.sort(byVolume);
    g.read = g.items.filter((i) => i.read).length;
    const first = g.items[0];
    // A representative item lets the regular sort functions order series among standalone items.
    g.rep = {
      ...first, title: g.series,
      created_at: g.items.reduce((m, i) => (i.created_at > m ? i.created_at : m), ''),
      year: Math.max(...g.items.map((i) => i.year || 0)), rating: Math.max(...g.items.map((i) => i.rating || 0)),
    };
  }
  return sortFn ? entries.sort((a, b) => sortFn(a.rep || a.item, b.rep || b.item)) : entries;
}

export function progressHTML(done, total, t, { compact = false } = {}) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `<div class="progress ${compact ? 'compact' : ''}" title="${done} ${t.dones} sur ${total}">
    <div class="track"><div class="fill" style="width:${pct}%"></div></div>
    <span>${compact ? `${done}/${total}` : `${done} ${t.dones} sur ${total}`}</span></div>`;
}

function seriesCardHTML(g, expanded, editable) {
  const first = g.items[0];
  const t = typeOf(first.media_type);
  const n = g.items.length;
  return `<div class="card series-card ${expanded ? 'open' : ''}" data-series="${g.workId}" role="button" tabindex="0" aria-expanded="${expanded}" title="${esc(g.series)}">
    <div class="stack" style="position:relative">${coverHTML({ ...first, title: g.series })}
      <span class="badges top"><span class="badge">${icon('layers')} ${n} ${t.unit}${n > 1 ? 's' : ''}</span>${g.status ? `<span class="badge">${WORK_SHORT[g.status]}</span>` : ''}</span>
      <span class="type-pill" style="${typeVar(first)}">${icon(t.icon)}</span></div>
    <div class="meta"><div class="title">${esc(g.series)}</div>${editable ? progressHTML(g.read, n, t, { compact: true }) : `<div class="by">${esc(firstCreator(first)) || '&nbsp;'}</div>`}</div>
  </div>`;
}

export function seriesPanelHTML(g, { editable = false } = {}) {
  const t = typeOf(g.items[0].media_type);
  const allRead = g.read === g.items.length;
  const status = editable
    ? `<select class="input small-select" data-work-status="${g.workId}" aria-label="Statut de l’œuvre"><option value="">Statut inconnu</option>${Object.entries(WORK_STATUSES).map(([k, l]) => `<option value="${k}" ${g.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`
    : (g.status ? `<span class="status-pill">${WORK_STATUSES[g.status]}</span>` : '');
  return `<div class="series-panel" data-panel="${g.workId}">
    <div class="series-head">
      <div style="min-width:0"><h2>${esc(g.series)}</h2><div class="muted" style="font-size:.88rem">${g.items.length} ${t.unit}${g.items.length > 1 ? 's' : ''} · ${esc(firstCreator(g.items[0]))}</div></div>
      <div class="series-actions">${status}
        ${editable ? `<button class="btn small" data-series-read="${g.workId}" data-value="${allRead ? '0' : '1'}">${icon('check')} ${allRead ? 'Tout marquer non ' + t.done.toLowerCase() : 'Tout marquer ' + t.done.toLowerCase()}</button>
        <button class="btn small ghost" data-series-rename="${g.workId}">${icon('edit')} Renommer</button>` : ''}
        <button class="btn small ghost icon-only" data-series="${g.workId}" aria-label="Replier">${icon('x')}</button>
      </div>
    </div>
    ${editable ? progressHTML(g.read, g.items.length, t) : ''}
    <div class="grid">${g.items.map((i) => cardHTML(i, { volume: true, readToggle: editable })).join('')}</div>
  </div>`;
}

/** Section letter of a title, consistent with the A→Z sort: "Le Pianiste" -> P, "2046" -> #. */
export function letterOf(title) {
  const c = sortKey(title).charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : '#';
}

/** Grid / list of items with series grouped and expandable; `sections` (item -> heading) splits it, e.g. by letter. */
export function itemsHTML(items, view, collectionsById = {}, { sortFn, expanded = new Set(), editable = false, sections = null } = {}) {
  const entries = groupEntries(items, sortFn);
  const block = (list) => entriesHTML(list, view, collectionsById, expanded, editable);
  if (!sections) return block(entries);
  const byLetter = new Map();
  for (const e of entries) {
    const l = sections(e.rep || e.item);
    if (!byLetter.has(l)) byLetter.set(l, []);
    byLetter.get(l).push(e);
  }
  const index = byLetter.size > 3
    ? `<nav class="az" aria-label="Aller à la lettre">${[...byLetter.keys()].map((l) => `<button data-jump="${esc(l)}">${esc(l === VARIOUS ? 'Divers' : l)}</button>`).join('')}</nav>` : '';
  return index + [...byLetter].map(([l, list]) => `<section class="letter-section" data-letter="${esc(l)}">
    <h2 class="letter">${esc(l)}<span class="count">${list.reduce((n, e) => n + (e.items ? e.items.length : 1), 0)}</span></h2>${block(list)}</section>`).join('');
}

function entriesHTML(entries, view, collectionsById, expanded, editable) {
  if (view === 'list') {
    return `<div class="list">${entries.map((e) => {
      if (e.item) return rowHTML(e.item, collectionsById[e.item.collection_id]?.name);
      const open = expanded.has(e.workId);
      const t = typeOf(e.items[0].media_type);
      return `<button class="row group-row ${open ? 'open' : ''}" data-series="${e.workId}" aria-expanded="${open}">
          ${coverHTML(e.items[0])}
          <div style="min-width:0"><div class="t">${icon('chevron', 'chev')} ${esc(e.series)}</div><div class="s">${e.items.length} ${t.unit}${e.items.length > 1 ? 's' : ''}${e.status ? ' · ' + WORK_STATUSES[e.status] : ''}</div></div>
          <div class="s hide-m">${t.label}</div><div class="s"></div><div class="s hide-m">${esc(collectionsById[e.items[0].collection_id]?.name || '')}</div>
          <div class="hide-m s">${editable ? `${e.read}/${e.items.length} ${t.dones}` : ''}</div>
        </button>${open ? e.items.map((i) => rowHTML(i, collectionsById[i.collection_id]?.name, { volume: true })).join('') : ''}`;
    }).join('')}</div>`;
  }
  return `<div class="grid">${entries.map((e) => (e.item ? cardHTML(e.item)
    : seriesCardHTML(e, expanded.has(e.workId), editable) + (expanded.has(e.workId) ? seriesPanelHTML(e, { editable }) : ''))).join('')}</div>`;
}

export function factsHTML(item, collectionName) {
  const t = typeOf(item.media_type);
  const facts = [
    ['Type', t.label],
    ['Collection', collectionName],
    [seriesLabel(item.media_type), item.series ? `${item.series}${item.volume != null ? ` · tome ${fmtVolume(item.volume)}` : ''}` : null],
    ['Statut de l’œuvre', WORK_STATUSES[item.work_status]],
    [t.publisher, item.publisher],
    ['Année', item.year],
    [item.media_type === 'videogame' ? 'Plateforme' : 'Format', item.format],
    ['Steelbook', t.disc ? (STEELBOOK[item.steelbook] || 'Inconnu') : null],
    ['Pages', item.pages],
    ['Durée', item.runtime ? fmtRuntime(item.runtime) : null],
    ['Joueurs', item.players],
    ['Durée de partie', item.playtime],
    ['Genre', item.genre],
    ['Langue', item.language],
    ['Code-barres', item.barcode],
    ['Emplacement', item.location],
    ['Prix', item.price != null ? fmtPrice(item.price) : null],
    ['Prêté à', item.status === 'lent' ? item.loaned_to : null],
    ['Ajouté le', fmtDate(item.created_at)],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '');
  return `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}

export function detailHTML(item, { collectionName = '', editable = false } = {}) {
  const t = typeOf(item.media_type);
  const status = STATUSES[item.status];
  const rating = editable
    ? `<span class="rate" role="group" aria-label="Note">${[1, 2, 3, 4, 5].map((n) => `<button data-rate="${n}" class="${n <= item.rating ? 'on' : ''}" aria-label="${n} étoile${n > 1 ? 's' : ''}">★</button>`).join('')}</span>`
    : starsHTML(item.rating);
  const readBtn = editable
    ? `<button class="read-btn ${item.read ? 'on' : ''}" data-read aria-pressed="${!!item.read}">${icon('check')} ${item.read ? t.done : 'Marquer ' + t.done.toLowerCase()}</button>` : '';
  return `<div class="detail">
    <div class="cover-col">${coverHTML(item)}
      ${editable ? `<div class="cover-actions"><label class="btn small">${icon('camera')} Photo<input type="file" accept="image/*" data-cover-file hidden></label></div>` : ''}
    </div>
    <div style="min-width:0">
      ${item.series ? `<div class="series-line">${icon('layers')} ${esc(item.series)}${item.volume != null ? ` · Tome ${esc(fmtVolume(item.volume))}` : ''}</div>` : ''}
      <h1>${esc(item.title)}</h1>
      ${item.subtitle ? `<div class="subtitle">${esc(item.subtitle)}</div>` : ''}
      ${item.creators ? `<div class="creators">${esc(item.creators)}</div>` : ''}
      <div class="line">${readBtn}${rating}</div>
      <div class="line">
        ${status && (item.status !== 'owned' || editable) ? `<span class="status-pill">${status.label}${item.status === 'lent' && item.loaned_to ? ' à ' + esc(item.loaned_to) : ''}</span>` : ''}
        ${item.work_status ? `<span class="status-pill work">${WORK_STATUSES[item.work_status]}</span>` : ''}
        ${item.steelbook === 1 ? '<span class="status-pill steel">Steelbook</span>' : ''}
        ${item.tags?.map((tg) => `<span class="tag">#${esc(tg)}</span>`).join('') || ''}
      </div>
      ${factsHTML(item, collectionName)}
      ${item.cast_members ? `<div class="section-title">Casting</div><div class="prose">${esc(item.cast_members)}</div>` : ''}
      ${item.notes ? `<div class="section-title">Notes</div><div class="notes-box">${esc(item.notes)}</div>` : ''}
      ${item.description ? `<div class="section-title">${t.disc ? 'Synopsis' : item.media_type === 'music' ? 'Pistes' : 'Description'}</div><div class="prose">${esc(item.description)}</div>` : ''}
      ${/^https?:\/\//.test(item.source_url || '') ? `<p><a href="${esc(item.source_url)}" target="_blank" rel="noopener">${icon('external')} Voir la fiche source</a></p>` : ''}
    </div>
  </div>`;
}

// ------------------------------------------------------------------ filtering & sorting

const ARTICLE = /^(le |la |les |l'|l’|un |une |des |the |a |an )/i;
// Leading punctuation and articles are skipped: '"XXX"' files under X, '(What's the Story)' under W, 'Le Pianiste' under P.
const sortKey = (s) => norm(s).replace(/^[^\p{L}\p{N}]+/u, '').replace(ARTICLE, '');

// CDs are filed by artist, as in a record shop; compilations of various artists go together, after Z.
export const VARIOUS = 'Artistes divers';
const VARIOUS_NAMES = new Set(['various', 'various artists', 'artistes divers', 'artistes varies', 'divers', 'va', 'v.a.', 'compilation']);
export const isVarious = (item) => VARIOUS_NAMES.has(norm(firstCreator(item)));
const artistOf = (item) => (isVarious(item) ? '' : firstCreator(item)) || item.title;
const byTitle = (a, b) => sortKey(a.title).localeCompare(sortKey(b.title), 'fr');

const SORTS = {
  added: { label: 'Ajout récent', fn: (a, b) => (b.created_at || '').localeCompare(a.created_at || '') || b.id - a.id },
  title: { label: 'Titre A→Z', fn: byTitle, section: (i) => letterOf(i.title) },
  // An artist's albums in release order; compilations by title.
  artist: {
    label: 'Artiste A→Z',
    fn: (a, b) => isVarious(a) - isVarious(b) || sortKey(artistOf(a)).localeCompare(sortKey(artistOf(b)), 'fr')
      || (isVarious(a) ? 0 : (a.year || 9999) - (b.year || 9999)) || byTitle(a, b),
    section: (i) => (isVarious(i) ? VARIOUS : letterOf(artistOf(i))),
  },
  creator: { label: 'Créateur', fn: (a, b) => sortKey(firstCreator(a) || '~').localeCompare(sortKey(firstCreator(b) || '~'), 'fr') || byTitle(a, b) },
  year: { label: 'Année', fn: (a, b) => (b.year || 0) - (a.year || 0) },
  rating: { label: 'Note', fn: (a, b) => (b.rating || 0) - (a.rating || 0) || byTitle(a, b) },
};

/** Sorts offered in a tab: in the CD tab "A→Z" files by artist, and "Créateur" would only repeat it. */
function sortsFor(type) {
  const { added, title, artist, creator, year, rating } = SORTS;
  return type === 'music' ? { added, title: artist, year, rating } : { added, title, creator, year, rating };
}
export const sortOf = (key, type) => sortsFor(type)[key] || sortsFor(type).title;

export function sortSelectHTML(key, type) {
  const choices = sortsFor(type);
  const cur = choices[key] ? key : 'title';
  return `<select class="input" id="f-sort" aria-label="Trier">${Object.entries(choices).map(([k, s]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${s.label}</option>`).join('')}</select>`;
}

/** Filter (not sort: grouping sorts the entries). */
export function filterItems(items, f) {
  const words = norm(f.q).split(/\s+/).filter(Boolean);
  return items.filter((i) => {
    if (f.collection && i.collection_id !== f.collection) return false;
    if (f.type && !tabTypes(f.type).includes(i.media_type)) return false;
    if (f.kind && i.media_type !== f.kind) return false;
    if (f.status && i.status !== f.status) return false;
    if (f.tag && !i.tags.includes(f.tag)) return false;
    if (f.work && (f.work === 'unknown' ? i.work_status : i.work_status !== f.work)) return false;
    if (f.read && (f.read === 'read') !== !!i.read) return false;
    if (f.steelbook && i.steelbook !== 1) return false;
    if (!words.length) return true;
    const hay = norm([i.title, i.subtitle, i.series, i.creators, i.cast_members, i.publisher, i.barcode, i.genre, i.format, i.year, i.notes, i.location, i.loaned_to, ...i.tags].join(' '));
    return words.every((w) => hay.includes(w));
  });
}


/** One tab per category (always shown, so an empty one invites adding), plus "Tout". "Autres" only when used. */
export function typeTabsHTML(items, current, { hideEmpty = false } = {}) {
  const counts = {};
  for (const i of items) counts[tabOf(i.media_type)] = (counts[tabOf(i.media_type)] || 0) + 1;
  const tab = (k, label, n, ico) => `<button role="tab" aria-selected="${current === k}" class="${current === k ? 'on' : ''}" data-type="${k}">${ico}${label}<span class="count">${fmtNum(n)}</span></button>`;
  return `<div class="type-tabs" role="tablist" aria-label="Catégories">${[
    tab('', 'Tout', items.length, ''),
    ...TABS.filter((k) => counts[k] || current === k || (!hideEmpty && k !== 'other'))
      .map((k) => tab(k, tabInfo(k).plural, counts[k] || 0, `<span class="tab-ico" style="--tc:var(--t-${tabTypes(k)[0]})">${icon(tabInfo(k).icon)}</span>`)),
  ].join('')}</div>`;
}

/** In a tab that groups several types (films & TV series): chips to show all of them or only one. */
export function kindChipsHTML(items, tab, kind) {
  const group = TAB_GROUPS[tab];
  if (!group) return '';
  const n = (type) => items.filter((i) => (type ? i.media_type === type : group.types.includes(i.media_type))).length;
  const chip = (k, label) => `<button class="chip ${kind === k ? 'on' : ''}" data-kind="${k}" aria-pressed="${kind === k}">${k ? `<span class="dot" style="background:var(--t-${k})"></span>` : ''}${label} <span class="count">${fmtNum(n(k))}</span></button>`;
  return `<div class="chips" role="group" aria-label="${esc(group.plural)}">${chip('', 'Tous')}${group.types.map((k) => chip(k, TYPES[k].plural)).join('')}</div>`;
}

/** Empty-tab placeholder: icon and color of the tab (or of the type picked in it). */
export const tabLook = (tab) => ({ icon: tabInfo(tab)?.icon, color: `var(--t-${tabTypes(tab)[0] || 'other'})` });

// Letter index: scroll to the section.
document.addEventListener('click', (e) => {
  const j = e.target.closest?.('[data-jump]');
  if (j) document.querySelector(`[data-letter="${CSS.escape(j.dataset.jump)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

export function tagOptions(items) {
  const counts = {};
  for (const i of items) for (const t of i.tags) counts[t] = (counts[t] || 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

// ------------------------------------------------------------------ modal stack (closes with the phone back button)

const stack = [];

export function openModal({ title = '', narrow = false, onClose } = {}) {
  const el = document.createElement('div');
  el.className = 'backdrop';
  el.innerHTML = `<div class="modal ${narrow ? 'narrow' : ''}" role="dialog" aria-modal="true">
    <div class="modal-head"><h2></h2><button class="btn ghost icon-only" data-close aria-label="Fermer">${icon('x')}</button></div>
    <div class="modal-body"></div><div class="modal-foot hidden"></div></div>`;
  const m = {
    el,
    body: el.querySelector('.modal-body'),
    foot: el.querySelector('.modal-foot'),
    onClose,
    setTitle(t) { el.querySelector('h2').textContent = t; },
    setFoot(html) { m.foot.innerHTML = html; m.foot.classList.toggle('hidden', !html); },
    // Closing a modal also closes any modal opened above it, in one history step.
    close() { const i = stack.indexOf(m); if (i >= 0) history.go(-(stack.length - i)); },
  };
  m.setTitle(title);
  el.querySelector('[data-close]').onclick = () => m.close();
  el.addEventListener('mousedown', (e) => { if (e.target === el) m.close(); });
  stack.push(m);
  history.pushState({ modal: stack.length }, '');
  document.body.append(el);
  return m;
}

window.addEventListener('popstate', (e) => {
  const depth = e.state?.modal || 0;
  while (stack.length > depth) {
    const m = stack.pop();
    m.el.remove();
    m.onClose?.();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stack.length) stack[stack.length - 1].close();
});

// ------------------------------------------------------------------ toast, copy, tooltip

let toastTimer;
export function toast(msg, isError = false) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = `toast ${isError ? 'error' : ''}`;
  el.textContent = msg;
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), isError ? 5000 : 2600);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text); // only in secure contexts
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast('Lien copié');
}

let tip;
document.addEventListener('pointerover', (e) => {
  const t = e.target.closest?.('[data-tip]');
  if (!t) { tip?.remove(); tip = null; return; }
  if (!tip) { tip = document.createElement('div'); tip.className = 'tooltip'; document.body.append(tip); }
  tip.textContent = t.dataset.tip;
  const r = t.getBoundingClientRect();
  tip.style.left = `${Math.min(Math.max(r.left + r.width / 2, 70), innerWidth - 70)}px`;
  tip.style.top = `${r.top}px`;
});
document.addEventListener('scroll', () => { tip?.remove(); tip = null; }, true);

// Keyboard access for div[role=button] cards and role=checkbox toggles.
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role=button]:not(button), [role=checkbox]')) {
    e.preventDefault();
    e.target.click();
  }
});
