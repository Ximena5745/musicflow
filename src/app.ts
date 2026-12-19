import './style.css';
import { I } from './icons';
import { player, EQ_FREQS, EQ_PRESETS } from './player';
import { GENRES, MOODS, searchAll, trending, type Genre } from './providers';
import {
  addSearch, addToPlaylist, cacheTrack, clearHistory, createPlaylist, deletePlaylist, getTrack, mostPlayed,
  onStore, recentTracks, removeSearch, saveSettings, savePlaylist, state, toggleFav, topArtists, topGenres, tracksOf,
} from './store';
import { canDownload, enqueue, pause, remove, removeAll, resume, usedBytes } from './downloads';
import { importFiles } from './local';
import { esc, fmtBytes, fmtTime, hue, norm, shuffled, suggestCorrection, debounce } from './util';
import type { DownloadRec, Playlist, Track } from './types';

// ---------- estado de la interfaz ----------
type View =
  | { name: 'home' } | { name: 'search' } | { name: 'downloads' } | { name: 'settings' }
  | { name: 'library'; tab: string } | { name: 'playlist'; id: string }
  | { name: 'genre'; g: Genre } | { name: 'artist'; artist: string } | { name: 'group'; title: string; key: string };

let view: View = { name: 'home' };
const stack: View[] = [];
let vt = 0; // token para descartar cargas asíncronas obsoletas
const lists = new Map<string, Track[]>();
let listSeq = 0;
let query = '';
let lastResults: Track[] = [];
let lastErrors: string[] = [];
const sf = { kind: 'all', source: 'all', genre: '', year: '' };
let queueOpen = false;
let seeking = false;
let toastTimer: number | undefined;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function reg(tracks: Track[]): string {
  const k = 'l' + listSeq++;
  tracks.forEach((t) => { if (!state.trackCache.has(t.id)) state.trackCache.set(t.id, t); });
  lists.set(k, tracks);
  if (lists.size > 80) lists.delete(lists.keys().next().value!);
  return k;
}

// ---------- piezas de HTML ----------
function cover(t: Track | undefined, cls: string): string {
  if (t?.cover) return `<img class="${cls} cv" loading="lazy" alt="" src="${esc(t.cover)}">`;
  const h = hue(t ? t.title + t.artist : 'x');
  return `<div class="${cls} cv" style="background:linear-gradient(135deg,hsl(${h} 65% 45%),hsl(${(h + 50) % 360} 70% 30%))"></div>`;
}

function dlBadge(id: string): string {
  const r = state.downloads.get(id);
  if (id.startsWith('local:')) return `${I.check}Local`;
  if (!r) return '';
  if (r.status === 'done') return `${I.check}Offline`;
  if (r.status === 'downloading') return `${r.total ? Math.round((r.received / r.total) * 100) : 0}%`;
  if (r.status === 'paused') return 'Pausada';
  if (r.status === 'queued') return 'En cola';
  return '<span style="color:var(--err)">Error</span>';
}

function row(t: Track, key: string, i: number, ctx = ''): string {
  const cur = player.current?.id === t.id;
  return `<div class="row${cur ? ' cur' : ''}" data-a="play" data-list="${key}" data-i="${i}">
    ${cover(t, 'rc')}<div class="rm"><b>${esc(t.title)}</b><span>${esc(t.artist)}${t.genre ? ' · ' + esc(t.genre) : ''}${t.duration ? ' · ' + fmtTime(t.duration) : ''}</span></div>
    <span class="dlb" data-id="${esc(t.id)}">${dlBadge(t.id)}</span>
    <button class="ib" data-a="fav" data-id="${esc(t.id)}" aria-label="Favorito">${state.favs.has(t.id) ? I.heartOn : I.heart}</button>
    <button class="ib" data-a="more" data-id="${esc(t.id)}" data-ctx="${esc(ctx)}" aria-label="Más opciones">${I.more}</button></div>`;
}
const rows = (tracks: Track[], ctx = ''): string => { const k = reg(tracks); return tracks.map((t, i) => row(t, k, i, ctx)).join(''); };
const carousel = (tracks: Track[]): string => {
  const k = reg(tracks);
  return `<div class="carousel">${tracks.map((t, i) => `<div class="card" data-a="play" data-list="${k}" data-i="${i}">${cover(t, '')}<b>${esc(t.title)}</b><span>${esc(t.artist)}</span></div>`).join('')}</div>`;
};
const rankCarousel = (tracks: Track[]): string => {
  const k = reg(tracks);
  return `<div class="carousel">${tracks.map((t, i) => `<div class="card rankc" data-a="play" data-list="${k}" data-i="${i}">${cover(t, '')}<span class="rk">${String(i + 1).padStart(2, '0')}</span><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></div>`).join('')}</div>`;
};
const skeleton = (n = 5) => Array.from({ length: n }, () => '<div class="skel"></div>').join('');
const playBtns = (key: string) => `<div class="btns"><button class="btn" data-a="play-all" data-list="${key}">${I.play} Reproducir</button><button class="btn ghost" data-a="shuffle-all" data-list="${key}">${I.shuffle} Aleatorio</button></div>`;
const empty = (msg: string) => `<div class="empty">${msg}</div>`;

export function toast(msg: string, ms = 2600): void {
  const el = $('toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), ms);
}

// ---------- navegación ----------
function go(v: View, push = true): void {
  if (push && view.name !== v.name) stack.length = 0;
  else if (push) stack.push(view);
  view = v; render();
}
function back(): void { const p = stack.pop(); go(p ?? { name: 'home' }, false); }
const rootOf = (v: View): string =>
  v.name === 'genre' ? 'home' : v.name === 'artist' || v.name === 'group' ? 'search' : v.name === 'playlist' ? 'library' : v.name;

function renderNav(): void {
  const items: [string, string, string][] = [['home', 'Inicio', I.home], ['search', 'Buscar', I.search], ['library', 'Biblioteca', I.library], ['downloads', 'Descargas', I.download], ['settings', 'Ajustes', I.settings]];
  $('nav').innerHTML = items.map(([k, l, ic]) => `<button data-a="nav" data-v="${k}" aria-label="${l}" class="${rootOf(view) === k ? 'on' : ''}">${ic}</button>`).join('');
}

function render(): void {
  const my = ++vt;
  renderNav();
  const el = $('view');
  const offline = !navigator.onLine ? `<div class="banner">Sin conexión: solo se pueden reproducir las pistas descargadas y tus archivos.</div>` : '';
  switch (view.name) {
    case 'home': el.innerHTML = offline + `<div id="home"></div>`; void loadHome(my); break;
    case 'search': el.innerHTML = offline + searchShell(); bindSearch(); void runSearch(my, false); break;
    case 'library': el.innerHTML = libraryHtml(view.tab); break;
    case 'playlist': el.innerHTML = playlistHtml(view.id); break;
    case 'downloads': el.innerHTML = downloadsHtml(); void fillQuota(); break;
    case 'settings': el.innerHTML = settingsHtml(); break;
    case 'genre': el.innerHTML = offline + backHeader(view.g.label) + `<div id="gbody">${skeleton()}</div>`; void loadGenre(my, view.g); break;
    case 'artist': el.innerHTML = offline + backHeader(view.artist) + `<div id="gbody">${skeleton()}</div>`; void loadArtist(my, view.artist); break;
    case 'group': { const l = lists.get(view.key) ?? []; el.innerHTML = backHeader(view.title) + playBtns(view.key) + rows(l); break; }
  }
  el.scrollTop = 0;
}
const backHeader = (t: string) => `<div class="btns" style="align-items:center;margin:0 0 6px"><button class="ib" data-a="back" aria-label="Volver">${I.down.replace('<svg', '<svg style="transform:rotate(90deg)"')}</button></div><h1>${esc(t)}</h1>`;

// ---------- INICIO ----------
async function loadHome(my: number): Promise<void> {
  const host = $('home');
  const recent = recentTracks(12);
  const genresHtml = `<h2 class="sec">Géneros</h2><div class="tiles">${GENRES.map((g) => `<button class="tile" style="--h:${hue(g.key)}" data-a="genre" data-key="${g.key}">${esc(g.label)}</button>`).join('')}</div>`;
  const moodsHtml = `<h2 class="sec">Para cada momento</h2><div class="carousel chips">${MOODS.map((m) => `<button class="chip" data-a="mood" data-key="${m.key}">${esc(m.label)}</button>`).join('')}</div>`;
  const now = new Date(), hr = now.getHours();
  const greet = hr < 6 ? 'Buenas noches' : hr < 12 ? 'Buenos días' : hr < 19 ? 'Buenas tardes' : 'Buenas noches';
  const stamp = now.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '') + ' · ' + now.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  const heroT = player.current ?? recent[0];
  const hk = reg(recent);
  const hero = heroT
    ? `<div class="hero" data-a="${player.current ? 'open-full' : 'play'}" data-list="${hk}" data-i="0">${cover(heroT, '')}<div class="rm"><span class="mono">${player.current ? 'Continuar' : 'Última escucha'}</span><b>${esc(heroT.title)}</b><span>${esc(heroT.artist)}</span></div><div class="pl">${I.play}</div></div>`
    : `<div class="hero" data-a="nav" data-v="search"><div class="rm"><span class="mono">Empieza aquí</span><b>Busca tu primera canción</b><span>Audius, Jamendo y tus archivos</span></div><div class="pl">${I.search}</div></div>`;
  const bento = `<div class="bento"><button class="tile2" data-a="nav" data-v="library">${I.heart}<span><b>Favoritas</b><br><span class="mono">${state.favs.size} ${state.favs.size === 1 ? "pista" : "pistas"}</span></span></button>
    <button class="tile2 v" data-a="nav" data-v="downloads">${I.download}<span><b>Sin conexión</b><br><span class="mono">${fmtBytes(usedBytes())}</span></span></button></div>`;
  host.innerHTML = `<div class="mono">${esc(stamp)}</div><h1 class="hello">${greet},<br><span class="hl">¿qué suena hoy?</span></h1>` + hero + bento + moodsHtml +
    `<h2 class="sec">Tendencias de la semana</h2><div id="trend">${skeleton(3)}</div><div id="foryou"></div>` + genresHtml;
  if (!navigator.onLine) { $('trend').innerHTML = empty('Conéctate para ver tendencias. Tus descargas están en la pestaña Descargas.'); return; }
  const [tr, fy] = await Promise.allSettled([trending(state.settings), forYou()]);
  if (my !== vt) return;
  const tl = tr.status === 'fulfilled' ? tr.value : [];
  $('trend').innerHTML = tl.length ? rankCarousel(tl.slice(0, 12)) : empty('No se pudieron cargar las tendencias.');
  if (fy.status === 'fulfilled' && fy.value.tracks.length) {
    $('foryou').innerHTML = `<h2 class="sec">Para ti · ${esc(fy.value.label)}</h2>${carousel(fy.value.tracks)}`;
  }
}

/** Recomendación local y privada: según tus favoritos e historial (géneros y artistas más frecuentes). */
async function forYou(): Promise<{ label: string; tracks: Track[] }> {
  const seeds = [...topArtists(1), ...topGenres(2)];
  if (!seeds.length) return { label: '', tracks: [] };
  const seed = seeds[Math.floor(Math.random() * seeds.length)];
  const r = await searchAll(seed, state.settings);
  const known = new Set([...state.favs, ...recentTracks(30).map((t) => t.id)]);
  return { label: seed, tracks: shuffled(r.tracks.filter((t) => !known.has(t.id))).slice(0, 14) };
}

async function loadGenre(my: number, g: Genre): Promise<void> {
  const [a, b] = await Promise.allSettled([searchAll(g.query, state.settings), trending(state.settings, g.key)]);
  if (my !== vt) return;
  const seen = new Set<string>(), out: Track[] = [];
  for (const r of [b.status === 'fulfilled' ? b.value : [], a.status === 'fulfilled' ? a.value.tracks : []])
    for (const t of r) if (!seen.has(t.id)) { seen.add(t.id); out.push(t); }
  $('gbody').innerHTML = out.length ? playBtns(reg(out)) + rows(out) : empty(navigator.onLine ? 'Sin resultados para este género.' : 'Sin conexión.');
}
async function loadArtist(my: number, artist: string): Promise<void> {
  const r = await searchAll(artist, state.settings).catch(() => ({ tracks: [] as Track[], errors: [] as string[] }));
  if (my !== vt) return;
  const mine = r.tracks.filter((t) => norm(t.artist).includes(norm(artist)));
  const list = mine.length ? mine : r.tracks;
  $('gbody').innerHTML = list.length ? playBtns(reg(list)) + rows(list) : empty('Sin resultados.');
}

// ---------- BUSCAR ----------
const hasVoice = () => 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window;
const searchShell = () => `<h1>Buscar</h1>
  <div class="searchbar">${I.search}<input id="q" type="search" value="${esc(query)}" placeholder="Canciones, artistas, álbumes, géneros…" autocomplete="off" enterkeyhint="search">
  ${hasVoice() ? `<button class="ib" data-a="mic" aria-label="Buscar por voz">${I.mic}</button>` : ''}</div><div id="sbody"></div>`;

function bindSearch(): void {
  const input = $<HTMLInputElement>('q');
  const live = debounce(() => { query = input.value.trim(); void runSearch(vt, true); }, 380);
  input.addEventListener('input', live);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { query = input.value.trim(); void runSearch(vt, true); input.blur(); } });
}

function discoverHtml(): string {
  const hist = state.searches.length
    ? `<h2 class="sec">Búsquedas recientes <button class="chip" data-a="clear-searches">Borrar</button></h2><div class="chips">${state.searches.map((s) => `<span class="chip" data-a="use-search" data-q="${esc(s)}">${esc(s)}<span class="x" data-a="del-search" data-q="${esc(s)}">${I.close}</span></span>`).join('')}</div>` : '';
  return hist + `<h2 class="sec">Explorar géneros</h2><div class="tiles">${GENRES.map((g) => `<button class="tile" style="--h:${hue(g.key)}" data-a="genre" data-key="${g.key}">${esc(g.label)}</button>`).join('')}</div>`;
}

function vocab(): string[] {
  return [...GENRES.map((g) => g.label), ...state.searches, ...[...state.trackCache.values()].flatMap((t) => [t.artist, t.title])];
}

function localMatches(q: string): Track[] {
  const n = norm(q);
  return [...state.trackCache.values()].filter((t) => state.downloads.get(t.id)?.status === 'done' && norm(`${t.title} ${t.artist} ${t.album ?? ''}`).includes(n));
}

async function runSearch(my: number, record: boolean): Promise<void> {
  const body = document.getElementById('sbody'); if (!body) return;
  if (!query) { body.innerHTML = discoverHtml(); return; }
  body.innerHTML = skeleton(6);
  try {
    if (!navigator.onLine) { lastResults = localMatches(query); lastErrors = ['Sin conexión: se muestran solo descargas']; }
    else { const r = await searchAll(query, state.settings); lastResults = r.tracks; lastErrors = r.errors; }
  } catch (e) { lastResults = []; lastErrors = [(e as Error).message]; }
  if (my !== vt) return;
  if (record && lastResults.length) await addSearch(query);
  renderResults();
}

function renderResults(): void {
  const body = document.getElementById('sbody'); if (!body) return;
  const all = lastResults;
  const genres = [...new Set(all.map((t) => t.genre).filter(Boolean))].slice(0, 12) as string[];
  const years = [...new Set(all.map((t) => t.year).filter(Boolean))].sort().reverse() as number[];
  const list = all.filter((t) => (sf.source === 'all' || t.source === sf.source) && (!sf.genre || t.genre === sf.genre) && (!sf.year || String(t.year) === sf.year));
  const kinds: [string, string][] = [['all', 'Todo'], ['tracks', 'Canciones'], ['artists', 'Artistas'], ['albums', 'Álbumes']];
  const o = (v: string, cur: string, l: string) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(l)}</option>`;
  let html = `<div class="chips">${kinds.map(([k, l]) => `<button class="chip${sf.kind === k ? ' on' : ''}" data-a="kind" data-k="${k}">${l}</button>`).join('')}</div>
    <div class="chips"><select class="chip" data-a-change="src">${o('all', sf.source, 'Todas las fuentes')}${o('audius', sf.source, 'Audius')}${o('jamendo', sf.source, 'Jamendo')}</select>
    <select class="chip" data-a-change="genre">${o('', sf.genre, 'Cualquier género')}${genres.map((g) => o(g, sf.genre, g)).join('')}</select>
    <select class="chip" data-a-change="year">${o('', sf.year, 'Cualquier año')}${years.map((y) => o(String(y), sf.year, String(y))).join('')}</select></div>`;
  if (lastErrors.length) html += `<div class="notice">${lastErrors.map(esc).join(' · ')}</div>`;
  if (!state.settings.jamendoClientId) html += `<div class="notice">Jamendo no está activado (falta el client_id gratuito en Ajustes): solo se busca en Audius.</div>`;
  if (!list.length) {
    const fix = suggestCorrection(query, vocab());
    html += empty(`Sin resultados para «${esc(query)}».` + (fix ? ` ¿Quisiste decir <a href="#" data-a="use-search" data-q="${esc(fix)}" style="color:var(--neon)">${esc(fix)}</a>?` : ''));
  } else if (sf.kind === 'artists' || sf.kind === 'albums') {
    const groups = new Map<string, Track[]>();
    for (const t of list) { const k = sf.kind === 'artists' ? t.artist : t.album; if (k) (groups.get(k) ?? groups.set(k, []).get(k)!).push(t); }
    html += groups.size ? [...groups].map(([name, ts]) => `<div class="row" data-a="group" data-key="${reg(ts)}" data-title="${esc(name)}">${cover(ts[0], 'rc')}<div class="rm"><b>${esc(name)}</b><span>${ts.length} canciones</span></div></div>`).join('') : empty('Sin datos de álbum en estos resultados.');
  } else html += rows(list);
  body.innerHTML = html;
}

interface Recognizer { lang: string; start(): void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onerror: () => void }
function voiceSearch(): void {
  const w = window as unknown as Record<string, (new () => Recognizer) | undefined>;
  const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!SR) return toast('Tu navegador no soporta búsqueda por voz');
  const r = new SR(); r.lang = 'es-CO';
  r.onresult = (e) => { query = e.results[0][0].transcript; $<HTMLInputElement>('q').value = query; void runSearch(vt, true); };
  r.onerror = () => toast('No se pudo usar el micrófono');
  toast('Escuchando…'); r.start();
}

// ---------- BIBLIOTECA ----------
function allKnown(): Track[] {
  const ids = new Set<string>([...state.favs, ...state.downloads.keys(), ...state.history.map((h) => h.trackId), ...state.playlists.flatMap((p) => p.trackIds)]);
  return tracksOf([...ids]);
}
function libraryHtml(tab: string): string {
  const tabs: [string, string][] = [['favs', 'Favoritas'], ['playlists', 'Playlists'], ['artists', 'Artistas'], ['albums', 'Álbumes'], ['recent', 'Recientes'], ['top', 'Más escuchadas']];
  let body = '';
  if (tab === 'favs') { const l = tracksOf(state.favOrder); body = l.length ? playBtns(reg(l)) + rows(l) : empty('Toca el corazón en una canción para guardarla aquí.'); }
  else if (tab === 'recent') { const l = recentTracks(60); body = l.length ? playBtns(reg(l)) + rows(l) : empty('Aún no has escuchado nada.'); }
  else if (tab === 'top') { const l = mostPlayed(); body = l.length ? playBtns(reg(l)) + rows(l) : empty('Aquí aparecerán tus canciones más escuchadas.'); }
  else if (tab === 'playlists') {
    body = `<div class="btns"><button class="btn" data-a="pl-new">${I.plus} Nueva playlist</button></div>` +
      (state.playlists.map((p) => `<div class="row" data-a="pl-open" data-id="${p.id}">${cover(getTrack(p.trackIds[0]), 'rc')}<div class="rm"><b>${esc(p.name)}</b><span>${p.trackIds.length} canciones</span></div></div>`).join('') || empty('Crea tu primera playlist.'));
  } else {
    const key = tab === 'artists' ? 'artist' : 'album';
    const g = new Map<string, Track[]>();
    for (const t of allKnown()) { const k = t[key]; if (k) (g.get(k) ?? g.set(k, []).get(k)!).push(t); }
    body = g.size ? [...g].sort((a, b) => b[1].length - a[1].length).map(([n, ts]) => `<div class="row" data-a="group" data-key="${reg(ts)}" data-title="${esc(n)}">${cover(ts[0], 'rc')}<div class="rm"><b>${esc(n)}</b><span>${ts.length} canciones</span></div></div>`).join('') : empty('Aún no hay datos. Guarda favoritos o descarga música.');
  }
  return `<h1>Biblioteca</h1><div class="carousel chips">${tabs.map(([k, l]) => `<button class="chip${tab === k ? ' on' : ''}" data-a="lib-tab" data-k="${k}">${l}</button>`).join('')}</div>${body}`;
}

function playlistHtml(id: string): string {
  const p = state.playlists.find((x) => x.id === id);
  if (!p) return empty('Playlist no encontrada.');
  const l = tracksOf(p.trackIds), k = reg(l);
  return backHeader(p.name) + `<div class="btns">${l.length ? `<button class="btn" data-a="play-all" data-list="${k}">${I.play} Reproducir</button><button class="btn ghost" data-a="shuffle-all" data-list="${k}">${I.shuffle}</button><button class="btn ghost" data-a="dl-list" data-id="${p.id}">${I.download}</button>` : ''}
    <button class="btn ghost sm" data-a="pl-rename" data-id="${p.id}">Renombrar</button><button class="btn danger sm" data-a="pl-del" data-id="${p.id}">Eliminar</button></div>` +
    (l.length ? l.map((t, i) => row(t, k, i, p.id)).join('') : empty('Playlist vacía. Usa ⋯ en cualquier canción para añadirla.'));
}

// ---------- DESCARGAS ----------
function downloadsHtml(): string {
  const recs = [...state.downloads.values()].sort((a, b) => b.at - a.at);
  const done = recs.filter((r) => r.status === 'done');
  const doneTracks = tracksOf(done.map((r) => r.trackId));
  const pending = recs.filter((r) => r.status !== 'done');
  const k = reg(doneTracks);
  return `<h1>Descargas</h1>
    <div class="notice">${storageLine()}</div>
    <div class="btns"><label class="btn ghost">${I.folder} Importar mis archivos<input type="file" id="imp" accept="audio/*" multiple hidden></label>
    ${recs.length ? `<button class="btn danger" data-a="dl-clear">Borrar todo</button>` : ''}</div>
    ${pending.length ? `<h2 class="sec">En curso</h2>${pending.map(dlItem).join('')}` : ''}
    <h2 class="sec">Disponibles sin conexión (${done.length})</h2>
    ${doneTracks.length ? playBtns(k) + doneTracks.map((t, i) => rowDl(t, i, k)).join('') : empty('Descarga canciones con licencia que lo permita (⋯ → Descargar) o importa tus propios archivos de audio.')}`;
}
function rowDl(t: Track, i: number, key: string): string {
  const r = state.downloads.get(t.id);
  return `<div class="row${player.current?.id === t.id ? ' cur' : ''}" data-a="play" data-list="${key}" data-i="${i}">${cover(t, 'rc')}<div class="rm"><b>${esc(t.title)}</b><span>${esc(t.artist)} · ${fmtBytes(r?.size ?? 0)}</span></div>
    <button class="ib" data-a="dl-rm" data-id="${esc(t.id)}" aria-label="Eliminar descarga">${I.trash}</button></div>`;
}
function dlItem(r: DownloadRec): string {
  const t = getTrack(r.trackId); const pct = r.total ? Math.round((r.received / r.total) * 100) : 0;
  const act = r.status === 'downloading' || r.status === 'queued'
    ? `<button class="ib" data-a="dl-pause" data-id="${esc(r.trackId)}" aria-label="Pausar">${I.pauseCircle}</button>`
    : `<button class="ib" data-a="dl-resume" data-id="${esc(r.trackId)}" aria-label="Reanudar">${I.play}</button>`;
  const label = r.status === 'error' ? `Error: ${esc(r.error ?? '')}` : r.status === 'paused' ? `Pausada · ${pct}%` : r.status === 'queued' ? 'En cola' : `${pct}% · ${fmtBytes(r.received)}`;
  return `<div class="row" style="cursor:default">${cover(t, 'rc')}<div class="rm"><b>${esc(t?.title ?? r.trackId)}</b><span>${label}</span><div class="prog"><i style="width:${pct}%"></i></div></div>${act}
    <button class="ib" data-a="dl-rm" data-id="${esc(r.trackId)}" aria-label="Cancelar">${I.close}</button></div>`;
}
const storageLine = () => `Espacio usado por la app: <b>${fmtBytes(usedBytes())}</b> <span id="quota"></span>`;
async function fillQuota(): Promise<void> {
  const est = await navigator.storage?.estimate?.(); const el = document.getElementById('quota');
  if (est?.quota && el) el.textContent = `· libre en el dispositivo: ${fmtBytes(est.quota - (est.usage ?? 0))}`;
}

// ---------- AJUSTES ----------
const eqHtml = () => `<div class="set"><span>Ecualizador</span><input type="checkbox" data-set="eqOn" ${state.settings.eqOn ? 'checked' : ''}></div>
  <div class="chips">${Object.keys(EQ_PRESETS).map((p) => `<button class="chip" data-a="eq-preset" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div>
  <div class="eq">${EQ_FREQS.map((f, i) => `<label>${f >= 1000 ? f / 1000 + ' kHz' : f + ' Hz'}<input type="range" min="-12" max="12" step="1" value="${state.settings.eqGains[i]}" data-eq="${i}"><span>${state.settings.eqGains[i]} dB</span></label>`).join('')}</div>`;

function settingsHtml(): string {
  const s = state.settings;
  const sel = (key: string, cur: string, opts: [string, string][]) => `<select data-set="${key}">${opts.map(([v, l]) => `<option value="${v}"${cur === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  return `<h1>Ajustes</h1>
  <div class="set"><span>Tema</span>${sel('theme', s.theme, [['dark', 'Oscuro'], ['light', 'Claro']])}</div>
  <div class="set"><span>Calidad de streaming<br><span class="mut small">Jamendo: 96 kbps / ~192 kbps</span></span>${sel('streamQuality', s.streamQuality, [['low', 'Ahorro de datos'], ['high', 'Alta']])}</div>
  <div class="set"><span>Calidad de descarga</span>${sel('downloadQuality', s.downloadQuality, [['low', 'Normal'], ['high', 'Alta']])}</div>
  <div class="set"><span>Descargar solo con Wi-Fi<br><span class="mut small">Depende de que el navegador informe el tipo de red</span></span><input type="checkbox" data-set="wifiOnly" ${s.wifiOnly ? 'checked' : ''}></div>
  <div class="set"><span>Reproducción continua<br><span class="mut small">Al acabar la cola, añade música relacionada</span></span><input type="checkbox" data-set="autoContinue" ${s.autoContinue ? 'checked' : ''}></div>
  <div class="set"><span>Fundido entre canciones: <b id="fadev">${s.fadeSeconds}s</b></span><input type="range" min="0" max="8" step="1" value="${s.fadeSeconds}" data-set="fadeSeconds" style="max-width:50%"></div>
  <h2 class="sec">Sonido</h2>${eqHtml()}
  <h2 class="sec">Catálogo Jamendo (música Creative Commons)</h2>
  <div class="set"><span>client_id<br><span class="mut small">Gratis en devportal.jamendo.com. Activa búsqueda y descargas de Jamendo.</span></span><input type="text" data-set="jamendoClientId" value="${esc(s.jamendoClientId)}" placeholder="pega tu client_id" autocomplete="off"></div>
  <h2 class="sec">Datos</h2>
  <div class="btns"><button class="btn ghost" data-a="export">Exportar copia</button><label class="btn ghost">Importar copia<input type="file" id="impbk" accept="application/json" hidden></label>
  <button class="btn ghost" data-a="clear-history">Borrar historial</button></div>
  <div class="notice">MusicFlow es de uso personal: todo se guarda solo en este dispositivo (sin cuentas, sin servidor). Audius se reproduce por streaming; solo se pueden descargar pistas cuya licencia lo permita (Jamendo/CC) y tus propios archivos.</div>`;
}

// ---------- hojas (menús) ----------
function openSheet(html: string): void { const s = $('sheet'); s.innerHTML = `<div class="sheet">${html}</div>`; s.classList.add('open'); }
function closeSheet(): void { $('sheet').classList.remove('open'); $('sheet').innerHTML = ''; }
const opt = (a: string, icon: string, label: string, extra = '') => `<button class="opt" data-a="${a}" ${extra}>${icon}<span>${label}</span></button>`;

function trackSheet(t: Track, ctx: string): void {
  const dl = state.downloads.get(t.id), can = canDownload(t);
  const dlOpt = dl?.status === 'done' ? opt('s-undl', I.trash, 'Quitar descarga', `data-id="${esc(t.id)}"`)
    : t.source === 'local' ? '' : opt('s-dl', I.download, can.ok ? 'Descargar para escuchar sin conexión' : `Descargar (${esc(can.reason ?? '')})`, `data-id="${esc(t.id)}"`);
  openSheet(`<h3>${esc(t.title)}<br><span class="mut small">${esc(t.artist)}</span></h3>
    ${opt('s-next', I.next, 'Reproducir a continuación', `data-id="${esc(t.id)}"`)}${opt('s-queue', I.queue, 'Añadir a la cola', `data-id="${esc(t.id)}"`)}
    ${opt('fav', state.favs.has(t.id) ? I.heartOn : I.heart, state.favs.has(t.id) ? 'Quitar de favoritos' : 'Añadir a favoritos', `data-id="${esc(t.id)}" data-close="1"`)}
    ${opt('s-pl', I.plus, 'Añadir a playlist', `data-id="${esc(t.id)}"`)}${dlOpt}
    ${t.source !== 'local' ? opt('s-artist', I.search, `Ver más de ${esc(t.artist)}`, `data-id="${esc(t.id)}"`) : ''}
    ${ctx ? opt('s-rmpl', I.close, 'Quitar de esta playlist', `data-id="${esc(t.id)}" data-ctx="${esc(ctx)}"`) : ''}
    ${t.license ? `<p class="mut small">Licencia: ${esc(t.license)}</p>` : ''}`);
}
function playlistPicker(t: Track): void {
  openSheet(`<h3>Añadir a playlist</h3>${opt('s-pl-new', I.plus, 'Nueva playlist', `data-id="${esc(t.id)}"`)}
    ${state.playlists.map((p) => opt('s-pl-add', I.library, `${esc(p.name)} <span class="mut small">(${p.trackIds.length})</span>`, `data-id="${esc(t.id)}" data-pl="${p.id}"`)).join('')}`);
}
function soundSheet(): void {
  const left = player.sleepAt ? Math.max(0, Math.round((player.sleepAt - Date.now()) / 60000)) : 0;
  openSheet(`<h3>Temporizador para dormir</h3>${player.sleepAt ? `<p class="mut">Se detendrá en ~${left} min</p>` : player.sleepEnd ? '<p class="mut">Se detendrá al terminar la canción</p>' : ''}
    <div class="chips">${[15, 30, 45, 60].map((m) => `<button class="chip" data-a="sleep" data-m="${m}">${m} min</button>`).join('')}<button class="chip" data-a="sleep" data-m="end">Fin de la canción</button><button class="chip" data-a="sleep" data-m="0">Cancelar</button></div>
    <h3>Ecualizador</h3>${eqHtml()}`);
}

// ---------- reproductor ----------
function renderMini(): void {
  const t = player.current, m = $('mini');
  document.body.classList.toggle('has-mini', !!t);
  if (!t) { m.innerHTML = ''; return; }
  m.innerHTML = `<div class="mini" data-a="open-full">${cover(t, '')}<div class="rm"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></div>
    <button class="ib" data-a="toggle" aria-label="Reproducir/Pausar">${player.playing ? I.pause : I.play}</button><button class="ib" data-a="next" aria-label="Siguiente">${I.next}</button>
    <div class="mprog"><i id="mprog"></i></div></div>`;
  updateTime();
}

const WAVE_N = 48;
let waveOn = -1;
let seekFrac = 0;
const tints = new Map<string, string>();

function waveBars(id: string): string {
  const sd = hue(id);
  return Array.from({ length: WAVE_N }, (_, i) => `<span style="height:${Math.round(10 + Math.abs(Math.sin(i * 0.7 + sd)) * 18 + Math.abs(Math.cos(i * 1.9 + sd)) * 14)}px"></span>`).join('');
}
function paintWave(n: number): void {
  const w = document.getElementById('wave'); if (!w || n === waveOn) return;
  waveOn = n;
  Array.from(w.children).forEach((c, i) => c.classList.toggle('on', i < n));
}

/** Color dinámico: el fondo del reproductor toma el tono dominante de la portada. */
async function applyTint(t: Track): Promise<void> {
  const f = $('full');
  const fallback = `hsl(${hue(t.title + t.artist)} 55% 22%)`;
  f.style.setProperty('--tint', tints.get(t.id) ?? fallback);
  if (!t.cover || tints.has(t.id)) return;
  try {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.src = t.cover; await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const x = c.getContext('2d')!; x.drawImage(img, 0, 0, 8, 8);
    const d = x.getImageData(0, 0, 8, 8).data;
    let best = [40, 30, 90], bs = -1;
    for (let i = 0; i < d.length; i += 4) {
      const sat = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
      if (sat > bs) { bs = sat; best = [d[i], d[i + 1], d[i + 2]]; }
    }
    const col = `rgb(${best.map((v) => Math.round(v * 0.42)).join(',')})`;
    tints.set(t.id, col);
    if (player.current?.id === t.id) f.style.setProperty('--tint', col);
  } catch { tints.set(t.id, fallback); }
}

function renderFull(): void {
  const t = player.current, f = $('full');
  if (!t) { f.innerHTML = ''; return; }
  const q = player.q, badge = dlBadge(t.id);
  void applyTint(t);
  waveOn = -1;
  f.innerHTML = `<div class="fp-head"><button class="ib" data-a="close-full" aria-label="Cerrar">${I.down}</button><span class="mono">${player.loading ? 'Cargando…' : 'Reproduciendo'}</span><button class="ib" data-a="more-current" aria-label="Más">${I.more}</button></div>
    <div class="fp-cover">${cover(t, '')}</div>
    <div class="fp-meta"><div><h2>${esc(t.title)}</h2><p>${esc(t.artist)}${badge ? ` · <span class="dlb" style="display:inline-flex">${badge}</span>` : ''}</p></div><button class="ib on" data-a="fav" data-id="${esc(t.id)}" aria-label="Favorito">${state.favs.has(t.id) ? I.heartOn : I.heart}</button></div>
    <div id="wave" class="wave" role="slider" aria-label="Progreso" tabindex="0">${waveBars(t.id)}</div>
    <div class="times"><span id="tcur">0:00</span><span id="tdur">${fmtTime(player.duration)}</span></div>
    <div class="ctrls"><button class="ib${q.shuffle ? ' on' : ''}" data-a="shuffle" aria-label="Aleatorio">${I.shuffle}</button><button class="ib" data-a="prev" aria-label="Anterior">${I.prev}</button>
      <button class="play" data-a="toggle" aria-label="Reproducir/Pausar">${player.playing ? I.pause : I.play}</button><button class="ib" data-a="next" aria-label="Siguiente">${I.next}</button>
      <button class="ib${q.repeat !== 'off' ? ' on' : ''}${q.repeat === 'one' ? ' rep1' : ''}" data-a="repeat" aria-label="Repetir">${I.repeat}</button></div>
    <div class="fp-row"><button class="chip" data-a="back15">−15s</button><input type="range" id="vol" min="0" max="1" step="0.01" value="${state.settings.volume}" aria-label="Volumen"><button class="chip" data-a="fwd30">+30s</button></div>
    <div class="btns" style="justify-content:center"><button class="chip${queueOpen ? ' on' : ''}" data-a="queue-toggle">Cola · ${q.items.length}</button><button class="chip" data-a="sound">Ecualizador</button><button class="chip" data-a="sound">Dormir</button>
      ${canDownload(t).ok && state.downloads.get(t.id)?.status !== 'done' ? `<button class="chip" data-a="s-dl" data-id="${esc(t.id)}">Descargar</button>` : ''}</div>
    ${queueOpen ? `<div class="qlist">${q.items.map((x, i) => `<div class="row${i === q.index ? ' cur' : ''}" data-a="q-jump" data-i="${i}"><span class="q-i">${i + 1}</span>${cover(x, 'rc')}<div class="rm"><b>${esc(x.title)}</b><span>${esc(x.artist)}</span></div>
      <button class="ib" data-a="q-up" data-i="${i}" aria-label="Subir">${I.up}</button><button class="ib" data-a="q-down" data-i="${i}" aria-label="Bajar">${I.down}</button><button class="ib" data-a="q-rm" data-i="${i}" aria-label="Quitar">${I.close}</button></div>`).join('')}</div>` : ''}`;
  updateTime();
}

function updateTime(): void {
  const d = player.duration, p = player.position;
  const prog = document.getElementById('mprog'); if (prog) prog.style.width = d ? `${(p / d) * 100}%` : '0';
  if (!seeking) paintWave(d ? Math.round((p / d) * WAVE_N) : 0);
  const c = document.getElementById('tcur'), e = document.getElementById('tdur');
  if (c && !seeking) c.textContent = fmtTime(p);
  if (e) e.textContent = fmtTime(d);
}

function waveSeek(e: PointerEvent, commit: boolean): void {
  const w = document.getElementById('wave'); if (!w) return;
  const r = w.getBoundingClientRect();
  seekFrac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  paintWave(Math.round(seekFrac * WAVE_N));
  const c = document.getElementById('tcur'); if (c) c.textContent = fmtTime(seekFrac * player.duration);
  if (commit) { player.seek(seekFrac * player.duration); seeking = false; }
}

// ---------- acciones ----------
const trackOf = (id?: string): Track | undefined => (id ? getTrack(id) : undefined);

async function doDownload(t: Track): Promise<void> {
  const err = await enqueue(t);
  toast(err ?? `Descargando «${t.title}»`);
}

async function onClick(e: Event): Promise<void> {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-a]'); if (!el) return;
  const a = el.dataset.a!, d = el.dataset;
  if (el.tagName === 'A') e.preventDefault();
  switch (a) {
    case 'nav': go((d.v === 'library' ? { name: 'library', tab: 'favs' } : { name: d.v }) as View, false); break;
    case 'back': back(); break;
    case 'play': { const l = lists.get(d.list!); if (l) void player.playList(l, Number(d.i)); break; }
    case 'play-all': { const l = lists.get(d.list!); if (l) { player.setShuffle(false); void player.playList(l, 0); } break; }
    case 'shuffle-all': { const l = lists.get(d.list!); if (l) { player.setShuffle(true); void player.playList(l, Math.floor(Math.random() * l.length)); } break; }
    case 'fav': { e.stopPropagation(); const t = trackOf(d.id); if (t) { const on = await toggleFav(t); toast(on ? 'Añadida a favoritos' : 'Quitada de favoritos'); } if (d.close) closeSheet(); break; }
    case 'more': { e.stopPropagation(); const t = trackOf(d.id); if (t) trackSheet(t, d.ctx ?? ''); break; }
    case 'more-current': if (player.current) trackSheet(player.current, ''); break;
    case 's-next': { const t = trackOf(d.id); if (t) { player.playNext(t); toast('Se reproducirá a continuación'); } closeSheet(); break; }
    case 's-queue': { const t = trackOf(d.id); if (t) { player.enqueue(t); toast('Añadida a la cola'); } closeSheet(); break; }
    case 's-dl': { const t = trackOf(d.id); if (t) await doDownload(t); closeSheet(); break; }
    case 's-undl': { await remove(d.id!); toast('Descarga eliminada'); closeSheet(); break; }
    case 's-pl': { const t = trackOf(d.id); if (t) playlistPicker(t); break; }
    case 's-pl-add': { const t = trackOf(d.id); if (t) toast((await addToPlaylist(d.pl!, t)) ? 'Añadida a la playlist' : 'Ya estaba en la playlist'); closeSheet(); break; }
    case 's-pl-new': { const t = trackOf(d.id); const n = prompt('Nombre de la playlist'); if (t && n) { const p = await createPlaylist(n); await addToPlaylist(p.id, t); toast('Playlist creada'); } closeSheet(); break; }
    case 's-rmpl': { const p = state.playlists.find((x) => x.id === d.ctx); if (p) { p.trackIds = p.trackIds.filter((i) => i !== d.id); await savePlaylist(p); } closeSheet(); render(); break; }
    case 's-artist': { const t = trackOf(d.id); closeSheet(); closeFull(); if (t) go({ name: 'artist', artist: t.artist }); break; }
    case 'genre': { const g = GENRES.find((x) => x.key === d.key); if (g) go({ name: 'genre', g }); break; }
    case 'mood': { const g = MOODS.find((x) => x.key === d.key); if (g) go({ name: 'genre', g }); break; }
    case 'group': go({ name: 'group', title: d.title!, key: d.key! }); break;
    case 'mic': voiceSearch(); break;
    case 'use-search': { query = d.q!; const i = document.getElementById('q') as HTMLInputElement | null; if (i) { i.value = query; void runSearch(vt, true); } else { go({ name: 'search' }); } break; }
    case 'del-search': { e.stopPropagation(); await removeSearch(d.q); const b = document.getElementById('sbody'); if (b && !query) b.innerHTML = discoverHtml(); break; }
    case 'clear-searches': await removeSearch(); $('sbody').innerHTML = discoverHtml(); break;
    case 'kind': sf.kind = d.k!; renderResults(); break;
    case 'lib-tab': view = { name: 'library', tab: d.k! }; render(); break;
    case 'pl-open': go({ name: 'playlist', id: d.id! }); break;
    case 'pl-new': { const n = prompt('Nombre de la playlist'); if (n) { await createPlaylist(n); render(); } break; }
    case 'pl-rename': { const p = state.playlists.find((x) => x.id === d.id); const n = p && prompt('Nuevo nombre', p.name); if (p && n) { p.name = n.trim() || p.name; await savePlaylist(p); render(); } break; }
    case 'pl-del': if (confirm('¿Eliminar esta playlist? Las canciones no se borran.')) { await deletePlaylist(d.id!); view = { name: 'library', tab: 'playlists' }; render(); } break;
    case 'dl-list': { const p = state.playlists.find((x) => x.id === d.id); let n = 0; for (const t of tracksOf(p?.trackIds ?? [])) if (canDownload(t).ok && !(await enqueue(t))) n++; toast(n ? `Descargando ${n} canciones` : 'Ninguna canción de la lista permite descarga'); break; }
    case 'dl-pause': await pause(d.id!); break;
    case 'dl-resume': await resume(d.id!); break;
    case 'dl-rm': await remove(d.id!); toast('Eliminada'); break;
    case 'dl-clear': if (confirm('¿Borrar TODAS las descargas y archivos importados?')) { await removeAll(); toast('Descargas borradas'); } break;
    case 'clear-history': if (confirm('¿Borrar el historial de reproducción?')) { await clearHistory(); toast('Historial borrado'); } break;
    case 'export': await exportBackup(); break;
    case 'eq-preset': { await saveSettings({ eqGains: [...EQ_PRESETS[d.p!]], eqOn: true }); player.applyEq(); if ($('sheet').classList.contains('open')) soundSheet(); else render(); break; }
    case 'sleep': { const m = d.m === 'end' ? 'end' : Number(d.m) || null; player.setSleep(m); toast(m ? 'Temporizador activado' : 'Temporizador cancelado'); closeSheet(); break; }
    case 'sound': soundSheet(); break;
    case 'open-full': openFull(); break;
    case 'close-full': closeFull(); break;
    case 'toggle': e.stopPropagation(); player.toggle(); break;
    case 'next': e.stopPropagation(); void player.next(); break;
    case 'prev': void player.prev(); break;
    case 'shuffle': player.setShuffle(!player.q.shuffle); break;
    case 'repeat': player.cycleRepeat(); break;
    case 'back15': player.seekBy(-15); break;
    case 'fwd30': player.seekBy(30); break;
    case 'queue-toggle': queueOpen = !queueOpen; renderFull(); break;
    case 'q-jump': void player.jump(Number(d.i)); break;
    case 'q-up': e.stopPropagation(); player.moveItem(Number(d.i), Number(d.i) - 1); break;
    case 'q-down': e.stopPropagation(); player.moveItem(Number(d.i), Number(d.i) + 1); break;
    case 'q-rm': e.stopPropagation(); player.removeAt(Number(d.i)); break;
  }
}

async function onChange(e: Event): Promise<void> {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  const ac = el.dataset.aChange;
  if (ac) { if (ac === 'src') sf.source = el.value; if (ac === 'genre') sf.genre = el.value; if (ac === 'year') sf.year = el.value; renderResults(); return; }
  if (el.id === 'imp') { const n = await importFiles((el as HTMLInputElement).files!); toast(n ? `${n} archivo(s) importados` : 'No se encontró audio válido'); return; }
  if (el.id === 'impbk') { await importBackup((el as HTMLInputElement).files?.[0]); return; }
  if (el.dataset.eq != null) return; // se maneja en 'input'
  const key = el.dataset.set; if (!key) return;
  const v = el.type === 'checkbox' ? (el as HTMLInputElement).checked : el.type === 'range' ? Number(el.value) : el.value;
  await saveSettings({ [key]: key === 'jamendoClientId' ? String(v).trim() : v });
  if (key === 'theme') applyTheme();
  if (key === 'eqOn') player.applyEq();
  if (key === 'jamendoClientId') toast(v ? 'Jamendo activado' : 'Jamendo desactivado');
}

function onInput(e: Event): void {
  const el = e.target as HTMLInputElement;
  if (el.id === 'vol') { player.setVolume(Number(el.value)); void saveSettings({ volume: Number(el.value) }); return; }
  if (el.dataset.eq != null) {
    const g = [...state.settings.eqGains]; g[Number(el.dataset.eq)] = Number(el.value);
    state.settings.eqGains = g; state.settings.eqOn = true; player.applyEq();
    (el.nextElementSibling as HTMLElement).textContent = `${el.value} dB`;
    void saveSettings({ eqGains: g, eqOn: true });
  }
  if (el.dataset.set === 'fadeSeconds') { const f = document.getElementById('fadev'); if (f) f.textContent = `${el.value}s`; }
}

function openFull(): void { if (!player.current) return; renderFull(); $('full').classList.add('open'); }
function closeFull(): void { $('full').classList.remove('open'); }
function applyTheme(): void { document.documentElement.dataset.theme = state.settings.theme; }

// ---------- copia de seguridad ----------
async function exportBackup(): Promise<void> {
  const ids = new Set<string>([...state.favs, ...state.playlists.flatMap((p) => p.trackIds)]);
  const data = {
    app: 'musicflow', version: 1, settings: state.settings, favorites: state.favOrder, playlists: state.playlists,
    searches: state.searches, tracks: tracksOf([...ids]).filter((t) => t.source !== 'local'),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = `musicflow-copia-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000); toast('Copia exportada (sin el audio descargado)');
}
async function importBackup(f?: File): Promise<void> {
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.app !== 'musicflow') throw new Error('Archivo no válido');
    for (const t of d.tracks as Track[]) await cacheTrack(t);
    for (const id of [...(d.favorites as string[])].reverse()) { const t = getTrack(id); if (t && !state.favs.has(id)) await toggleFav(t); }
    for (const p of d.playlists as Playlist[]) if (!state.playlists.some((x) => x.id === p.id)) { state.playlists.push(p); await savePlaylist(p); }
    await saveSettings({ ...d.settings }); applyTheme();
    toast('Copia restaurada'); render();
  } catch (e) { toast(`No se pudo importar: ${(e as Error).message}`); }
}

// ---------- arranque ----------
export function startApp(): void {
  $('app').innerHTML = `<div id="view"></div><div id="mini"></div><nav id="nav"></nav>`;
  document.body.insertAdjacentHTML('beforeend', `<section id="full" class="full"></section><div id="sheet"></div><div id="toast"></div>`);
  applyTheme();
  document.addEventListener('click', (e) => { if ((e.target as HTMLElement).id === 'sheet') closeSheet(); else void onClick(e); });
  document.addEventListener('change', (e) => void onChange(e));
  document.addEventListener('input', onInput);
  document.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).closest('#wave')) { seeking = true; waveSeek(e, false); } });
  document.addEventListener('pointermove', (e) => { if (seeking) waveSeek(e, false); });
  document.addEventListener('pointerup', (e) => { if (seeking) waveSeek(e, true); });

  player.onQueueEnd = async () => {
    const c = player.current; if (!c) return [];
    const r = await searchAll(c.genre || c.artist, state.settings);
    return shuffled(r.tracks).slice(0, 12);
  };
  player.on((k, msg) => {
    if (k === 'time') return updateTime();
    if (k === 'error') return toast(msg ?? 'Error de reproducción');
    if (k === 'sleep') return;
    renderMini();
    if ($('full').classList.contains('open') || k === 'track') renderFull();
    if (k === 'track') {
      document.querySelectorAll('.row.cur').forEach((n) => n.classList.remove('cur'));
      document.querySelectorAll<HTMLElement>('[data-a=play]').forEach((n) => {
        if (n.classList.contains('row') && lists.get(n.dataset.list!)?.[Number(n.dataset.i)]?.id === player.current?.id) n.classList.add('cur');
      });
    }
  });

  let tm: number | undefined;
  onStore((what) => {
    if (what === 'favs') {
      document.querySelectorAll<HTMLElement>('[data-a=fav]').forEach((b) => { b.innerHTML = state.favs.has(b.dataset.id!) ? I.heartOn : I.heart; });
      if (view.name === 'library') render();
    }
    if (what === 'playlists' && (view.name === 'library' || view.name === 'playlist')) render();
    if (what === 'downloads') {
      document.querySelectorAll<HTMLElement>('.dlb').forEach((n) => { if (n.dataset.id) n.innerHTML = dlBadge(n.dataset.id); });
      if (view.name === 'downloads') {
        clearTimeout(tm);
        tm = window.setTimeout(() => { const y = $('view').scrollTop; render(); $('view').scrollTop = y; }, 400);
      }
    }
  });
  window.addEventListener('online', () => { toast('Conexión recuperada'); if (view.name === 'home') render(); });
  window.addEventListener('offline', () => { toast('Sin conexión: solo descargas'); if (view.name === 'home' || view.name === 'search') render(); });
  render(); renderMini();
}
