import {
  api, icon, esc, $, $$, fmtNum, filterItems, itemsHTML, typeTabsHTML, tagOptions, detailHTML, openModal, sortSelectHTML, typeOf,
  sortOf, WORK_STATUSES, kindChipsHTML,
} from './common.js';

const token = location.pathname.split('/').filter(Boolean).pop();
const root = $('#app');
const f = { q: '', type: '', kind: '', tag: '', status: '', work: '', sort: 'title', collection: null };
let data;
let view = 'grid';
const expanded = new Set();

load();

async function load() {
  try {
    data = await api(`/api/public/${encodeURIComponent(token)}`);
  } catch (err) {
    root.innerHTML = `<div class="empty" style="padding-top:18vh"><div class="big-ico">${icon('link')}</div><h2>Lien indisponible</h2><p>${esc(err.message)}</p></div>`;
    return;
  }
  document.title = `${data.title} · Billybrary`;
  render();
}

function scope() {
  return f.collection ? data.items.filter((i) => i.collection_id === f.collection) : data.items;
}

function render() {
  const cols = data.collections;
  const items = scope();
  const tags = tagOptions(items);
  const one = cols.length === 1 ? cols[0] : null;
  root.innerHTML = `<div class="main" style="min-height:100vh">
    <header class="topbar">
      <span class="brand" style="padding:0;font-size:1.05rem"><span class="logo">${icon('library')}</span><span class="hide-m">Billybrary</span></span>
      <div class="search">${icon('search')}<input class="input" type="search" id="q" placeholder="Rechercher dans ${one ? 'la collection' : 'la bibliothèque'}…" value="${esc(f.q)}" autocomplete="off"></div>
    </header>
    <main class="content" style="max-width:1400px;width:100%;margin:0 auto">
      <div class="page-head"><div>
        <h1>${esc(data.title)}</h1>
        <div class="sub">${[one?.description, `${fmtNum(data.items.length)} objet${data.items.length > 1 ? 's' : ''}`, cols.length > 1 ? `${cols.length} collections` : ''].filter(Boolean).map(esc).join(' · ')}</div>
      </div></div>
      ${cols.length > 1 ? `<div class="chips" id="cols" style="margin-bottom:12px">
        <button class="chip ${!f.collection ? 'on' : ''}" data-col="">Toutes</button>
        ${cols.map((c) => `<button class="chip ${f.collection === c.id ? 'on' : ''}" data-col="${c.id}"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)} <span class="count">${c.item_count}</span></button>`).join('')}
      </div>` : ''}
      ${data.items.length ? `${typeTabsHTML(items, f.type, { hideEmpty: true })}
      <div class="toolbar">
        ${kindChipsHTML(items, f.type, f.kind)}
        <span class="grow"></span>
        ${tags.length ? `<select class="input" id="f-tag" aria-label="Filtrer par tag"><option value="">Tous les tags</option>${tags.map(([t, n]) => `<option value="${esc(t)}" ${f.tag === t ? 'selected' : ''}>#${esc(t)} (${n})</option>`).join('')}</select>` : ''}
        <select class="input" id="f-work" aria-label="Statut de l’œuvre"><option value="">Toutes les œuvres</option>${Object.entries(WORK_STATUSES).map(([k, l]) => `<option value="${k}" ${f.work === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${sortSelectHTML(f.sort, f.type)}
        <div class="seg"><button data-view="grid" class="${view === 'grid' ? 'on' : ''}" aria-label="Vignettes">${icon('grid')}</button><button data-view="list" class="${view === 'list' ? 'on' : ''}" aria-label="Liste">${icon('list')}</button></div>
      </div>` : ''}
      <div id="results"></div>
    </main></div>`;
  renderResults();

  $('#q').addEventListener('input', (e) => { f.q = e.target.value; renderResults(); });
  $('#cols')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-col]');
    if (!b) return;
    f.collection = Number(b.dataset.col) || null;
    f.type = '';
    f.kind = '';
    f.tag = '';
    render();
  });
  $('.type-tabs')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]');
    if (b) { f.type = b.dataset.type; f.kind = ''; render(); }
  });
  $('.toolbar')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-kind]');
    if (b) { f.kind = b.dataset.kind; render(); }
  });
  $('#f-tag')?.addEventListener('change', (e) => { f.tag = e.target.value; renderResults(); });
  $('#f-sort')?.addEventListener('change', (e) => { f.sort = e.target.value; renderResults(); });
  $('#f-work')?.addEventListener('change', (e) => { f.work = e.target.value; renderResults(); });
  $$('[data-view]').forEach((b) => b.addEventListener('click', () => { view = b.dataset.view; render(); }));
  $('#results').addEventListener('click', (e) => {
    const series = e.target.closest('[data-series]');
    if (series) {
      const id = Number(series.dataset.series);
      const opening = !expanded.has(id);
      if (opening) expanded.add(id); else expanded.delete(id);
      renderResults();
      if (opening) document.querySelector(`[data-panel="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    const card = e.target.closest('[data-id]');
    if (card) openItem(Number(card.dataset.id));
  });
}

function renderResults() {
  const box = $('#results');
  if (!data.items.length) {
    box.innerHTML = '<div class="empty"><h2>Rien à voir pour l’instant</h2><p>Cette bibliothèque est encore vide.</p></div>';
    return;
  }
  const items = filterItems(scope(), f);
  const byId = Object.fromEntries(data.collections.map((c) => [c.id, c]));
  box.innerHTML = items.length ? itemsHTML(items, view, byId, { sortFn: sortOf(f.sort, f.type).fn, expanded, sections: sortOf(f.sort, f.type).section }) : '<div class="empty"><h2>Aucun résultat</h2><p>Essaie un autre mot-clé.</p></div>';
}

function openItem(id) {
  const item = data.items.find((i) => i.id === id);
  if (!item) return;
  const m = openModal({ title: typeOf(item.media_type).label });
  const col = data.collections.find((c) => c.id === item.collection_id);
  m.body.innerHTML = detailHTML(item, { collectionName: col?.name });
}
