// Estado en memoria sincronizado con IndexedDB (favoritos, playlists, descargas, ajustes, historial).
import { DEFAULT_SETTINGS, type DownloadRec, type HistoryEntry, type Playlist, type Settings, type Track } from './types';
import { dbAll, dbDel, dbGet, dbPut, kvGet, kvSet } from './db';
import { uid } from './util';

type Listener = (what: string) => void;
const listeners = new Set<Listener>();
export const onStore = (fn: Listener) => { listeners.add(fn); return () => listeners.delete(fn); };
export const emit = (what: string) => listeners.forEach((l) => l(what));

export const state = {
  settings: { ...DEFAULT_SETTINGS } as Settings,
  favs: new Set<string>(),
  favOrder: [] as string[],
  playlists: [] as Playlist[],
  downloads: new Map<string, DownloadRec>(),
  searches: [] as string[],
  trackCache: new Map<string, Track>(),
  history: [] as HistoryEntry[],
};

export async function loadStore(): Promise<void> {
  state.settings = { ...DEFAULT_SETTINGS, ...(await kvGet<Partial<Settings>>('settings', {})) };
  const favs = (await dbAll<{ id: string; at: number }>('favorites')).sort((a, b) => b.at - a.at);
  state.favs = new Set(favs.map((f) => f.id)); state.favOrder = favs.map((f) => f.id);
  state.playlists = (await dbAll<Playlist>('playlists')).sort((a, b) => a.created - b.created);
  state.downloads = new Map((await dbAll<DownloadRec>('downloads')).map((d) => [d.trackId, d]));
  state.searches = await kvGet<string[]>('searches', []);
  state.history = await dbAll<HistoryEntry>('history');
  for (const t of await dbAll<Track>('tracks')) state.trackCache.set(t.id, t);
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  state.settings = { ...state.settings, ...patch };
  await kvSet('settings', state.settings);
  emit('settings');
}

/** Guarda la ficha de la pista para poder mostrarla offline (favoritos, historial, descargas). */
export async function cacheTrack(t: Track): Promise<void> {
  state.trackCache.set(t.id, t);
  await dbPut('tracks', t);
}
export const getTrack = (id: string): Track | undefined => state.trackCache.get(id);
export const tracksOf = (ids: string[]): Track[] => ids.map(getTrack).filter((t): t is Track => !!t);

export async function toggleFav(t: Track): Promise<boolean> {
  await cacheTrack(t);
  if (state.favs.has(t.id)) {
    state.favs.delete(t.id); state.favOrder = state.favOrder.filter((i) => i !== t.id);
    await dbDel('favorites', t.id); emit('favs'); return false;
  }
  state.favs.add(t.id); state.favOrder.unshift(t.id);
  await dbPut('favorites', { id: t.id, at: Date.now() }); emit('favs'); return true;
}

export async function addSearch(q: string): Promise<void> {
  q = q.trim(); if (!q) return;
  state.searches = [q, ...state.searches.filter((s) => s.toLowerCase() !== q.toLowerCase())].slice(0, 20);
  await kvSet('searches', state.searches);
}
export async function removeSearch(q?: string): Promise<void> {
  state.searches = q ? state.searches.filter((s) => s !== q) : [];
  await kvSet('searches', state.searches);
}

export async function createPlaylist(name: string, trackIds: string[] = []): Promise<Playlist> {
  const p: Playlist = { id: uid(), name: name.trim() || 'Nueva playlist', trackIds, created: Date.now() };
  state.playlists.push(p); await dbPut('playlists', p); emit('playlists'); return p;
}
export async function savePlaylist(p: Playlist): Promise<void> { await dbPut('playlists', p); emit('playlists'); }
export async function deletePlaylist(id: string): Promise<void> {
  state.playlists = state.playlists.filter((p) => p.id !== id); await dbDel('playlists', id); emit('playlists');
}
export async function addToPlaylist(pid: string, t: Track): Promise<boolean> {
  const p = state.playlists.find((x) => x.id === pid); if (!p || p.trackIds.includes(t.id)) return false;
  await cacheTrack(t); p.trackIds.push(t.id); await savePlaylist(p); return true;
}

export async function logPlay(t: Track, listened: number): Promise<void> {
  const h: HistoryEntry = { trackId: t.id, at: Date.now(), listened };
  await cacheTrack(t);
  const id = (await dbPut('history', h)) as number; h.id = id;
  state.history.push(h); emit('history');
}
export async function clearHistory(): Promise<void> {
  const { dbClear } = await import('./db'); await dbClear('history'); state.history = []; emit('history');
}

export function recentTracks(limit = 20): Track[] {
  const seen = new Set<string>(), out: Track[] = [];
  for (const h of [...state.history].sort((a, b) => b.at - a.at)) {
    if (seen.has(h.trackId)) continue; seen.add(h.trackId);
    const t = getTrack(h.trackId); if (t) out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}
export function mostPlayed(limit = 50): Track[] {
  const c = new Map<string, number>();
  for (const h of state.history) c.set(h.trackId, (c.get(h.trackId) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => getTrack(id)).filter((t): t is Track => !!t);
}
/** Géneros más escuchados/favoritos → base de "Para ti". */
export function topGenres(limit = 3): string[] {
  const c = new Map<string, number>();
  const bump = (id: string, w: number) => { const g = getTrack(id)?.genre; if (g) c.set(g, (c.get(g) ?? 0) + w); };
  state.history.forEach((h) => bump(h.trackId, 1));
  state.favs.forEach((id) => bump(id, 3));
  return [...c].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([g]) => g);
}
export function topArtists(limit = 3): string[] {
  const c = new Map<string, number>();
  const bump = (id: string, w: number) => { const a = getTrack(id)?.artist; if (a) c.set(a, (c.get(a) ?? 0) + w); };
  state.history.forEach((h) => bump(h.trackId, 1));
  state.favs.forEach((id) => bump(id, 3));
  return [...c].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([a]) => a);
}

export async function getStored<T>(s: 'tracks', k: string) { return dbGet<T>(s, k); }
