import { TYPES, STATUSES, WORK_STATUSES, esc, fmtNum, fmtPrice, typeOf } from './common.js';

const pct = (v, total) => (total ? Math.round((v / total) * 100) : 0);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function countBy(items, keyFn) {
  const m = new Map();
  for (const i of items) {
    for (const k of [].concat(keyFn(i))) {
      if (k === null || k === undefined || k === '') continue;
      m.set(k, (m.get(k) || 0) + 1);
    }
  }
  return m;
}

function hbars(rows, total) {
  if (!rows.length) return '<p class="muted">Pas encore de données.</p>';
  const max = Math.max(...rows.map((r) => r.value));
  return `<div class="hbars">${rows.map((r) => `
    <div class="hbar" data-tip="${esc(r.label)} : ${fmtNum(r.value)} (${pct(r.value, total)} %)">
      <div class="lbl">${esc(r.label)}</div>
      <div class="track"><div class="bar" style="width:${Math.max(1, (r.value / max) * 86)}%;${r.color ? `background:${r.color}` : ''}"></div><span class="val">${fmtNum(r.value)}</span></div>
    </div>`).join('')}</div>`;
}

function meters(rows) {
  if (!rows.length) return '<p class="muted">Pas encore de données.</p>';
  return `<div class="meters">${rows.map((r) => `
    <div class="meter-row" data-tip="${esc(r.label)} : ${fmtNum(r.done)} ${r.word} sur ${fmtNum(r.total)} (${pct(r.done, r.total)} %)">
      <div class="lbl">${esc(r.label)}</div>
      <div class="meter" style="--mc:${r.color}"><div class="fill" style="width:${pct(r.done, r.total)}%"></div></div>
      <div class="val"><b>${fmtNum(r.done)}</b> / ${fmtNum(r.total)}</div>
    </div>`).join('')}</div>`;
}

function niceTicks(max) {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
  const step = steps.find((s) => max / s <= 4) || Math.ceil(max / 4);
  const ticks = [];
  for (let v = 0; v <= Math.ceil(max / step) * step; v += step) ticks.push(v);
  return ticks.length > 1 ? ticks : [0, step];
}

// Column charts are drawn after layout, at the real width of their card (crisp text, true 24px bars).
let pending = [];
function columns(data) {
  if (!data.some((d) => d.value)) return '<p class="muted">Pas encore de données.</p>';
  pending.push(data);
  return `<div class="cols" data-cols="${pending.length - 1}"></div>`;
}

export function fillColumns(root) {
  for (const el of root.querySelectorAll('[data-cols]')) el.innerHTML = columnsSVG(pending[Number(el.dataset.cols)], el.clientWidth);
  pending = [];
}

function columnsSVG(data, width) {
  const height = 190;
  const pad = { l: 34, r: 8, t: 20, b: 24 };
  const ticks = niceTicks(Math.max(...data.map((d) => d.value)));
  const top = ticks[ticks.length - 1];
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const band = iw / data.length;
  const bw = Math.min(24, band * 0.6);
  const y = (v) => pad.t + ih - (v / top) * ih;
  const base = pad.t + ih;
  const maxIdx = data.reduce((best, d, i) => (d.value > data[best].value ? i : best), 0);
  const labelEvery = Math.ceil(34 / band);

  const grid = ticks.map((t) => `<line class="gridline" x1="${pad.l}" x2="${width - pad.r}" y1="${y(t)}" y2="${y(t)}"/>
    <text class="axis" x="${pad.l - 8}" y="${y(t) + 4}" text-anchor="end">${fmtNum(t)}</text>`).join('');
  const bars = data.map((d, i) => {
    const x = pad.l + band * i + (band - bw) / 2;
    const h = base - y(d.value);
    const r = Math.min(4, h, bw / 2);
    const path = h > 0 ? `M${x},${base} V${base - h + r} Q${x},${base - h} ${x + r},${base - h} H${x + bw - r} Q${x + bw},${base - h} ${x + bw},${base - h + r} V${base} Z` : '';
    const showVal = d.value && (i === maxIdx || i === data.length - 1);
    const showX = i % labelEvery === 0 || i === data.length - 1;
    return `<g data-tip="${esc(d.tip || d.label)} : ${fmtNum(d.value)}">
      <rect class="hit" x="${pad.l + band * i}" y="${pad.t}" width="${band}" height="${ih}"/>
      ${path ? `<path class="col" d="${path}"/>` : ''}
      ${showVal ? `<text class="lab" x="${x + bw / 2}" y="${base - h - 6}">${fmtNum(d.value)}</text>` : ''}
      ${showX ? `<text class="axis" x="${x + bw / 2}" y="${height - 6}" text-anchor="middle">${esc(d.label)}</text>` : ''}
    </g>`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img">${grid}${bars}</svg>`;
}

function luminance(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function segbar(parts, total) {
  const shown = parts.filter((p) => p.value);
  if (!shown.length) return '<p class="muted">Pas encore de données.</p>';
  const blocks = shown.map((p) => {
    const share = pct(p.value, total);
    const ink = luminance(p.color) > 0.35 ? '#111' : '#fff';
    return `<div style="flex:${p.value} 1 0;background:${p.color};color:${ink}" data-tip="${esc(p.label)} : ${fmtNum(p.value)} (${share} %)">${share >= 12 ? share + ' %' : ''}</div>`;
  }).join('');
  const legend = shown.map((p) => `<span><i style="background:${p.color}"></i>${esc(p.label)} · ${fmtNum(p.value)}</span>`).join('');
  return `<div class="segbar" role="img" aria-label="${esc(shown.map((p) => `${p.label} ${p.value}`).join(', '))}">${blocks}</div><div class="legend">${legend}</div>`;
}

function monthKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function statsHTML(items, collections) {
  pending = [];
  if (!items.length) {
    return '<div class="empty"><h2>Rien à analyser pour l’instant</h2><p>Ajoute des objets à ta collection pour voir les statistiques.</p></div>';
  }
  const total = items.length;
  const now = new Date();
  const thisMonth = monthKey(now);
  const lastMonth = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const addedIn = (k) => items.filter((i) => (i.created_at || '').startsWith(k)).length;
  const priced = items.filter((i) => i.price != null);
  const rated = items.filter((i) => i.rating);
  const value = priced.reduce((s, i) => s + i.price, 0);
  const avg = rated.length ? rated.reduce((s, i) => s + i.rating, 0) / rated.length : 0;
  const added = addedIn(thisMonth);
  const done = items.filter((i) => i.read).length;
  const delta = added - addedIn(lastMonth);

  const tiles = `<div class="tiles">
    <div class="tile hero"><div class="label">Objets catalogués</div><div class="value">${fmtNum(total)}</div><div class="delta">dans ${collections.length} collection${collections.length > 1 ? 's' : ''}</div></div>
    <div class="tile"><div class="label">Lus / vus</div><div class="value">${fmtNum(done)} <span class="of">/ ${fmtNum(total)}</span></div><div class="delta">${pct(done, total)} % de la bibliothèque</div></div>
    <div class="tile"><div class="label">Ajoutés ce mois-ci</div><div class="value">${fmtNum(added)}</div><div class="delta">${delta === 0 ? 'autant que le mois dernier' : (delta > 0 ? '+' : '−') + Math.abs(delta) + ' par rapport au mois dernier'}</div></div>
    <div class="tile"><div class="label">Valeur estimée</div><div class="value">${priced.length ? fmtPrice(value) : '—'}</div><div class="delta">${priced.length} objet${priced.length > 1 ? 's' : ''} avec un prix</div></div>
    <div class="tile"><div class="label">Note moyenne</div><div class="value">${rated.length ? avg.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' / 5' : '—'}</div><div class="delta">${rated.length} objet${rated.length > 1 ? 's' : ''} noté${rated.length > 1 ? 's' : ''}</div></div>
    <div class="tile"><div class="label">Prêtés en ce moment</div><div class="value">${fmtNum(items.filter((i) => i.status === 'lent').length)}</div><div class="delta">${fmtNum(items.filter((i) => i.status === 'wishlist').length)} dans la liste d’envies</div></div>
  </div>`;

  const byType = countBy(items, (i) => i.media_type);
  const typeRows = Object.entries(TYPES).filter(([k]) => byType.get(k))
    .map(([k, t]) => ({ label: t.plural, value: byType.get(k), color: `var(--t-${k})` }))
    .sort((a, b) => b.value - a.value);

  const readRows = Object.entries(TYPES).filter(([k]) => byType.get(k)).map(([k, t]) => ({
    label: t.plural, total: byType.get(k), done: items.filter((i) => i.media_type === k && i.read).length,
    word: t.dones, color: `var(--t-${k})`,
  }));

  const seriesMap = new Map();
  for (const i of items) {
    if (!i.series) continue;
    const g = seriesMap.get(i.work_id) || { label: i.series, total: 0, done: 0, word: typeOf(i.media_type).dones, color: `var(--t-${TYPES[i.media_type] ? i.media_type : 'other'})` };
    g.total += 1;
    g.done += i.read ? 1 : 0;
    seriesMap.set(i.work_id, g);
  }
  const seriesRows = [...seriesMap.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'fr')).slice(0, 12);

  // Work statuses count each series / standalone work once.
  const works = new Map();
  for (const i of items) works.set(i.work_id, i.work_status || 'unknown');
  const workCounts = countBy([...works.values()], (s) => s);
  const workColors = { ongoing: css('--series-1'), production: css('--series-4'), ended: css('--series-3'), unknown: css('--grid') };
  const workParts = [...Object.entries(WORK_STATUSES), ['unknown', 'Inconnu']].map(([k, l]) => ({ label: l, value: workCounts.get(k) || 0, color: workColors[k] }));

  const months = [];
  for (let k = 11; k >= 0; k--) {
    const d = new Date(now.getFullYear(), now.getMonth() - k, 1);
    const key = monthKey(d);
    months.push({ label: d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''), tip: d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }), value: addedIn(key) });
  }

  const colRows = collections.map((c) => ({ label: c.name, value: items.filter((i) => i.collection_id === c.id).length }))
    .filter((r) => r.value).sort((a, b) => b.value - a.value).slice(0, 10);

  const statusColors = { owned: css('--series-1'), wishlist: css('--series-2'), lent: css('--series-3'), ordered: css('--series-4') };
  const byStatus = countBy(items, (i) => i.status);
  const statusParts = Object.entries(STATUSES).map(([k, s]) => ({ label: s.label, value: byStatus.get(k) || 0, color: statusColors[k] }));

  const decades = countBy(items, (i) => (i.year ? Math.floor(i.year / 10) * 10 : null));
  const decadeKeys = [...decades.keys()].sort((a, b) => a - b);
  const decadeData = [];
  if (decadeKeys.length) {
    for (let d = Math.max(decadeKeys[0], decadeKeys[decadeKeys.length - 1] - 110); d <= decadeKeys[decadeKeys.length - 1]; d += 10) {
      decadeData.push({ label: `${String(d).slice(2)}s`, tip: `Années ${d}`, value: decades.get(d) || 0 });
    }
  }

  const ratings = [1, 2, 3, 4, 5].map((n) => ({ label: '★'.repeat(n), tip: `${n} étoile${n > 1 ? 's' : ''}`, value: rated.filter((i) => i.rating === n).length }));
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, n).map(([label, value]) => ({ label, value }));
  const tags = top(countBy(items, (i) => i.tags.map((t) => '#' + t)), 10);
  const creators = top(countBy(items, (i) => (i.creators || '').split(',').map((s) => s.trim()).filter(Boolean)), 10);
  const formats = top(countBy(items, (i) => i.format), 8);

  return `${tiles}<div class="charts">
    <div class="chart-card wide"><h3>Ajouts par mois</h3><div class="sub">Objets ajoutés sur les 12 derniers mois</div>${columns(months)}</div>
    <div class="chart-card"><h3>Lus / vus par catégorie</h3><div class="sub">Ce que tu as déjà lu, vu, écouté ou joué</div>${meters(readRows)}</div>
    <div class="chart-card"><h3>Progression par série</h3><div class="sub">${seriesMap.size} série${seriesMap.size > 1 ? 's' : ''}${seriesMap.size > 12 ? ' · les 12 plus longues' : ''}</div>${seriesRows.length ? meters(seriesRows) : '<p class="muted">Aucune série pour l’instant : renseigne « Série » et « Tome » sur tes livres.</p>'}</div>
    <div class="chart-card"><h3>Statut des œuvres</h3><div class="sub">${fmtNum(works.size)} œuvres et séries (communs à tous les profils)</div>${segbar(workParts, works.size)}</div>
    <div class="chart-card"><h3>Par type de média</h3><div class="sub">Nombre d’objets par type</div>${hbars(typeRows, total)}</div>
    <div class="chart-card"><h3>Statuts</h3><div class="sub">Possédés, souhaités, prêtés, commandés</div>${segbar(statusParts, total)}</div>
    <div class="chart-card"><h3>Par collection</h3><div class="sub">Les 10 plus grandes collections</div>${hbars(colRows, total)}</div>
    <div class="chart-card"><h3>Créateurs les plus présents</h3><div class="sub">Auteurs, artistes, réalisateurs…</div>${hbars(creators, total)}</div>
    <div class="chart-card"><h3>Par décennie de sortie</h3><div class="sub">${fmtNum(items.filter((i) => i.year).length)} objets datés</div>${decadeData.length ? columns(decadeData) : '<p class="muted">Aucune année renseignée.</p>'}</div>
    <div class="chart-card"><h3>Répartition des notes</h3><div class="sub">${fmtNum(rated.length)} objets notés</div>${columns(ratings)}</div>
    <div class="chart-card"><h3>Tags les plus utilisés</h3><div class="sub">Top 10</div>${hbars(tags, total)}</div>
    <div class="chart-card"><h3>Formats & plateformes</h3><div class="sub">Top 8</div>${hbars(formats, total)}</div>
  </div>`;
}

