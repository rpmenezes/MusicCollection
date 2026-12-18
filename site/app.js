'use strict';
const TYPES = ['CD', 'Live CD', 'MD', 'DVD', 'Blu-ray', 'Plex'];
const PREFIX = { 'CD': 'cd', 'Live CD': 'livecd', 'MD': 'md', 'DVD': 'dvd', 'Blu-ray': 'bluray', 'Plex': 'plex' };
const PLURAL = { 'CD': 'CDs', 'Live CD': 'Live CDs', 'MD': 'MDs', 'DVD': 'DVDs', 'Blu-ray': 'Blu-rays', 'Plex': 'Plex' };
const COLUMNS = [['cover', 'Cover'], ['number', 'Number'], ['type', 'Type'], ['title', 'Title'], ['artists', 'Artists'], ['year', 'Year']];
const PAGE = 100;
const $ = id => document.getElementById(id);
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

let items = [], shown = [], drawn = 0, words = [];
const state = { type: '', sort: 'number', dir: 1 };

/* ---------- helpers ---------- */
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k != null));
  return n;
}
// Lower case, no accents, punctuation to spaces. "Águas de Março" -> " aguas de marco "
const SPECIAL = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ı': 'i' };
function norm(s) {
  s = s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[øæœßłđı]/g, c => SPECIAL[c])
    .replace(/['’`´]/g, '').replace(/(^|[\s.])(\p{L})\.(?=\p{L}\.|\s|$)/gu, '$1$2').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return ` ${s} `;
}
// Words match from their start; numbers must match whole, so 12 doesn't find 1200.
const has = (hay, w) => hay.includes(/^\d+$/.test(w) ? ` ${w} ` : ` ${w}`);
const typeRank = t => { const i = TYPES.indexOf(t); return i < 0 ? TYPES.length : i; };
const byShelf = (a, b) => typeRank(a.type) - typeRank(b.type) || a.number - b.number || a.order - b.order;

function cover(item) {
  const img = el('img', { className: 'cover', alt: '', loading: 'lazy', decoding: 'async', src: `covers/${item.id}.jpg` });
  img.onerror = () => {
    const box = el('span', { className: 'cover no-cover' });
    box.innerHTML = '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="16" cy="16" r="14"/><circle cx="16" cy="16" r="4"/><path d="M16 6a10 10 0 0 1 10 10M16 26A10 10 0 0 1 6 16"/></svg>';
    img.replaceWith(box);
  };
  return img;
}

/* ---------- searching ---------- */
function index(tracks) {
  for (const it of items) {
    it.tracks ??= tracks[it.id] || [];
    it.trackHay = it.tracks.map(norm);
  }
}
// Returns null for no match, otherwise the songs that made it match.
function match(it) {
  const rest = words.filter(w => !has(it.hay, w) && !(w.length >= 8 && (it.barcode || '').includes(w)));
  if (!rest.length) return [];
  const hits = it.tracks.filter((_, i) => rest.every(w => has(it.trackHay[i], w)));
  return hits.length ? hits : null;
}
function update() {
  const q = $('q').value;
  words = norm(q).trim().split(' ').filter(Boolean);
  // "CD 178" goes straight to that number.
  const exact = /^(live ?cd|cd|md|dvd|blu ?ray|plex) ?(\d+)$/.exec(words.join(' '));
  const genre = $('genre').value, signed = $('signed').checked;
  shown = [];
  for (const it of items) {
    if (state.type && it.type !== state.type) continue;
    if (genre && !(it.genre || []).includes(genre)) continue;
    if (signed && !it.signed) continue;
    let songs;
    if (exact) songs = PREFIX[it.type] === exact[1].replace(' ', '') && it.number === +exact[2] ? [] : null;
    else songs = match(it);
    if (songs) shown.push({ it, songs });
  }
  const { sort, dir } = state;
  const value = { title: it => it.title, artists: it => it.artists.join(', '), type: it => typeRank(it.type) }[sort];
  shown.sort(({ it: a }, { it: b }) => {
    if (sort === 'year') {  // items without a year always go last
      if (!a.year || !b.year) return (!a.year - !b.year) || byShelf(a, b);
      return dir * (a.year - b.year) || byShelf(a, b);
    }
    if (sort === 'number') return typeRank(a.type) - typeRank(b.type) || dir * (a.number - b.number) || a.order - b.order;
    const x = value(a), y = value(b);
    return dir * (typeof x === 'number' ? x - y : collator.compare(x, y)) || byShelf(a, b);
  });
  $('count').textContent = shown.length
    ? `${shown.length.toLocaleString()} ${shown.length === 1 ? 'item' : 'items'}`
    : 'Nothing matches. Try fewer words, or check the type and filters.';
  $('table').hidden = !shown.length;
  $('rows').replaceChildren(); drawn = 0; draw();
  const url = new URL(location); q ? url.searchParams.set('q', q) : url.searchParams.delete('q');
  history.replaceState(null, '', url);
}

/* ---------- list ---------- */
function row({ it, songs }) {
  const title = el('td', { className: 'c-title' },
    el('button', { className: 'title', type: 'button', textContent: it.title }),
    it.signed ? el('span', { className: 'tag', textContent: 'Signed' }) : null,
    ...songs.slice(0, 3).map(s => el('span', { className: 'song', textContent: s })),
    songs.length > 3 ? el('span', { className: 'song', textContent: `and ${songs.length - 3} more` }) : null);
  const tr = el('tr', {},
    el('td', { className: 'c-cover' }, cover(it)),
    el('td', { className: 'c-number', textContent: it.number }),
    el('td', { className: 'c-type', textContent: it.type }),
    title,
    el('td', { className: 'c-artists' }, el('span', { textContent: it.artists.join(', ') })),
    el('td', { className: 'c-year', textContent: it.year || '' }));
  tr.onclick = () => open(it);
  return tr;
}
function draw() {
  if (drawn >= shown.length) return;
  $('rows').append(...shown.slice(drawn, drawn += PAGE).map(row));
}
function heads() {
  $('head').replaceChildren(...COLUMNS.map(([key, label]) => {
    const th = el('th', { className: `c-${key}`, scope: 'col' });
    if (key === 'cover') th.setAttribute('aria-label', label);
    else th.append(el('button', { type: 'button', textContent: label, onclick: () => sortBy(key, state.sort === key ? -state.dir : 1) }));
    if (key === state.sort) th.ariaSort = state.dir > 0 ? 'ascending' : 'descending';
    return th;
  }));
  $('sort').value = state.sort;
}
function sortBy(key, dir) { Object.assign(state, { sort: key, dir }); heads(); update(); }
function tabs() {
  const tab = (value, label) => {
    const b = el('button', { type: 'button', className: 'nav-link', textContent: label, onclick: () => { state.type = value; tabs(); update(); } });
    b.setAttribute('aria-pressed', state.type === value);
    return b;
  };
  $('types').replaceChildren(tab('', 'All'), ...TYPES.filter(t => items.some(it => it.type === t)).map(t => tab(t, PLURAL[t])));
}

/* ---------- one item ---------- */
function open(it) {
  const d = $('detail');
  const facts = el('dl');
  const fact = (name, value) => { if (value != null && value !== '') facts.append(el('div', {}, el('dt', { textContent: name }), el('dd', {}, value))); };
  const list = v => (v || []).join(', ');
  fact('Year', it.year && String(it.year));
  fact('Genre', list(it.genre));
  fact('Musicians', list(it.musicians));
  fact('Composer', list(it.composer));
  fact('Label', it.label);
  fact('Discs', it.discs && String(it.discs));
  fact('Country', it.country);
  fact('Venue', [it.venue, it.city, it.date].filter(Boolean).join(', '));
  fact('Signed', it.signed ? 'Yes' : '');
  fact('Notes', it.notes);
  if (/^https:\/\//.test(it.link || '')) fact('Watch', el('a', { href: it.link, target: '_blank', rel: 'noopener', textContent: 'Open video' }));
  fact('Barcode', it.barcode);
  for (const o of items) if (o !== it && o.type === it.type && o.number === it.number)
    fact('Same number', el('button', { type: 'button', textContent: `${o.title}, ${o.artists.join(', ')}`, onclick: () => open(o) }));

  const rest = words.filter(w => !has(it.hay, w));
  const right = el('div', {},
    el('p', { className: 'where' }, `${it.type} ${it.number}`, it.location ? el('small', { textContent: it.location }) : null),
    el('h2', { id: 'd-title', textContent: it.title }),
    el('p', { className: 'by', textContent: it.artists.join(', ') }),
    facts);
  if (it.tracks?.length) right.append(el('h3', { textContent: 'Tracks' }),
    el('ol', {}, ...it.tracks.map((t, i) => el('li', { textContent: t, className: rest.length && rest.every(w => has(it.trackHay[i], w)) ? 'hit' : '' }))));
  d.replaceChildren(el('button', { className: 'close', type: 'button', textContent: 'Close', onclick: () => d.close() }),
    el('div', { className: 'sheet' }, el('div', {}, cover(it)), right));
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}

/* ---------- start ---------- */
const load = f => fetch(f, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); });
async function start() {
  const tracksLoading = load('tracks.json').catch(() => null);
  try { items = await load('collection.json'); }
  catch (e) {
    $('total').textContent = 'Not loaded';
    $('count').textContent = location.protocol === 'file:'
      ? 'This page was opened as a file, and browsers block it from reading the collection that way. Start the local server (see README.md) and open http://localhost:8765 instead.'
      : e instanceof SyntaxError ? 'collection.json has a mistake in it, probably a missing or extra comma. Run tools/check.py to find the line.'
      : `The collection could not be loaded (${e.message}). Check that the server is running and you are online, then reload.`;
    $('table').hidden = true; return;
  }
  const genres = new Map();
  items.forEach((it, order) => {
    it.order = order;
    it.id ??= `${PREFIX[it.type]}-${it.number}`;
    it.hay = norm([it.type, it.number, it.title, ...it.artists, ...(it.musicians || []), ...(it.composer || []), it.year, ...(it.genre || []),
      it.label, it.country, it.venue, it.city, it.date, it.notes].filter(Boolean).join(' | '));
    for (const g of it.genre || []) genres.set(g, (genres.get(g) || 0) + 1);
  });
  $('total').textContent = `${items.length.toLocaleString()} items`;
  $('genre').append(...[...genres].sort((a, b) => collator.compare(a[0], b[0])).map(([g, n]) => el('option', { value: g, textContent: `${g} (${n})` })));
  $('sort').append(...COLUMNS.slice(1).map(([k, l]) => el('option', { value: k, textContent: l })));
  $('sort').onchange = e => sortBy(e.target.value, 1);
  $('q').value = new URL(location).searchParams.get('q') || '';
  index({}); tabs(); heads(); update();
  $('q').oninput = update; $('genre').onchange = update; $('signed').onchange = update;
  $('detail').onclick = e => { if (e.target === $('detail')) $('detail').close(); };
  const fill = () => { while (drawn < shown.length && $('more').getBoundingClientRect().top < innerHeight + 1200) draw(); };
  addEventListener('scroll', fill, { passive: true }); addEventListener('resize', fill);
  if (matchMedia('(hover: hover)').matches) $('q').focus();

  const tracks = await tracksLoading;
  if (tracks) { for (const it of items) if (!it.tracks.length) delete it.tracks; index(tracks); if (words.length) update(); }
  else $('count').textContent += ' Songs could not be loaded, so search covers titles and artists only.';
}
start();
