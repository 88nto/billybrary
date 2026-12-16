import {
  api, icon, TYPES, typeOf, STATUSES, WORK_STATUSES, esc, $, $$, fmtNum, filterItems, itemsHTML, sortOf, sortSelectHTML,
  typeTabsHTML, typeEntries, tagOptions, detailHTML, coverHTML, openModal, toast, copyText, fmtVolume,
  TAB_GROUPS, tabTypes, tabOf, kindChipsHTML, tabLook, seriesLabel,
} from './common.js';
import { canLiveScan, decodeFile, startLive, shrinkImage, beep } from './scanner.js';
import { statsHTML, fillColumns } from './stats.js';

const store = {
  get(k, d) { try { return localStorage.getItem(`zz.${k}`) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`zz.${k}`, v); } catch { /* private mode */ } },
};

const COLORS = ['#6b5bff', '#2a78d6', '#1baf7a', '#eda100', '#eb6834', '#e34948', '#e87ba4', '#52514e'];
const EMPTY_FILTERS = { tag: '', status: '', work: '', read: '', steelbook: false };
// The remembered tab is the most specific choice: 'tv' reopens "Films & séries" filtered on TV series.
const savedTab = store.get('tab', '');
const S = {
  session: null,
  profile: null,
  collections: [],
  items: [],
  route: { name: 'library', cid: null },
  // The category tab is remembered across visits and collections; sorting defaults to A→Z with letter sections.
  f: {
    q: '', type: TAB_GROUPS[savedTab] ? savedTab : tabOf(savedTab), kind: TAB_GROUPS[tabOf(savedTab)] ? savedTab : '',
    ...EMPTY_FILTERS, sort: store.get('order', 'title'),
  },
  view: store.get('view', 'grid'),
  showFilters: false,
  expanded: new Set(),
  statsCollection: '',
};
const root = document.getElementById('app');
const colById = () => Object.fromEntries(S.collections.map((c) => [c.id, c]));
const countIn = (cid) => S.items.filter((i) => i.collection_id === cid).length;
const initial = (name) => esc((name || '?').trim().charAt(0).toUpperCase());
const avatar = (p, cls = '') => `<span class="avatar ${cls}" style="background:${esc(p.color)}">${initial(p.name)}</span>`;
let listenersReady = false;

boot();

async function boot() {
  try {
    S.session = await api('/api/session');
    S.profile = S.session.profile;
    if (!S.profile) return renderProfilePicker();
    [S.collections, S.items] = await Promise.all([api('/api/collections'), api('/api/items')]);
  } catch (err) {
    if (err.status === 401) return renderProfilePicker();
    root.innerHTML = `<div class="empty"><h2>Impossible de joindre le serveur</h2><p>${esc(err.message)}</p></div>`;
    return;
  }
  renderShell();
  if (!listenersReady) {
    listenersReady = true;
    window.addEventListener('hashchange', route);
    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => S.route.name === 'stats' && renderStats(), 150);
    });
  }
  route();
}

async function switchProfile() {
  await api('/api/profiles/logout', { method: 'POST' });
  S.items = [];
  S.collections = [];
  S.expanded.clear();
  location.hash = '#/';
  boot();
}

// ------------------------------------------------------------------ profiles: picker, PIN pad, creation

async function renderProfilePicker() {
  let profiles = [];
  try { profiles = await api('/api/profiles'); } catch { /* offline */ }
  if (!profiles.length) return renderNewProfile(true);
  root.innerHTML = `<div class="login"><div class="login-box">
    <div class="brand"><span class="logo">${icon('library')}</span>Billybrary</div>
    <h1>Qui est là ?</h1>
    <div class="profiles">
      ${profiles.map((p) => `<button class="profile-tile" data-profile="${p.id}">${avatar(p, 'big')}<span class="pname">${esc(p.name)}</span>${p.locked_for ? `<span class="muted locked">${icon('lock')} verrouillé</span>` : ''}</button>`).join('')}
      <button class="profile-tile add" data-new-profile><span class="avatar big">${icon('plus')}</span><span class="pname">Nouveau profil</span></button>
    </div></div></div>`;
  $$('[data-profile]', root).forEach((b) => b.addEventListener('click', () => renderPinPad(profiles.find((p) => p.id === Number(b.dataset.profile)))));
  $('[data-new-profile]', root).addEventListener('click', () => renderNewProfile(false));
}

function renderPinPad(profile) {
  let pin = '';
  let busy = false;
  root.innerHTML = `<div class="login"><div class="login-box">
    <button class="btn ghost small back" data-back>← Profils</button>
    ${avatar(profile, 'big')}<h2>${esc(profile.name)}</h2>
    <div class="pin-dots" aria-label="PIN">${'<i></i>'.repeat(4)}</div>
    <p class="pin-msg" role="alert"></p>
    <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-digit="${n}">${n}</button>`).join('')}
      <span></span><button data-digit="0">0</button><button data-del aria-label="Effacer">${icon('backspace')}</button></div>
  </div></div>`;
  const dots = $$('.pin-dots i', root);
  const msg = $('.pin-msg', root);
  const draw = () => dots.forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const press = async (key) => {
    if (busy) return;
    if (key === 'del') pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += key;
    draw();
    if (pin.length < 4) return;
    busy = true;
    try {
      await api(`/api/profiles/${profile.id}/login`, { method: 'POST', body: { pin } });
      document.removeEventListener('keydown', onKey);
      boot();
    } catch (err) {
      msg.textContent = err.message;
      $('.pin-dots', root).classList.add('shake');
      setTimeout(() => { $('.pin-dots', root)?.classList.remove('shake'); pin = ''; draw(); busy = false; }, 450);
    }
  };
  const onKey = (e) => {
    if (!document.contains(dots[0])) { document.removeEventListener('keydown', onKey); return; }
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
    else if (e.key === 'Escape') { document.removeEventListener('keydown', onKey); renderProfilePicker(); }
  };
  document.addEventListener('keydown', onKey);
  $$('[data-digit]', root).forEach((b) => b.addEventListener('click', () => press(b.dataset.digit)));
  $('[data-del]', root).addEventListener('click', () => press('del'));
  $('[data-back]', root).addEventListener('click', () => { document.removeEventListener('keydown', onKey); renderProfilePicker(); });
}

function pinInput(name, label) {
  return `<label class="field">${label}<input class="input pin-input" name="${name}" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" minlength="4" autocomplete="off" required></label>`;
}

function renderNewProfile(first) {
  let color = COLORS[0];
  root.innerHTML = `<div class="login"><form class="login-box" autocomplete="off">
    ${first ? '' : '<button type="button" class="btn ghost small back" data-back>← Profils</button>'}
    <div class="brand"><span class="logo">${icon('library')}</span>Billybrary</div>
    <h1>${first ? 'Bienvenue ! Crée ton profil' : 'Nouveau profil'}</h1>
    ${first ? '<p class="muted" style="margin:0">Chaque profil a sa propre bibliothèque et ses lus / vus, protégés par un code à 4 chiffres. La bibliothèque déjà créée sera rattachée à ce premier profil.</p>' : ''}
    <label class="field">Prénom ou surnom<input class="input" name="name" maxlength="40" required autofocus></label>
    <div class="field">Couleur<div class="colors">${COLORS.map((c) => `<button type="button" data-color="${c}" class="${c === color ? 'on' : ''}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div></div>
    <div class="form-grid">${pinInput('pin', 'Code PIN (4 chiffres)')}${pinInput('pin2', 'Confirmer le PIN')}</div>
    <button class="btn primary big">Créer le profil</button>
  </form></div>`;
  const form = $('form', root);
  $$('[data-color]', form).forEach((b) => b.addEventListener('click', () => {
    color = b.dataset.color;
    $$('[data-color]', form).forEach((x) => x.classList.toggle('on', x === b));
  }));
  $('[data-back]', form)?.addEventListener('click', renderProfilePicker);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(form.pin.value)) return toast('Le PIN doit comporter 4 chiffres', true);
    if (form.pin.value !== form.pin2.value) return toast('Les deux PIN ne correspondent pas', true);
    try {
      await api('/api/profiles', { method: 'POST', body: { name: form.name.value, pin: form.pin.value, color } });
      boot();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

// ------------------------------------------------------------------ shell & routing

function renderShell() {
  root.innerHTML = `<div class="app">
    <aside class="sidebar">
      <a class="brand" href="#/"><span class="logo">${icon('library')}</span>Billybrary</a>
      <a class="nav-item" data-nav="all" href="#/">${icon('library')}<span class="name">Toute la bibliothèque</span><span class="count" id="count-all"></span></a>
      <div class="nav-label">Collections <button data-act="new-collection" aria-label="Nouvelle collection" title="Nouvelle collection">${icon('plus')}</button></div>
      <div id="nav-collections"></div>
      <div class="nav-label">Outils</div>
      <a class="nav-item" data-nav="stats" href="#/stats">${icon('chart')}<span class="name">Tableau de bord</span></a>
      <a class="nav-item" data-nav="share" href="#/partage">${icon('settings')}<span class="name">Profil, partage & réglages</span></a>
      <div class="spacer"></div>
      <button class="profile-chip" data-act="switch-profile" title="Changer de profil">${avatar(S.profile)}<span class="name">${esc(S.profile.name)}</span><span class="muted">Changer</span></button>
    </aside>
    <div class="scrim" data-act="menu"></div>
    <div class="main">
      <header class="topbar">
        <button class="btn ghost icon-only menu-btn" data-act="menu" aria-label="Menu">${icon('menu')}</button>
        <div class="search">${icon('search')}<input class="input" type="search" id="q" placeholder="Titre, série, auteur, tag, code-barres…" autocomplete="off"></div>
        <div class="actions">
          <button class="btn hide-m" data-act="scan">${icon('scan')} Scanner</button>
          <button class="btn primary hide-m" data-act="add">${icon('plus')} Ajouter</button>
          <button class="btn ghost icon-only show-m" data-act="switch-profile" aria-label="Changer de profil">${avatar(S.profile, 'small')}</button>
        </div>
      </header>
      <main class="content" id="view"></main>
    </div>
    <div class="fab">
      <button class="btn big primary" data-act="scan">${icon('scan')} Scanner</button>
      <button class="btn big" data-act="add" aria-label="Ajouter" style="width:52px;padding:0">${icon('plus')}</button>
    </div>
  </div>`;

  $('#q').value = S.f.q;
  $('#q').addEventListener('input', (e) => {
    S.f.q = e.target.value;
    if (S.route.name !== 'library') location.hash = '#/';
    else renderResults();
  });
  root.querySelector('.app').addEventListener('click', onAction);
  $('#view').addEventListener('click', onViewClick);
  $('#view').addEventListener('change', onViewChange);
}

function onAction(e) {
  const el = e.target.closest('[data-act]');
  if (el) {
    const act = el.dataset.act;
    if (act === 'menu') $('.app').classList.toggle('drawer');
    if (act === 'scan') openAdd('scan');
    if (act === 'add') openAdd('search');
    if (act === 'new-collection') openCollectionForm();
    if (act === 'edit-collection') openCollectionForm(colById()[S.route.cid]);
    if (act === 'switch-profile') switchProfile();
    return;
  }
  if (e.target.closest('.sidebar a')) $('.app').classList.remove('drawer');
}

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const prev = S.route;
  if (h === 'stats') S.route = { name: 'stats' };
  else if (h === 'partage') S.route = { name: 'share' };
  else if (h.startsWith('c/')) S.route = { name: 'library', cid: Number(h.slice(2)) };
  else S.route = { name: 'library', cid: null };
  if (prev.cid !== S.route.cid) Object.assign(S.f, EMPTY_FILTERS);
  render();
  window.scrollTo(0, 0);
}

function render() {
  renderNav();
  if (S.route.name === 'stats') renderStats();
  else if (S.route.name === 'share') renderShare();
  else renderLibrary();
}

function renderNav() {
  $('#count-all').textContent = fmtNum(S.items.length);
  $('#nav-collections').innerHTML = S.collections.map((c) => `
    <a class="nav-item ${S.route.cid === c.id ? 'on' : ''}" href="#/c/${c.id}">
      <span class="dot" style="background:${esc(c.color)}"></span><span class="name">${esc(c.name)}</span>
      ${c.share_token ? `<span class="share-ico" title="Partagée">${icon('globe')}</span>` : ''}
      <span class="count">${fmtNum(countIn(c.id))}</span></a>`).join('')
    || '<div class="nav-item muted">Aucune collection</div>';
  for (const a of $$('[data-nav]')) {
    const n = a.dataset.nav;
    a.classList.toggle('on', (n === 'all' && S.route.name === 'library' && !S.route.cid) || n === S.route.name);
  }
}

// ------------------------------------------------------------------ library

function scopeItems() {
  return S.route.cid ? S.items.filter((i) => i.collection_id === S.route.cid) : S.items;
}

const NONE_YET = { music: 'Aucun CD', screen: 'Aucun film ni série TV', movie: 'Aucun film', tv: 'Aucune série TV', videogame: 'Aucun jeu vidéo', boardgame: 'Aucun jeu de société', book: 'Aucun livre', other: 'Aucun objet' };
const activeFilters = () => ['tag', 'status', 'work', 'read', 'steelbook'].filter((k) => S.f[k]).length;
const doneWord = (items) => {
  const types = new Set(items.map((i) => i.media_type));
  return types.size === 1 ? typeOf([...types][0]).dones : 'lus / vus';
};

function renderLibrary() {
  const view = $('#view');
  const col = S.route.cid ? colById()[S.route.cid] : null;
  if (S.route.cid && !col) { location.hash = '#/'; return; }
  const scope = scopeItems();
  const tags = tagOptions(scope);
  if (S.f.tag && !tags.some(([t]) => t === S.f.tag)) S.f.tag = '';
  const read = scope.filter((i) => i.read).length;
  const sub = [col?.description, `${fmtNum(scope.length)} objet${scope.length > 1 ? 's' : ''}`,
    scope.length ? `${fmtNum(read)} ${doneWord(scope)} (${Math.round((read / scope.length) * 100)} %)` : '',
    col?.share_token ? 'partagée' : ''].filter(Boolean).map(esc).join(' · ');
  const hasDiscs = scope.some((i) => typeOf(i.media_type).disc);
  const n = activeFilters();
  view.innerHTML = `
    <div class="page-head">
      <div><h1>${col ? esc(col.name) : 'Toute la bibliothèque'}</h1><div class="sub">${sub}</div></div>
      ${col ? `<div style="display:flex;gap:8px"><button class="btn small" data-act="edit-collection">${icon('share')} Partager</button><button class="btn small" data-act="edit-collection">${icon('edit')} Modifier</button></div>` : ''}
    </div>
    ${scope.length ? `${typeTabsHTML(filterItems(scope, { ...S.f, type: '', kind: '' }), S.f.type)}
    <div class="toolbar">
      ${kindChipsHTML(filterItems(scope, { ...S.f, type: '', kind: '' }), S.f.type, S.f.kind)}
      <span class="grow"></span>
      <button class="btn small ${n ? 'primary' : ''}" data-toggle-filters aria-expanded="${S.showFilters}">${icon('filter')} Filtres${n ? ` (${n})` : ''}</button>
      ${sortSelectHTML(S.f.sort, S.f.type)}
      <div class="seg"><button data-view="grid" class="${S.view === 'grid' ? 'on' : ''}" aria-label="Vignettes">${icon('grid')}</button><button data-view="list" class="${S.view === 'list' ? 'on' : ''}" aria-label="Liste">${icon('list')}</button></div>
    </div>
    <div class="filter-panel ${S.showFilters ? '' : 'hidden'}">
      ${tags.length ? `<label class="field">Tag<select class="input" data-filter="tag"><option value="">Tous</option>${tags.map(([t, c]) => `<option value="${esc(t)}" ${S.f.tag === t ? 'selected' : ''}>#${esc(t)} (${c})</option>`).join('')}</select></label>` : ''}
      <label class="field">Possession<select class="input" data-filter="status"><option value="">Tous</option>${Object.entries(STATUSES).map(([k, s]) => `<option value="${k}" ${S.f.status === k ? 'selected' : ''}>${s.label}</option>`).join('')}</select></label>
      <label class="field">Statut de l’œuvre<select class="input" data-filter="work"><option value="">Tous</option>${Object.entries(WORK_STATUSES).map(([k, l]) => `<option value="${k}" ${S.f.work === k ? 'selected' : ''}>${l}</option>`).join('')}<option value="unknown" ${S.f.work === 'unknown' ? 'selected' : ''}>Inconnu</option></select></label>
      <label class="field">Lu / vu<select class="input" data-filter="read"><option value="">Tous</option><option value="read" ${S.f.read === 'read' ? 'selected' : ''}>Lus / vus</option><option value="unread" ${S.f.read === 'unread' ? 'selected' : ''}>Pas encore</option></select></label>
      ${hasDiscs || S.f.steelbook ? `<label class="toggle"><input type="checkbox" data-filter="steelbook" ${S.f.steelbook ? 'checked' : ''}><span class="track"></span>Steelbook uniquement</label>` : ''}
      ${n ? '<button class="btn small ghost" data-reset-filters>Réinitialiser</button>' : ''}
    </div>` : ''}
    <div id="results"></div>`;
  renderResults();
}

function renderResults() {
  const box = $('#results');
  if (!box) return;
  const scope = scopeItems();
  if (!scope.length) {
    box.innerHTML = `<div class="empty"><div class="big-ico">${icon('scan')}</div>
      <h2>${S.collections.length ? 'Cette collection est vide' : 'Crée ta première collection'}</h2>
      <p>Scanne un code-barres (ISBN, EAN, UPC) ou cherche un titre : la fiche se remplit toute seule.</p>
      ${S.collections.length
        ? `<button class="btn primary big" data-act="scan">${icon('scan')} Scanner un code-barres</button> <button class="btn big" data-act="add">${icon('search')} Chercher un titre</button>`
        : `<button class="btn primary big" data-act="new-collection">${icon('plus')} Nouvelle collection</button>`}
    </div>`;
    return;
  }
  const items = filterItems(scope, S.f);
  const sort = sortOf(S.f.sort, S.f.type);
  const shown = S.f.kind || S.f.type;  // "Films & séries" filtered on TV series: the TV series
  const tabEmpty = shown && !scope.some((i) => tabTypes(shown).includes(i.media_type));
  const look = tabLook(shown);
  box.innerHTML = items.length
    ? itemsHTML(items, S.view, colById(), { sortFn: sort.fn, expanded: S.expanded, editable: true, sections: sort.section })
    : tabEmpty
      ? `<div class="empty"><div class="big-ico" style="--tc:${look.color}">${icon(look.icon)}</div><h2>${NONE_YET[shown] || 'Rien'} pour l’instant</h2>
          <p>Scanne un code-barres ou cherche un titre : la fiche se remplit toute seule.</p>
          <button class="btn primary big" data-act="scan">${icon('scan')} Scanner</button> <button class="btn big" data-act="add">${icon('search')} Chercher</button></div>`
      : `<div class="empty"><h2>Aucun résultat</h2><p>Essaie un autre mot-clé ou retire un filtre.</p></div>`;
}

async function onViewClick(e) {
  const t = e.target;
  const tab = t.closest('.type-tabs [data-type]');
  if (tab) {
    S.f.type = tab.dataset.type;
    S.f.kind = '';
    store.set('tab', S.f.type);
    renderLibrary();
    $('.type-tabs .on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return;
  }
  const kind = t.closest('[data-kind]');
  if (kind) {
    S.f.kind = kind.dataset.kind;
    store.set('tab', S.f.kind || S.f.type);
    renderLibrary();
    return;
  }
  if (t.closest('[data-toggle-filters]')) { S.showFilters = !S.showFilters; renderLibrary(); return; }
  if (t.closest('[data-reset-filters]')) { Object.assign(S.f, EMPTY_FILTERS); renderLibrary(); return; }
  const viewBtn = t.closest('[data-view]');
  if (viewBtn) { S.view = viewBtn.dataset.view; store.set('view', S.view); renderLibrary(); return; }

  const toggle = t.closest('[data-read-toggle]');
  if (toggle) {
    e.stopPropagation();
    const item = S.items.find((i) => i.id === Number(toggle.dataset.readToggle));
    upsert(await api(`/api/items/${item.id}`, { method: 'PATCH', body: { read: !item.read } }));
    return;
  }
  const seriesRead = t.closest('[data-series-read]');
  if (seriesRead) {
    const updated = await api(`/api/works/${seriesRead.dataset.seriesRead}/read`, { method: 'POST', body: { read: seriesRead.dataset.value === '1' } });
    replaceItems(updated);
    return;
  }
  const rename = t.closest('[data-series-rename]');
  if (rename) {
    const wid = Number(rename.dataset.seriesRename);
    const sib = S.items.find((i) => i.work_id === wid);
    const current = sib?.series || '';
    const label = seriesLabel(sib?.media_type);
    const name = prompt(`Nouveau nom de la ${label.toLowerCase()}`, current);
    if (!name || name.trim() === current) return;
    const updated = await api(`/api/works/${wid}/rename`, { method: 'POST', body: { name } });
    S.expanded.delete(wid);
    if (updated[0]) S.expanded.add(updated[0].work_id);
    S.items = S.items.filter((i) => i.work_id !== wid);
    replaceItems(updated);
    toast(`${label} renommée`);
    return;
  }
  const series = t.closest('[data-series]');
  if (series) {
    const wid = Number(series.dataset.series);
    const opening = !S.expanded.has(wid);
    if (opening) S.expanded.add(wid); else S.expanded.delete(wid);
    renderResults();
    if (opening) $(`[data-panel="${wid}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  const card = t.closest('[data-id]');
  if (card) openItem(Number(card.dataset.id));
}

async function onViewChange(e) {
  const t = e.target;
  if (t.id === 'f-sort') { S.f.sort = t.value; store.set('order', t.value); renderResults(); return; }
  if (t.dataset.filter) {
    S.f[t.dataset.filter] = t.type === 'checkbox' ? t.checked : t.value;
    renderLibrary();
    return;
  }
  if (t.dataset.workStatus) {
    const wid = Number(t.dataset.workStatus);
    await api(`/api/works/${wid}`, { method: 'PATCH', body: { status: t.value || null } });
    S.items = S.items.map((i) => (i.work_id === wid ? { ...i, work_status: t.value || null, work_status_auto: false } : i));
    render();
    toast('Statut mis à jour pour tous les profils');
  }
}

function upsert(item) {
  S.items = [item, ...S.items.filter((i) => i.id !== item.id)];
  // The work status is shared: refresh it on the item's siblings.
  S.items = S.items.map((i) => (i.work_id === item.work_id ? { ...i, work_status: item.work_status } : i));
  render();
}

function replaceItems(updated) {
  const ids = new Set(updated.map((i) => i.id));
  S.items = [...updated, ...S.items.filter((i) => !ids.has(i.id))];
  render();
}

// ------------------------------------------------------------------ item detail

function openItem(id) {
  const m = openModal();
  const draw = () => {
    const item = S.items.find((i) => i.id === id);
    if (!item) return;
    m.setTitle(typeOf(item.media_type).label);
    m.body.innerHTML = detailHTML(item, { collectionName: colById()[item.collection_id]?.name, editable: true });
    m.setFoot(`<button class="btn danger left" data-del>${icon('trash')} Supprimer</button>
      <button class="btn primary" data-edit>${icon('edit')} Modifier</button>`);

    $('[data-read]', m.body).addEventListener('click', async () => {
      upsert(await api(`/api/items/${id}`, { method: 'PATCH', body: { read: !item.read } }));
      draw();
    });
    $$('[data-rate]', m.body).forEach((b) => b.addEventListener('click', async () => {
      const n = Number(b.dataset.rate);
      upsert(await api(`/api/items/${id}`, { method: 'PATCH', body: { rating: item.rating === n ? 0 : n } }));
      draw();
    }));
    $('[data-cover-file]', m.body)?.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        upsert(await api(`/api/items/${id}/cover`, { method: 'PUT', body: await shrinkImage(file) }));
        draw();
        toast('Couverture mise à jour');
      } catch (err) {
        toast(err.message, true);
      }
    });
    $('[data-edit]', m.foot).onclick = () => openForm(item, { onSaved: () => draw() });
    $('[data-del]', m.foot).onclick = async () => {
      if (!confirm(`Supprimer « ${item.title} » ?`)) return;
      await api(`/api/items/${id}`, { method: 'DELETE' });
      S.items = S.items.filter((i) => i.id !== id);
      m.close();
      render();
      toast('Supprimé');
    };
  };
  draw();
}

// ------------------------------------------------------------------ item form (create / edit)

function tagWidget(el, initialTags) {
  const tags = [...initialTags];
  const suggestions = tagOptions(S.items).map(([t]) => t);
  const listId = `tags-${Math.random().toString(36).slice(2)}`;
  const draw = () => {
    el.innerHTML = `${tags.map((t, i) => `<span class="tag">#${esc(t)}<button type="button" data-rm="${i}" aria-label="Retirer">${icon('x')}</button></span>`).join('')}
      <input list="${listId}" placeholder="${tags.length ? '' : 'ajouter un tag puis Entrée'}" aria-label="Ajouter un tag" enterkeyhint="done">
      <datalist id="${listId}">${suggestions.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>`;
  };
  const add = (raw) => {
    for (const part of raw.split(',')) {
      const t = part.trim().replace(/^#/, '').toLowerCase();
      if (t && !tags.includes(t)) tags.push(t);
    }
  };
  el.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { tags.splice(Number(rm.dataset.rm), 1); draw(); }
    $('input', el).focus();
  });
  el.addEventListener('keydown', (e) => {
    const input = e.target;
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (input.value.trim()) { add(input.value); draw(); $('input', el).focus(); }
    } else if (e.key === 'Backspace' && !input.value && tags.length) {
      tags.pop(); draw(); $('input', el).focus();
    }
  });
  el.addEventListener('change', (e) => {
    if (e.target.value && suggestions.includes(e.target.value.trim())) { add(e.target.value); draw(); $('input', el).focus(); }
  });
  draw();
  return { get: () => { const pending = $('input', el).value; if (pending.trim()) add(pending); return tags; } };
}

function formHTML(d, formId) {
  const t = typeOf(d.media_type);
  const extra = new Set(t.extra);
  const disc = !!t.disc;
  const v = (k) => esc(d[k] ?? '');
  const input = (name, label, attrs = '') => `<label class="field ${attrs.includes('full') ? 'full' : ''}">${label}<input class="input" name="${name}" value="${v(name)}" ${attrs.replace('full', '')}></label>`;
  // A series belongs to one type: suggest the sagas when adding a film, the manga series for a book.
  const seriesNames = [...new Set(S.items.filter((i) => i.media_type === d.media_type).map((i) => i.series).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  return `<form id="${formId}" autocomplete="off">
    <div class="cover-edit">
      <div id="cover-preview">${coverHTML(d)}</div>
      <div class="grow">
        <label class="field">Type<select class="input" name="media_type">${typeEntries().map(([k, x]) => `<option value="${k}" ${d.media_type === k ? 'selected' : ''}>${x.label}</option>`).join('')}</select></label>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <label class="btn small">${icon('camera')} Photo de couverture<input type="file" accept="image/*" data-cover-file hidden></label>
          ${d.cover ? `<button type="button" class="btn small ghost" data-rm-cover>Retirer l’image</button>` : ''}
          <label class="toggle"><input type="checkbox" name="read" ${d.read ? 'checked' : ''}><span class="track"></span>${t.done}</label>
        </div>
      </div>
    </div>
    <div class="form-grid" style="margin-top:16px">
      ${input('title', 'Titre *', 'full required')}
      ${input('subtitle', 'Sous-titre / titre original', 'full')}
      <label class="field">${seriesLabel(d.media_type)}<input class="input" name="series" value="${v('series')}" list="${formId}-series" placeholder="${esc(t.seriesHint || 'Ex. One Piece')}"><datalist id="${formId}-series">${seriesNames.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label>
      ${t.volumes === false ? '' : `<label class="field">Tome / numéro<input class="input" name="volume" value="${esc(fmtVolume(d.volume))}" inputmode="decimal" placeholder="1"></label>`}
      <label class="field">Statut de l’œuvre<select class="input" name="work_status"><option value="">Inconnu</option>${Object.entries(WORK_STATUSES).map(([k, l]) => `<option value="${k}" ${d.work_status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${disc ? `<label class="field">Steelbook<select class="input" name="steelbook"><option value="">Inconnu</option><option value="1" ${d.steelbook === 1 ? 'selected' : ''}>Oui</option><option value="0" ${d.steelbook === 0 ? 'selected' : ''}>Non</option></select></label>` : '<span></span>'}
      ${input('creators', t.creator)}
      ${input('publisher', t.publisher)}
      ${input('year', 'Année', 'inputmode="numeric" maxlength="4"')}
      ${input('format', d.media_type === 'videogame' ? 'Plateforme' : 'Format', `placeholder="${esc(t.format)}"`)}
      ${disc ? input('cast_members', 'Casting', 'full placeholder="Acteurs principaux"') : ''}
      ${extra.has('pages') ? input('pages', 'Pages', 'inputmode="numeric"') : ''}
      ${extra.has('runtime') ? input('runtime', 'Durée (minutes)', 'inputmode="numeric"') : ''}
      ${extra.has('players') ? input('players', 'Joueurs', 'placeholder="2-4"') : ''}
      ${extra.has('playtime') ? input('playtime', 'Durée de partie', 'placeholder="45 min"') : ''}
      ${input('genre', 'Genre')}
      ${input('language', 'Langue')}
      ${input('barcode', 'Code-barres / ISBN', 'inputmode="numeric"')}
      ${input('location', 'Emplacement', 'placeholder="Salon, étagère 2…"')}
      <label class="field">Collection<select class="input" name="collection_id">${S.collections.map((c) => `<option value="${c.id}" ${d.collection_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="field">Possession<select class="input" name="status">${Object.entries(STATUSES).map(([k, s]) => `<option value="${k}" ${d.status === k ? 'selected' : ''}>${s.label}</option>`).join('')}</select></label>
      <label class="field full ${d.status === 'lent' ? '' : 'hidden'}" data-loan>Prêté à<input class="input" name="loaned_to" value="${v('loaned_to')}" placeholder="Nom de la personne"></label>
      ${input('price', 'Prix (€)', 'inputmode="decimal"')}
      <div class="field">Note<span class="rate" data-rating="${d.rating || 0}">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" class="${n <= (d.rating || 0) ? 'on' : ''}" aria-label="${n} étoile${n > 1 ? 's' : ''}">★</button>`).join('')}</span></div>
      <div class="field full">Tags<div class="tag-input" data-tags></div></div>
      <label class="field full">Notes personnelles<textarea class="input" name="notes" rows="3">${v('notes')}</textarea></label>
      <label class="field full">${disc ? 'Synopsis' : d.media_type === 'music' ? 'Pistes' : 'Description'}<textarea class="input" name="description" rows="4">${v('description')}</textarea></label>
      ${input('cover', 'URL de l’image de couverture', 'full placeholder="https://…"')}
      <input type="hidden" name="source_url" value="${v('source_url')}">
      <input type="hidden" name="external_id" value="${v('external_id')}">
    </div>
  </form>`;
}

/** Create an item; when the server finds it already in the library, ask first. Resolves null if the user backs off. */
async function createItem(body) {
  try {
    return await api('/api/items', { method: 'POST', body });
  } catch (err) {
    if (err.status !== 409 || !err.detail?.duplicates) throw err;
    if (!await confirmDuplicate(body.title, err.detail.duplicates)) return null;
    return api('/api/items', { method: 'POST', body: { ...body, allow_duplicate: true } });
  }
}

function confirmDuplicate(title, dups) {
  return new Promise((resolve) => {
    let add = false;
    // Resolved once the dialog is really gone (closing goes through history), so the form can close right after.
    const m = openModal({ title: 'Déjà dans ta bibliothèque', narrow: true, onClose: () => resolve(add) });
    const line = (d) => [d.series && d.series !== d.title ? `${d.series}${d.volume != null ? ` T${fmtVolume(d.volume)}` : ''}` : '',
      d.format, d.year, colById()[d.collection_id]?.name, d.status !== 'owned' ? STATUSES[d.status]?.label : ''].filter(Boolean).join(' · ');
    m.body.innerHTML = `<div class="notice warn">${icon('info')}<div>« ${esc(title)} » ressemble à ${dups.length > 1 ? `${dups.length} objets` : 'un objet'} que tu as déjà. Tu veux vraiment l’ajouter ?</div></div>
      <div class="candidates">${dups.map((d) => `<div class="cand static">${coverHTML(d)}
        <div style="min-width:0"><div class="t">${esc(d.title)}</div><div class="s">${esc(line(d))}</div><div class="s">${esc(d.barcode || '')}</div></div>
        <span class="src">${esc(typeOf(d.media_type).label)}</span></div>`).join('')}</div>`;
    m.setFoot(`<button class="btn" type="button" data-cancel>Annuler</button><button class="btn primary" type="button" data-add>Ajouter quand même</button>`);
    $('[data-cancel]', m.foot).onclick = () => m.close();
    $('[data-add]', m.foot).onclick = () => { add = true; m.close(); };
  });
}

let formSeq = 0;
function openForm(initialData, { onSaved } = {}) {
  const m = openModal({ title: initialData.id ? 'Modifier' : 'Nouvel objet' });
  const formId = `item-form-${++formSeq}`;
  let d = { status: 'owned', rating: 0, tags: [], media_type: 'book', collection_id: S.collections[0]?.id, ...initialData };
  let pendingCover = null;
  let tags;

  const read = () => {
    const form = $(`#${formId}`);
    const data = Object.fromEntries(new FormData(form));
    data.collection_id = Number(data.collection_id);
    data.rating = Number($('[data-rating]', form).dataset.rating);
    data.read = form.read.checked;
    data.tags = tags.get();
    data.work_status = data.work_status || null;
    if ('steelbook' in data) data.steelbook = data.steelbook === '' ? null : Number(data.steelbook);
    if (typeOf(data.media_type).volumes === false) data.volume = null;  // a book turned into a film drops its tome
    return data;
  };
  const draw = () => {
    m.body.innerHTML = formHTML(d, formId);
    const form = $(`#${formId}`);
    tags = tagWidget($('[data-tags]', form), d.tags || []);
    if (pendingCover) $('#cover-preview .cover', form).innerHTML = `<img src="${URL.createObjectURL(pendingCover)}" alt="">`;
    form.media_type.addEventListener('change', () => { d = { ...d, ...read() }; draw(); });
    form.status.addEventListener('change', () => $('[data-loan]', form).classList.toggle('hidden', form.status.value !== 'lent'));
    form.cover.addEventListener('change', () => { pendingCover = null; d = { ...d, ...read() }; draw(); });
    // Picking an existing series pre-fills its shared status.
    form.series.addEventListener('change', () => {
      const sib = S.items.find((i) => i.series && i.series.toLowerCase() === form.series.value.trim().toLowerCase());
      if (sib) form.work_status.value = sib.work_status || '';
    });
    $('[data-rm-cover]', form)?.addEventListener('click', () => { pendingCover = null; d = { ...read(), cover: '' }; draw(); });
    $('[data-cover-file]', form).addEventListener('change', async (e) => {
      if (!e.target.files[0]) return;
      pendingCover = await shrinkImage(e.target.files[0]);
      $('#cover-preview .cover', form).innerHTML = `<img src="${URL.createObjectURL(pendingCover)}" alt="">`;
    });
    $$('[data-star]', form).forEach((b) => b.addEventListener('click', () => {
      const box = $('[data-rating]', form);
      const n = Number(b.dataset.star) === Number(box.dataset.rating) ? 0 : Number(b.dataset.star);
      box.dataset.rating = n;
      $$('[data-star]', box).forEach((s) => s.classList.toggle('on', Number(s.dataset.star) <= n));
    }));
    form.addEventListener('submit', save);
  };

  async function save(e) {
    e.preventDefault();
    const btn = $('[type=submit]', m.foot);
    const body = read();
    if (!body.title.trim()) return toast('Le titre est obligatoire', true);
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner" style="width:16px;height:16px;border-width:2px"></span> Enregistrement…';
    try {
      let item = initialData.id
        ? await api(`/api/items/${initialData.id}`, { method: 'PATCH', body })
        : await createItem(body);
      if (!item) {  // already in the library: the user kept the form open
        btn.disabled = false;
        btn.textContent = 'Enregistrer';
        return;
      }
      if (pendingCover) item = await api(`/api/items/${item.id}/cover`, { method: 'PUT', body: pendingCover });
      if (item.series) S.expanded.add(item.work_id);
      upsert(item);
      toast(initialData.id ? 'Modifications enregistrées' : `Ajouté : ${item.title}`);
      if (onSaved?.(item) !== 'closed') m.close();
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false;
      btn.textContent = 'Enregistrer';
    }
  }

  draw();
  m.setFoot(`<button class="btn" type="button" data-cancel>Annuler</button><button class="btn primary" type="submit" form="${formId}">Enregistrer</button>`);
  $('[data-cancel]', m.foot).onclick = () => m.close();
  if (!initialData.id && !initialData.title) setTimeout(() => $(`#${formId}`).title.focus(), 50);
}

// ------------------------------------------------------------------ add flow: scan / search / manual

const WARNINGS = {
  upc_limit: 'Limite gratuite d’UPCitemdb atteinte pour aujourd’hui (100 recherches par jour). Les codes déjà scannés restent en cache : réessaie demain ou saisis la fiche à la main.',
  upc_error: 'UPCitemdb ne répond pas pour le moment.',
  tmdb_missing: 'Ajoute une clé TMDB gratuite (Profil, partage & réglages) pour récupérer synopsis, casting, réalisateur, genres et statut.',
  scandex_missing: 'Ajoute ton jeton ScanDex (Profil, partage & réglages) pour reconnaître les jeux vidéo à leur code-barres.',
};

function candidateHTML(c, i) {
  const line = [c.series ? `${c.series}${c.volume != null ? ' T' + fmtVolume(c.volume) : ''}` : '', c.creators, c.year, c.format, c.publisher].filter(Boolean).join(' · ');
  const extras = [typeOf(c.media_type).label === c.format ? '' : typeOf(c.media_type).label, c.steelbook === 1 ? 'Steelbook' : '', WORK_STATUSES[c.work_status] || '', c.barcode || ''].filter(Boolean).join(' · ');
  return `<button class="cand" data-cand="${i}">${coverHTML(c)}
    <div style="min-width:0"><div class="t">${esc(c.title)}</div><div class="s">${esc(line)}</div><div class="s">${esc(extras)}</div></div>
    <span class="src">${esc(c.source)}</span></button>`;
}

function defaultCollection() {
  const ids = S.collections.map((c) => c.id);
  const wanted = [S.route.cid, Number(store.get(`lastCollection.${S.profile.id}`, 0))].find((id) => ids.includes(id));
  return wanted || ids[0];
}

function openAdd(tab) {
  if (!S.collections.length) return openCollectionForm();
  let scanGen = 0;
  const m = openModal({ title: 'Ajouter', onClose: () => { scanGen++; stopCamera(); } });
  let stop = null;
  let busy = false;
  const live = canLiveScan();
  const colType = colById()[defaultCollection()]?.media_type;
  // Adding from the CD tab: a CD; from "Films & séries": a film, unless TV series are picked.
  const tabType = S.route.name === 'library' ? (S.f.kind || tabTypes(S.f.type)[0] || null) : null;
  const state = {
    tab,
    type: tabType || (TYPES[colType] ? colType : store.get('lastType', 'book')),
    hint: tabType || store.get('hint', ''),
    batch: store.get('batch', '0') === '1',
  };

  function stopCamera() { stop?.(); stop = null; }

  m.body.innerHTML = `
    <label class="field" style="margin-bottom:14px">Ajouter dans la collection
      <select class="input" id="add-col">${S.collections.map((c) => `<option value="${c.id}" ${c.id === defaultCollection() ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <div class="tabs" role="tablist">
      <button data-tab="scan">${icon('scan')} <span class="lbl-long">Code-barres</span><span class="lbl-short">Scan</span></button>
      <button data-tab="search">${icon('search')} Recherche</button>
      <button data-tab="manual">${icon('edit')} Manuel</button>
    </div>
    <div id="pane"></div>`;
  const pane = $('#pane', m.body);
  const colSel = $('#add-col', m.body);
  colSel.addEventListener('change', () => store.set(`lastCollection.${S.profile.id}`, colSel.value));
  $$('[data-tab]', m.body).forEach((b) => b.addEventListener('click', () => { state.tab = b.dataset.tab; show(); }));

  function show() {
    scanGen++;
    stopCamera();
    busy = false;
    $$('[data-tab]', m.body).forEach((b) => b.classList.toggle('on', b.dataset.tab === state.tab));
    ({ scan: scanPane, search: searchPane, manual: manualPane })[state.tab]();
  }

  function pick(c) {
    stopCamera();
    store.set('lastType', c.media_type);
    openForm({ ...c, collection_id: Number(colSel.value), status: 'owned', rating: 0, tags: [] }, {
      onSaved: () => {
        store.set(`lastCollection.${S.profile.id}`, colSel.value);
        if (state.tab === 'scan' && state.batch) { setTimeout(scanPane, 0); return undefined; }
        m.close(); // closes the form above it too
        return 'closed';
      },
    });
  }

  function showCandidates(box, cands, header = '') {
    box.innerHTML = `${header}<div class="candidates">${cands.map(candidateHTML).join('')}</div>`;
    $$('[data-cand]', box).forEach((b) => b.addEventListener('click', () => pick(cands[Number(b.dataset.cand)])));
  }

  // ---- scan
  function scanPane() {
    busy = false;
    const gen = ++scanGen;
    pane.innerHTML = `<div class="scan-zone">
      ${live
        ? `<div class="video-wrap"><video muted playsinline></video><div class="aim"></div></div><p class="muted" style="margin:0;font-size:.88rem">Détection automatique : vise le code-barres.</p>`
        : `<div class="photo-scan">
            <label class="btn primary big">${icon('camera')} Photographier le code-barres<input type="file" accept="image/*" capture="environment" data-photo hidden></label>
            <p>Cadre le code-barres de près, bien net et sans reflet : il est lu et recherché automatiquement.</p></div>`}
      <div class="or">ou tape le code</div>
      <form class="code-entry"><input class="input" name="code" inputmode="numeric" placeholder="ex. 9782070612758" autocomplete="off" aria-label="Code-barres"><button class="btn">Chercher</button></form>
      <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;justify-content:center">
        <label class="field" style="flex-direction:row;align-items:center;gap:8px">Type
          <select class="input" id="hint" style="width:auto;height:32px"><option value="">Auto</option>${typeEntries().map(([k, t]) => `<option value="${k}" ${state.hint === k ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label>
        <label class="toggle"><input type="checkbox" id="batch" ${state.batch ? 'checked' : ''}><span class="track"></span>Scan en série</label>
        ${live ? `<label class="btn small ghost">${icon('image')} Depuis une photo<input type="file" accept="image/*" data-photo hidden></label>` : ''}
      </div>
    </div>
    <div id="scan-results"></div>`;
    const results = $('#scan-results', pane);
    $('#hint', pane).addEventListener('change', (e) => { state.hint = e.target.value; store.set('hint', state.hint); });
    $('#batch', pane).addEventListener('change', (e) => { state.batch = e.target.checked; store.set('batch', state.batch ? '1' : '0'); });
    $('.code-entry', pane).addEventListener('submit', (e) => {
      e.preventDefault();
      const code = e.target.code.value.replace(/[^0-9Xx]/g, '');
      if (code.length >= 8) found(code);
      else toast('Code trop court (8 chiffres minimum)', true);
    });
    $('[data-photo]', pane).addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      results.innerHTML = '<div class="loading"><span class="spinner"></span>Lecture du code-barres…</div>';
      try {
        const code = await decodeFile(file);
        if (code) found(code);
        else results.innerHTML = `<div class="notice warn">${icon('info')}<div>Code-barres illisible sur cette photo. Rapproche-toi, évite les reflets et le flou, ou tape le code à la main.</div></div>`;
      } catch (err) {
        results.innerHTML = `<div class="notice warn">${icon('info')}<div>${esc(err.message)}</div></div>`;
      }
    });
    if (live) {
      startLive($('video', pane), (code) => found(code)).then((s) => {
        if (busy || gen !== scanGen) s(); else stop = s;
      }).catch((err) => {
        $('.video-wrap', pane).outerHTML = `<div class="notice warn">${icon('info')}<div>Caméra indisponible (${esc(err.message || err.name)}). Utilise « Depuis une photo » ou tape le code.</div></div>`;
      });
    }

    async function found(code) {
      if (busy) return;
      busy = true;
      stopCamera();
      beep();
      results.innerHTML = `<div class="loading"><span class="spinner"></span>Recherche de ${esc(code)}…</div>`;
      const bare = code.replace(/^0+/, '');
      const dups = S.items.filter((i) => i.barcode && i.barcode.replace(/^0+/, '') === bare);
      let cands = [];
      let warnings = [];
      try {
        ({ candidates: cands, warnings } = await api(`/api/lookup/barcode/${encodeURIComponent(code)}?type=${state.hint}`));
      } catch (err) {
        toast(err.message, true);
      }
      const header = `<div class="notice" style="justify-content:space-between;align-items:center">
          <span>Code <b>${esc(code)}</b> · ${cands.length ? `${cands.length} résultat${cands.length > 1 ? 's' : ''} : choisis le bon` : 'aucune fiche trouvée'}</span>
          <button class="btn small" data-rescan>${icon('scan')} Scanner un autre</button></div>
        ${dups.length ? `<div class="notice warn" style="margin-top:8px">${icon('info')}<div><b>Déjà dans ta bibliothèque</b> : ${dups.map((d) => `${esc(d.title)}${d.volume != null ? ` (T${esc(fmtVolume(d.volume))})` : ''} · ${esc(colById()[d.collection_id]?.name || '')}`).join(', ')}</div></div>` : ''}
        ${warnings.map((w) => `<div class="notice ${w === 'tmdb_missing' ? '' : 'warn'}" style="margin-top:8px">${icon('info')}<div>${WARNINGS[w] || esc(w)}</div></div>`).join('')}`;
      showCandidates(results, cands, header);
      results.insertAdjacentHTML('beforeend', `<div style="margin-top:12px;text-align:center"><button class="btn" data-manual>${icon('edit')} ${cands.length ? 'Aucun ne correspond : saisir à la main' : 'Saisir la fiche à la main'}</button></div>`);
      $('[data-rescan]', results).onclick = () => scanPane();
      $('[data-manual]', results).onclick = () => pick({ media_type: state.hint || state.type, barcode: code, title: '' });
      results.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  // ---- search by title
  function searchPane() {
    // One chip per library tab: "Films & séries" searches TMDB for both (a TV series stays a TV series).
    const searchable = ['music', 'screen', 'videogame', 'boardgame', 'book'];
    const chipLabel = (k) => TAB_GROUPS[k]?.plural || TYPES[k].label;
    if (!searchable.includes(tabOf(state.type))) state.type = 'music';
    if (TAB_GROUPS[tabOf(state.type)]) state.type = tabTypes(tabOf(state.type))[0];
    pane.innerHTML = `
      <div class="chips" style="margin-bottom:12px">${searchable.map((k) => `<button class="chip ${tabOf(state.type) === k ? 'on' : ''}" data-stype="${tabTypes(k)[0]}"><span class="dot" style="background:var(--t-${tabTypes(k)[0]})"></span>${chipLabel(k)}</button>`).join('')}</div>
      <form class="code-entry" id="q-form" style="max-width:none"><input class="input" name="q" placeholder="Titre, auteur, artiste…" autocomplete="off" enterkeyhint="search" aria-label="Recherche"><button class="btn primary">${icon('search')} Chercher</button></form>
      <form class="discogs-id" id="dg-form" ${state.type === 'music' ? '' : 'hidden'}>
        <label for="dg-id">ID Discogs</label>
        <input class="input" id="dg-id" placeholder="249504, m13814 ou lien discogs.com" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go">
        <button class="btn">Trouver</button></form>
      <div id="search-results"></div>`;
    const results = $('#search-results', pane);
    const form = $('#q-form', pane);
    const dgForm = $('#dg-form', pane);
    // A CD by its Discogs release or master ID: the exact pressing, when the title search lists too many.
    dgForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ref = $('#dg-id', pane).value.trim();
      if (!ref) return;
      results.innerHTML = '<div class="loading"><span class="spinner"></span>Recherche sur Discogs…</div>';
      try {
        const r = await api(`/api/lookup/discogs?id=${encodeURIComponent(ref)}`);
        if (r.candidates.length) showCandidates(results, r.candidates);
        else results.innerHTML = `<div class="notice" style="margin-top:14px">${icon('info')}<div>Aucune fiche Discogs pour « ${esc(ref)} ». Le numéro figure dans l’adresse de la page discogs.com et en haut à droite (« Release [r249504] »).</div></div>`;
      } catch (err) {
        results.innerHTML = `<div class="notice warn" style="margin-top:14px">${icon('info')}<div>${esc(err.message)}</div></div>`;
      }
    });
    $$('[data-stype]', pane).forEach((b) => b.addEventListener('click', () => {
      state.type = b.dataset.stype;
      store.set('lastType', state.type);
      $$('[data-stype]', pane).forEach((x) => x.classList.toggle('on', x === b));
      dgForm.hidden = state.type !== 'music';
      if (form.q.value.trim()) form.requestSubmit();
    }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = form.q.value.trim();
      if (!q) return;
      results.innerHTML = '<div class="loading"><span class="spinner"></span>Recherche…</div>';
      try {
        const r = await api(`/api/lookup/search?type=${state.type}&q=${encodeURIComponent(q)}`);
        if (r.missing_key) {
          results.innerHTML = `<div class="notice warn" style="margin-top:14px">${icon('info')}<div>La recherche de ${TYPES[state.type].plural.replace(/^./, (c) => c.toLowerCase())} par titre nécessite une clé gratuite <code>${r.missing_key}</code> (voir <a href="#/partage">Profil, partage & réglages</a>). En attendant, scanne le code-barres ou saisis la fiche à la main.</div></div>`;
        } else if (!r.candidates.length) {
          results.innerHTML = `<div class="notice" style="margin-top:14px">${icon('info')}<div>Aucun résultat pour « ${esc(q)} ».</div></div>`;
        } else {
          showCandidates(results, r.candidates);
        }
        results.insertAdjacentHTML('beforeend', `<div style="margin-top:12px;text-align:center"><button class="btn" data-manual>${icon('edit')} Saisir « ${esc(q)} » à la main</button></div>`);
        $('[data-manual]', results).onclick = () => pick({ media_type: state.type, title: q });
      } catch (err) {
        results.innerHTML = `<div class="notice warn">${esc(err.message)}</div>`;
      }
    });
    setTimeout(() => form.q.focus(), 50);
  }

  // ---- manual
  function manualPane() {
    pane.innerHTML = `<p class="muted" style="margin-top:0">Quel type d’objet ?</p>
      <div class="candidates">${typeEntries().map(([k, t]) => `<button class="cand" data-mtype="${k}" style="grid-template-columns:44px 1fr">
        <span class="type-pill" style="position:static;width:44px;height:44px;border-radius:12px;--tc:var(--t-${k})">${icon(t.icon)}</span><span class="t">${t.label}</span></button>`).join('')}</div>`;
    $$('[data-mtype]', pane).forEach((b) => b.addEventListener('click', () => pick({ media_type: b.dataset.mtype, title: '' })));
  }

  show();
}

// ------------------------------------------------------------------ collections

function openCollectionForm(col) {
  const m = openModal({ title: col ? 'Collection' : 'Nouvelle collection', narrow: true });
  let color = col?.color || COLORS[S.collections.length % COLORS.length];
  const draw = () => {
    const shareUrl = col?.share_token ? `${location.origin}/p/${col.share_token}` : '';
    m.body.innerHTML = `<form id="col-form" style="display:flex;flex-direction:column;gap:14px">
      <label class="field">Nom<input class="input" name="name" value="${esc(col?.name || '')}" required placeholder="Ex. BD, Jeux de la famille…"></label>
      <label class="field">Description<input class="input" name="description" value="${esc(col?.description || '')}" placeholder="Optionnel"></label>
      <label class="field">Type par défaut<select class="input" name="media_type"><option value="mixed">Mélangé</option>${typeEntries().map(([k, t]) => `<option value="${k}" ${col?.media_type === k ? 'selected' : ''}>${t.plural}</option>`).join('')}</select></label>
      <div class="field">Couleur<div class="colors">${COLORS.map((c) => `<button type="button" data-color="${c}" class="${c === color ? 'on' : ''}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div></div>
      ${col ? `<div class="panel" style="margin:0;padding:14px">
        <label class="toggle"><input type="checkbox" id="col-share" ${col.share_token ? 'checked' : ''}><span class="track"></span>Partager cette collection (lecture seule)</label>
        ${shareUrl ? `<div class="linkbox" style="margin-top:12px"><input class="input" readonly value="${esc(shareUrl)}" aria-label="Lien de partage"><button type="button" class="btn icon-only" data-copy="${esc(shareUrl)}" aria-label="Copier">${icon('copy')}</button><a class="btn icon-only" href="${esc(shareUrl)}" target="_blank" aria-label="Ouvrir">${icon('external')}</a></div>
          <p class="muted" style="font-size:.85rem;margin:8px 0 0">Les notes perso, le prix, l’emplacement, les prêts et les lus / vus ne sont jamais visibles sur la page partagée.</p>` : ''}
      </div>` : ''}
    </form>`;
    $$('[data-color]', m.body).forEach((b) => b.addEventListener('click', () => {
      color = b.dataset.color;
      $$('[data-color]', m.body).forEach((x) => x.classList.toggle('on', x === b));
    }));
    $('[data-copy]', m.body)?.addEventListener('click', (e) => copyText(e.currentTarget.dataset.copy));
    $('#col-share', m.body)?.addEventListener('change', async (e) => {
      col = await api(`/api/collections/${col.id}`, { method: 'PATCH', body: { shared: e.target.checked } });
      replaceCollection(col);
      draw();
    });
    $('#col-form', m.body).addEventListener('submit', submit);
  };

  async function submit(e) {
    e.preventDefault();
    const form = $('#col-form', m.body);
    const body = { name: form.name.value, description: form.description.value, media_type: form.media_type.value, color };
    try {
      if (col) {
        replaceCollection(await api(`/api/collections/${col.id}`, { method: 'PATCH', body }));
        m.close();
      } else {
        const created = await api('/api/collections', { method: 'POST', body });
        S.collections.push(created);
        m.close();
        location.hash = `#/c/${created.id}`;
      }
      render();
    } catch (err) {
      toast(err.message, true);
    }
  }

  draw();
  m.setFoot(`${col ? `<button class="btn danger left" type="button" data-del>${icon('trash')} Supprimer</button>` : ''}
    <button class="btn" type="button" data-cancel>Annuler</button><button class="btn primary" type="submit" form="col-form">${col ? 'Enregistrer' : 'Créer'}</button>`);
  $('[data-cancel]', m.foot).onclick = () => m.close();
  $('[data-del]', m.foot)?.addEventListener('click', async () => {
    const n = countIn(col.id);
    if (!confirm(`Supprimer la collection « ${col.name} »${n ? ` et ses ${n} objet${n > 1 ? 's' : ''}` : ''} ? C’est définitif.`)) return;
    await api(`/api/collections/${col.id}`, { method: 'DELETE' });
    S.collections = S.collections.filter((c) => c.id !== col.id);
    S.items = S.items.filter((i) => i.collection_id !== col.id);
    m.close();
    location.hash = '#/';
    render();
    toast('Collection supprimée');
  });
}

function replaceCollection(col) {
  S.collections = S.collections.map((c) => (c.id === col.id ? col : c));
  render();
}

// ------------------------------------------------------------------ dashboard

function renderStats() {
  const view = $('#view');
  const cid = Number(S.statsCollection) || null;
  const items = cid ? S.items.filter((i) => i.collection_id === cid) : S.items;
  const cols = cid ? S.collections.filter((c) => c.id === cid) : S.collections;
  view.innerHTML = `<div class="page-head"><div style="display:flex;gap:12px;align-items:center">${avatar(S.profile, 'big')}<div><h1>Tableau de bord</h1><div class="sub">Les chiffres de ${esc(S.profile.name)}</div></div></div>
    <select class="input" id="stats-col" style="width:auto" aria-label="Collection"><option value="">Toutes les collections</option>${S.collections.map((c) => `<option value="${c.id}" ${cid === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
    ${statsHTML(items, cols)}`;
  fillColumns(view);
  $('#stats-col', view).addEventListener('change', (e) => { S.statsCollection = e.target.value; renderStats(); });
}

// ------------------------------------------------------------------ profile, sharing & settings

function renderShare() {
  const view = $('#view');
  const libUrl = `${location.origin}/p/${S.profile.library_token}`;
  const shared = S.collections.filter((c) => c.share_token);
  let color = S.profile.color;
  view.innerHTML = `<div class="page-head"><div><h1>Profil, partage & réglages</h1></div></div>
    <section class="panel">
      <h2>Mon profil</h2>
      <p>Chaque profil a sa bibliothèque et ses lus / vus. Le statut des œuvres (en cours, terminé…) est commun à tous.</p>
      <form id="me-form" class="profile-form">
        ${avatar(S.profile, 'big')}
        <label class="field" style="flex:1;min-width:160px">Nom<input class="input" name="name" value="${esc(S.profile.name)}" maxlength="40" required></label>
        <div class="field">Couleur<div class="colors">${COLORS.map((c) => `<button type="button" data-color="${c}" class="${c === color ? 'on' : ''}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div></div>
        <button class="btn">Enregistrer</button>
      </form>
      <form id="pin-form" class="profile-form" style="margin-top:14px" autocomplete="off">
        ${pinInput('current_pin', 'PIN actuel')}${pinInput('pin', 'Nouveau PIN')}${pinInput('pin2', 'Confirmer')}
        <button class="btn">${icon('lock')} Changer le PIN</button>
      </form>
      <div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap">
        <button class="btn" data-act="switch-profile">${icon('user')} Changer de profil</button>
        <button class="btn danger" data-delete-profile>${icon('trash')} Supprimer mon profil</button>
      </div>
    </section>
    <section class="panel">
      <h2>Bibliothèque en ligne</h2>
      <p>Une page publique, en lecture seule, qui regroupe toutes tes collections partagées. Les visiteurs peuvent chercher, filtrer, déplier les séries et consulter les fiches.</p>
      <div class="linkbox"><input class="input" readonly value="${esc(libUrl)}" aria-label="Lien de la bibliothèque"><button class="btn icon-only" data-copy="${esc(libUrl)}" aria-label="Copier">${icon('copy')}</button><a class="btn icon-only" href="${esc(libUrl)}" target="_blank" aria-label="Ouvrir">${icon('external')}</a><button class="btn" data-regen title="L’ancien lien cessera de fonctionner">${icon('refresh')} Nouveau lien</button></div>
      <p class="muted" style="font-size:.88rem;margin:10px 0 0">${shared.length ? `${shared.length} collection${shared.length > 1 ? 's' : ''} visible${shared.length > 1 ? 's' : ''} sur cette page.` : 'Aucune collection partagée pour l’instant : active le partage ci-dessous.'}</p>
    </section>
    <section class="panel">
      <h2>Collections partagées</h2>
      <p>Chaque collection partagée a aussi son propre lien. Notes perso, prix, emplacement, prêts et lus / vus restent privés.</p>
      ${S.collections.map((c) => {
        const url = c.share_token ? `${location.origin}/p/${c.share_token}` : '';
        return `<div class="share-row"><div class="name"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)} <span class="muted" style="font-weight:400">· ${fmtNum(countIn(c.id))}</span></div>
          <label class="toggle"><input type="checkbox" data-share="${c.id}" ${c.share_token ? 'checked' : ''}><span class="track"></span><span class="sr-only">Partager ${esc(c.name)}</span></label>
          ${url ? `<div class="linkbox"><input class="input" readonly value="${esc(url)}" aria-label="Lien de ${esc(c.name)}"><button class="btn icon-only" data-copy="${esc(url)}" aria-label="Copier">${icon('copy')}</button><a class="btn icon-only" href="${esc(url)}" target="_blank" aria-label="Ouvrir">${icon('external')}</a></div>` : ''}
        </div>`;
      }).join('')}
    </section>
    <section class="panel">
      <h2>Sources de données</h2>
      <p>Livres (Open Library, BnF, Google Books), statut des mangas (AniList), musique (MusicBrainz, iTunes), DVD / Blu-ray / 4K français (MyBluray, données DVDFr) et autres codes-barres (UPCitemdb, 100 par jour) fonctionnent sans clé ; les réponses sont mises en cache. Pour les films (synopsis, casting, réalisateur, statut), les jeux vidéo (ScanDex reconnaît les codes-barres, RAWG cherche par titre et complète les fiches) et les jeux de société, colle ici ta clé : elle est vérifiée auprès du service puis prise en compte tout de suite, sans redémarrage. Les clés servent à tous les profils.</p>
      <div id="keys-list"><div class="loading"><span class="spinner"></span>Chargement des clés…</div></div>
    </section>
    <section class="panel">
      <h2>Scanner avec le téléphone</h2>
      <p>${window.isSecureContext
        ? 'Connexion sécurisée : la caméra détecte les codes-barres en continu.'
        : 'L’app est servie en HTTP : les navigateurs interdisent la caméra en direct sur une page non chiffrée. Le scan passe donc par une photo, puis le code est lu et recherché automatiquement. La détection en continu s’activera d’elle-même si l’app est un jour servie en HTTPS.'}</p>
      <p style="margin:0">Astuce : sur le téléphone, ouvre le menu du navigateur → « Sur l’écran d’accueil » pour l’utiliser comme une app.</p>
    </section>
    <section class="panel">
      <h2>Export</h2>
      <p>Toute ta bibliothèque dans un fichier CSV (compatible Excel / LibreOffice).</p>
      <a class="btn" href="/api/export.csv" download>${icon('download')} Télécharger le CSV</a>
    </section>`;

  $$('#me-form [data-color]', view).forEach((b) => b.addEventListener('click', () => {
    color = b.dataset.color;
    $$('#me-form [data-color]', view).forEach((x) => x.classList.toggle('on', x === b));
  }));
  $('#me-form', view).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      S.profile = (await api('/api/me', { method: 'PATCH', body: { name: e.target.name.value, color } })).profile;
      renderShell();
      route();
      toast('Profil mis à jour');
    } catch (err) { toast(err.message, true); }
  });
  $('#pin-form', view).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!/^\d{4}$/.test(f.pin.value)) return toast('Le nouveau PIN doit comporter 4 chiffres', true);
    if (f.pin.value !== f.pin2.value) return toast('Les deux PIN ne correspondent pas', true);
    try {
      await api('/api/me', { method: 'PATCH', body: { pin: f.pin.value, current_pin: f.current_pin.value } });
      f.reset();
      toast('PIN changé');
    } catch (err) { toast(err.message, true); }
  });
  $('[data-delete-profile]', view).addEventListener('click', () => {
    const m = openModal({ title: 'Supprimer mon profil', narrow: true });
    m.body.innerHTML = `<form id="del-form" style="display:flex;flex-direction:column;gap:14px">
      <div class="notice warn">${icon('info')}<div>Ton profil, tes ${fmtNum(S.items.length)} objets, tes collections et tes lus / vus seront supprimés définitivement.</div></div>
      ${pinInput('pin', 'Tape ton PIN pour confirmer')}</form>`;
    m.setFoot(`<button class="btn" type="button" data-cancel>Annuler</button><button class="btn primary" style="background:var(--danger);border-color:var(--danger)" type="submit" form="del-form">Supprimer définitivement</button>`);
    $('[data-cancel]', m.foot).onclick = () => m.close();
    $('#del-form', m.body).addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/me/delete', { method: 'POST', body: { pin: e.target.pin.value } });
        m.close();
        location.hash = '#/';
        setTimeout(boot, 50);
      } catch (err) { toast(err.message, true); }
    });
  });
  loadKeys();
  $$('[data-copy]', view).forEach((b) => b.addEventListener('click', () => copyText(b.dataset.copy)));
  $$('[data-share]', view).forEach((t) => t.addEventListener('change', async () => {
    replaceCollection(await api(`/api/collections/${t.dataset.share}`, { method: 'PATCH', body: { shared: t.checked } }));
    toast(t.checked ? 'Collection partagée' : 'Partage désactivé');
  }));
  $('[data-regen]', view).addEventListener('click', async () => {
    if (!confirm('Créer un nouveau lien ? L’ancien ne fonctionnera plus.')) return;
    S.profile.library_token = (await api('/api/me/regenerate-link', { method: 'POST' })).library_token;
    renderShare();
    toast('Nouveau lien créé');
  });
}

// ------------------------------------------------------------------ API keys: paste, check, save

function keysHTML(keys) {
  return keys.map((k) => `<div class="key-card" data-key="${k.name}">
    <div class="key-head">
      <div><b>${esc(k.label)}</b> <code>${k.name}</code></div>
      <span class="key-state ${k.configured ? 'ok' : ''}">${k.configured
        ? `${icon('check')} ${k.source === 'app' ? 'Enregistrée' : 'Depuis .env'} · ${esc(k.masked)}` : 'Non configurée'}</span>
    </div>
    <form class="key-form" autocomplete="off">
      <input class="input" name="value" type="password" autocomplete="off" spellcheck="false" aria-label="${esc(k.label)}"
        placeholder="${k.configured ? 'Coller une nouvelle clé pour la remplacer' : 'Colle ta clé ici'}">
      <button type="button" class="btn" data-key-check>${icon('check')} Vérifier</button>
      <button class="btn primary">Enregistrer</button>
      ${k.source === 'app' ? `<button type="button" class="btn ghost danger" data-key-unset>${icon('x')} Retirer</button>` : ''}
    </form>
    <div class="key-result" role="status"></div>
    <div class="key-help">${esc(k.help)} · <a href="${esc(k.url)}" target="_blank" rel="noopener">obtenir une clé gratuite</a></div>
  </div>`).join('');
}

async function loadKeys(keys) {
  const box = $('#keys-list');
  if (!box) return;
  try {
    box.innerHTML = keysHTML(keys || await api('/api/keys'));
  } catch (err) {
    box.innerHTML = `<div class="notice warn">${esc(err.message)}</div>`;
    return;
  }
  for (const card of $$('.key-card', box)) {
    const name = card.dataset.key;
    const input = $('input', card);
    const result = $('.key-result', card);
    const show = (ok, message) => {
      result.className = `key-result ${ok === true ? 'ok' : ok === false ? 'err' : 'warn'}`;
      result.innerHTML = `${icon(ok === true ? 'check' : 'info')} ${esc(message)}`;
    };
    const busy = (btn, on) => { btn.disabled = on; card.classList.toggle('busy', on); };
    $('[data-key-check]', card).addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      busy(btn, true);
      try {
        const r = await api(`/api/keys/${name}/check`, { method: 'POST', body: { value: input.value } });
        show(r.ok, r.message);
      } catch (err) { show(false, err.message); }
      busy(btn, false);
    });
    $('form', card).addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!input.value.trim()) { show(false, 'Colle d’abord une clé'); return; }
      const btn = $('button.primary', card);
      busy(btn, true);
      result.className = 'key-result';
      result.innerHTML = '<span class="spinner" style="width:14px;height:14px;border-width:2px"></span> Vérification…';
      try {
        const r = await api(`/api/keys/${name}`, { method: 'PUT', body: { value: input.value } });
        S.session.keys = r.status;
        await loadKeys(r.keys);
        const fresh = $(`.key-card[data-key="${name}"] .key-result`);
        if (fresh) { fresh.className = 'key-result ok'; fresh.innerHTML = `${icon('check')} ${esc(r.message)} Enregistrée.`; }
        toast('Clé enregistrée');
      } catch (err) {
        show(false, err.message);
        busy(btn, false);
      }
    });
    $('[data-key-unset]', card)?.addEventListener('click', async () => {
      if (!confirm('Retirer cette clé de l’app ?')) return;
      const r = await api(`/api/keys/${name}`, { method: 'PUT', body: { value: '' } });
      S.session.keys = r.status;
      await loadKeys(r.keys);
      toast('Clé retirée');
    });
  }
}
