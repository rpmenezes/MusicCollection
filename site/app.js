'use strict';
const TYPES = ['CD', 'Live CD', 'MD', 'DVD', 'Blu-ray', 'Plex'];
const PREFIX = { 'CD': 'cd', 'Live CD': 'livecd', 'MD': 'md', 'DVD': 'dvd', 'Blu-ray': 'bluray', 'Plex': 'plex' };
const PLURAL = { 'CD': 'CDs', 'Live CD': 'Live CDs', 'MD': 'MDs', 'DVD': 'DVDs', 'Blu-ray': 'Blu-rays', 'Plex': 'Plex' };
const COLUMNS = [['cover', 'Cover'], ['number', 'Number'], ['type', 'Type'], ['title', 'Title'], ['artists', 'Artists'], ['year', 'Year']];
const PAGE = 100;
const $ = id => document.getElementById(id);
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

let items = [], shown = [], drawn = 0, words = [];
const state = { type: '', artist: '', sort: 'number', dir: 1, view: 'list', browse: 'list', allGenres: false };
// The chosen view is remembered in this browser; storage can be blocked, which is fine.
try { if (localStorage.getItem('view') === 'grid') state.browse = 'grid'; } catch {}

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

/* ---------- links and the address bar ---------- */
// Every filter lives in the address, so links can be shared and Back works.
function address(params) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  return p.size ? `?${p}` : location.pathname;
}
const current = () => ({ q: $('q').value, type: state.type, artist: state.artist, genre: $('genre').value, decade: $('decade').value,
  signed: $('signed').checked ? '1' : '', view: state.view === 'stats' ? 'stats' : '' });
function go(href) {
  try { history.pushState(null, '', href); } catch { location.href = href; return; }
  if ($('detail').open) $('detail').close();
  apply(); scrollTo(0, 0);
}
function link(params, props, ...kids) {
  const a = el('a', { href: address(params), ...props }, ...kids);
  a.onclick = e => {
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); go(a.href);
  };
  return a;
}
// Names as links to everything by that person, separated by commas.
const people = names => el('span', {}, ...names.flatMap((n, i) => [i ? ', ' : null,
  link({ artist: n }, { className: 'name', textContent: n, tabIndex: i < 3 ? 0 : -1 })]));
function choose(select, value) { select.value = value; if (select.selectedIndex < 0) select.selectedIndex = 0; }
function apply() {
  const p = new URL(location).searchParams, get = k => p.get(k) || '';
  $('q').value = get('q');
  state.type = TYPES.includes(get('type')) ? get('type') : '';
  state.artist = get('artist');
  choose($('genre'), get('genre')); choose($('decade'), get('decade'));
  $('signed').checked = !!get('signed');
  tabs(); heads(); setView(get('view') === 'stats' ? 'stats' : state.browse); update();
}

/* ---------- searching ---------- */
const nameKey = s => norm(s).replace(/^ the (?=.)/, ' ');
// "Pat Metheny" also finds "Pat Metheny Group" and "John Scofield & Pat Metheny".
// One-word names must be a whole name, so "Queen" doesn't find "Queen Latifah".
function byArtist(name) {
  const key = nameKey(name);
  return key.trim().includes(' ') ? it => it.people.some(p => p.includes(key)) : it => it.names.has(key);
}
const decadeOf = it => it.year ? String(Math.floor(it.year / 10) * 10) : 'none';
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
  const decade = $('decade').value, artist = state.artist && byArtist(state.artist);
  const genre = $('genre').value, signed = $('signed').checked;
  shown = [];
  for (const it of items) {
    if (state.type && it.type !== state.type) continue;
    if (genre && !(it.genre || []).includes(genre)) continue;
    if (signed && !it.signed) continue;
    if (decade && decadeOf(it) !== decade) continue;
    if (artist && !artist(it)) continue;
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
  redraw();
  const now = current();
  $('active').hidden = !Object.entries(now).some(([k, v]) => v && k !== 'view');
  $('active').replaceChildren(
    state.artist ? el('span', { className: 'artist-filter', textContent: state.artist }) : '',
    link({ view: now.view }, { className: 'clear', textContent: 'Clear all filters' }));
  // Safari refuses many address changes in a short time; the search itself still works.
  const href = new URL(address(now), location).href;
  if (href !== location.href) try { history.replaceState(null, '', href); } catch {}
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
    el('td', { className: 'c-artists' }, el('span', {}, people(it.artists))),
    el('td', { className: 'c-year', textContent: it.year || '' }));
  tr.onclick = () => open(it);
  return tr;
}
function card({ it, songs }) {
  return el('div', { className: 'card', onclick: () => open(it) },
    cover(it),
    el('span', { className: 'card-where' }, el('span', { className: 'card-number', textContent: it.number }), ` ${it.type}`,
      it.signed ? el('span', { className: 'tag', textContent: 'Signed' }) : null),
    el('button', { className: 'title', type: 'button' }, el('span', { className: 'card-title', textContent: it.title })),
    el('span', { className: 'card-by' }, el('span', {}, people(it.artists), it.year ? ` · ${it.year}` : null)),
    songs.length ? el('span', { className: 'song', textContent: songs[0] + (songs.length > 1 ? ` and ${songs.length - 1} more` : '') }) : null);
}
function draw() {
  if (drawn >= shown.length) return;
  const grid = state.view === 'grid';
  $(grid ? 'grid' : 'rows').append(...shown.slice(drawn, drawn += PAGE).map(grid ? card : row));
}
function redraw() {
  const { view } = state, none = !shown.length;
  $('table').hidden = none || view !== 'list';
  $('grid').hidden = none || view !== 'grid';
  $('stats').hidden = none || view !== 'stats';
  for (const id of ['rows', 'grid', 'stats']) $(id).replaceChildren();
  if (view === 'stats') { drawn = shown.length; if (!none) stats(); }
  else { drawn = 0; draw(); }
}

/* ---------- statistics ---------- */
// Counts what is being shown, so a filtered search has its own statistics. Each row opens the items it counts,
// so a chart is left out when its filter is already set.
function stats() {
  const list = shown.map(s => s.it), base = { ...current(), view: '' };
  const tally = values => {
    const m = new Map();
    for (const it of list) for (const v of values(it)) m.set(v, (m.get(v) || 0) + 1);
    return [...m];
  };
  const most = (a, b) => b[1] - a[1] || collator.compare(a[0], b[0]);
  const chart = (title, key, rows, label = v => v, after = null) => {
    const max = Math.max(...rows.map(r => r[1]));
    return el('section', {}, el('h2', { textContent: title }), el('ul', {}, ...rows.map(([value, n]) => {
      const fill = el('span', { className: 'fill' }); fill.style.width = `${n / max * 100}%`;
      return el('li', {}, link({ ...base, [key]: value }, { className: 'bar' },
        el('span', { className: 'bar-label', textContent: label(value) }), ' ',
        el('span', { className: 'track' }, fill), el('span', { className: 'bar-count', textContent: n.toLocaleString() })));
    })), after);
  };
  const genres = tally(it => new Set(it.genre || [])).sort(most);
  const compilation = /^ (various( artists)?|varios( artistas)?) $/;
  const named = tally(it => new Set(it.artists)).filter(([a]) => !compilation.test(norm(a))).sort(most);
  // "Pat Metheny Group" is already counted under "Pat Metheny", so only the shorter name is listed.
  const keys = named.map(([a]) => [a, nameKey(a)]).filter(([, k]) => k.trim().includes(' ')).sort((a, b) => a[1].length - b[1].length);
  const mainName = a => { const k = nameKey(a); return keys.find(([, short]) => k.includes(short))?.[0] ?? a; };
  // An artist's count uses the same rule as the link, so band names and duos are included.
  const artists = [...new Set(named.slice(0, 100).map(([a]) => mainName(a)))]
    .map(a => [a, list.filter(byArtist(a)).length]).sort(most).slice(0, 20);
  const more = genres.length > 20 ? el('button', { type: 'button', className: 'more-genres',
    textContent: state.allGenres ? 'Show fewer genres' : `Show all ${genres.length} genres`,
    onclick: () => { state.allGenres = !state.allGenres; redraw(); document.querySelector('.more-genres').focus(); } }) : null;
  const left = el('div', {}, genres.length && !base.genre ? chart('Genres', 'genre', state.allGenres ? genres : genres.slice(0, 20), v => v, more) : null);
  const right = el('div', {},
    base.type ? null : chart('Types', 'type', tally(it => [it.type]).sort((a, b) => typeRank(a[0]) - typeRank(b[0])), t => PLURAL[t]),
    base.decade ? null : chart('Decades', 'decade', tally(it => [decadeOf(it)]).sort((a, b) => collator.compare(a[0], b[0])), decadeName));
  const last = el('div', {}, artists.length && !base.artist ? chart('Most collected artists', 'artist', artists) : null);
  $('stats').replaceChildren(...[left, last, right].filter(c => c.childElementCount));
}
const decadeName = d => d === 'none' ? 'No year' : `${d}s`;
function setView(view) {
  state.view = view;
  document.body.classList.toggle('grid-view', view === 'grid');
  document.body.classList.toggle('stats-view', view === 'stats');
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === view);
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
  $('dir').textContent = state.dir > 0 ? '↑' : '↓';
  $('dir').ariaLabel = $('dir').title = state.dir > 0 ? 'Ascending. Switch to descending' : 'Descending. Switch to ascending';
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
  fact('Year', it.year && String(it.year));
  fact('Genre', it.genre?.length ? el('span', {}, ...it.genre.flatMap((g, i) => [i ? ', ' : null, link({ genre: g }, { textContent: g })])) : '');
  fact('Musicians', it.musicians?.length ? people(it.musicians) : '');
  fact('Composer', it.composer?.length ? people(it.composer) : '');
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
    el('p', { className: 'by' }, people(it.artists)),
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
  const genres = new Map(), decades = new Map();
  items.forEach((it, order) => {
    it.order = order;
    it.id ??= `${PREFIX[it.type]}-${it.number}`;
    it.hay = norm([it.type, it.number, it.title, ...it.artists, ...(it.musicians || []), ...(it.composer || []), it.year, ...(it.genre || []),
      it.label, it.country, it.venue, it.city, it.date, it.notes].filter(Boolean).join(' | '));
    const everyone = [...it.artists, ...(it.musicians || []), ...(it.composer || [])];
    it.people = everyone.map(norm);
    it.names = new Set(everyone.flatMap(n => [n, ...n.split(/\s*[&+,/;()]\s*|\s+(?:and|e|with|w)\s+/i)]).map(nameKey));
    const dec = decadeOf(it); decades.set(dec, (decades.get(dec) || 0) + 1);
    for (const g of it.genre || []) genres.set(g, (genres.get(g) || 0) + 1);
  });
  $('total').textContent = `${items.length.toLocaleString()} items`;
  $('genre').append(...[...genres].sort((a, b) => collator.compare(a[0], b[0])).map(([g, n]) => el('option', { value: g, textContent: `${g} (${n})` })));
  $('decade').append(...[...decades].sort((a, b) => collator.compare(a[0], b[0])).map(([d, n]) => el('option', { value: d, textContent: `${decadeName(d)} (${n})` })));
  $('sort').append(...COLUMNS.slice(1).map(([k, l]) => el('option', { value: k, textContent: l })));
  $('sort').onchange = e => sortBy(e.target.value, 1);
  $('dir').onclick = () => sortBy(state.sort, -state.dir);
  index({}); apply();
  addEventListener('popstate', () => { if ($('detail').open) $('detail').close(); apply(); });
  $('q').oninput = update; $('genre').onchange = update; $('decade').onchange = update; $('signed').onchange = update;
  $('detail').onclick = e => { if (e.target === $('detail')) $('detail').close(); };
  const fill = () => { while (drawn < shown.length && $('more').getBoundingClientRect().top < innerHeight + 1200) draw(); };
  addEventListener('scroll', fill, { passive: true }); addEventListener('resize', fill);
  for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => {
    const view = b.dataset.view;
    if (view === state.view) return;
    try { history.pushState(null, '', location); } catch {}
    setView(view); update(); fill();
    if (view === 'stats') return;
    state.browse = view;
    try { localStorage.setItem('view', view); } catch {}
  };
  if (matchMedia('(hover: hover)').matches) $('q').focus();

  const tracks = await tracksLoading;
  if (tracks) { for (const it of items) if (!it.tracks.length) delete it.tracks; index(tracks); if (words.length) update(); }
  else $('count').textContent += ' Songs could not be loaded, so search covers titles and artists only.';
}
start();
