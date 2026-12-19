// Proveedores de catálogo. Solo fuentes que permiten reproducir/descargar de forma legítima:
//  - Audius: API pública gratuita (streaming, sin descarga).
//  - Jamendo: música con licencias Creative Commons (descarga permitida según pista). Requiere client_id gratuito.
import type { Settings, Track } from './types';
import { relevance } from './util';

const APP = 'musicflow_personal';

// ---------- Audius ----------
const AU = 'https://api.audius.co/v1';
interface AudiusTrack {
  id: string; title: string; duration: number; genre?: string; release_date?: string; is_streamable?: boolean;
  is_unlisted?: boolean; is_downloadable?: boolean; license?: string | null;
  artwork?: Record<string, string> | null; user?: { name?: string };
}
function mapAudius(d: AudiusTrack): Track {
  return {
    id: `audius:${d.id}`, source: 'audius', title: d.title, artist: d.user?.name ?? 'Desconocido',
    genre: d.genre, year: d.release_date ? new Date(d.release_date).getFullYear() : undefined,
    duration: d.duration, cover: d.artwork?.['480x480'] ?? d.artwork?.['150x150'],
    streamUrl: `${AU}/tracks/${d.id}/stream?app_name=${APP}`,
    // Audius solo se transmite: la descarga offline no se ofrece aunque la pista sea "descargable".
    downloadable: false, license: d.license ?? undefined,
  };
}
async function audiusGet(path: string): Promise<Track[]> {
  const r = await fetch(`${AU}${path}${path.includes('?') ? '&' : '?'}app_name=${APP}`);
  if (!r.ok) throw new Error(`Audius ${r.status}`);
  const j = (await r.json()) as { data: AudiusTrack[] };
  return (j.data ?? []).filter((d) => d.is_streamable !== false && !d.is_unlisted && d.duration > 20).map(mapAudius);
}
export const audius = {
  search: (q: string, limit = 25) => audiusGet(`/tracks/search?query=${encodeURIComponent(q)}&limit=${limit}`),
  trending: (genre?: string, limit = 20) =>
    audiusGet(`/tracks/trending?time=week&limit=${limit}${genre ? `&genre=${encodeURIComponent(genre)}` : ''}`),
};

// ---------- Jamendo ----------
const JM = 'https://api.jamendo.com/v3.0';
interface JamendoTrack {
  id: string; name: string; duration: number; artist_name: string; album_name?: string; image?: string;
  album_image?: string; audio?: string; audiodownload?: string; audiodownload_allowed?: boolean;
  license_ccurl?: string; releasedate?: string;
}
function mapJamendo(d: JamendoTrack, s: Settings, tag?: string): Track {
  const q = s.streamQuality === 'high' ? 'mp32' : 'mp31';
  const dq = s.downloadQuality === 'high' ? 'mp32' : 'mp31';
  const dl = d.audiodownload ? `${d.audiodownload}${d.audiodownload.includes('?') ? '&' : '?'}audiodlformat=${dq}` : undefined;
  return {
    id: `jamendo:${d.id}`, source: 'jamendo', title: d.name, artist: d.artist_name, album: d.album_name,
    genre: tag, year: d.releasedate ? Number(d.releasedate.slice(0, 4)) : undefined, duration: d.duration,
    cover: d.image || d.album_image, streamUrl: d.audio ? d.audio.replace(/format=mp3\d?/, `format=${q}`) : undefined,
    downloadUrl: dl, downloadable: !!d.audiodownload_allowed && !!dl, license: d.license_ccurl,
  };
}
async function jamendoGet(s: Settings, params: Record<string, string>, tag?: string): Promise<Track[]> {
  if (!s.jamendoClientId) return [];
  const qs = new URLSearchParams({
    client_id: s.jamendoClientId, format: 'json', limit: '25', imagesize: '300', audioformat: 'mp32',
    include: 'licenses', ...params,
  });
  const r = await fetch(`${JM}/tracks/?${qs}`);
  if (!r.ok) throw new Error(`Jamendo ${r.status}`);
  const j = (await r.json()) as { headers: { status: string; error_message?: string }; results: JamendoTrack[] };
  if (j.headers.status !== 'success') throw new Error(j.headers.error_message ?? 'Jamendo: error');
  return j.results.filter((d) => d.audio).map((d) => mapJamendo(d, s, tag));
}
export const jamendo = {
  search: (s: Settings, q: string) => jamendoGet(s, { search: q, order: 'relevance' }),
  popular: (s: Settings, tag?: string) => jamendoGet(s, { order: 'popularity_week', ...(tag ? { tags: tag } : {}) }, tag),
};

// ---------- Búsqueda unificada ----------
export interface SearchResult { tracks: Track[]; errors: string[] }

/** Consulta todos los proveedores en paralelo, tolera fallos parciales y ordena por relevancia. */
export async function searchAll(q: string, s: Settings): Promise<SearchResult> {
  const jobs = [
    { name: 'Audius', p: audius.search(q) },
    { name: 'Jamendo', p: jamendo.search(s, q) },
  ];
  const res = await Promise.allSettled(jobs.map((j) => j.p));
  const tracks: Track[] = [], errors: string[] = [];
  res.forEach((r, i) => (r.status === 'fulfilled' ? tracks.push(...r.value) : errors.push(`${jobs[i].name}: ${r.reason?.message ?? r.reason}`)));
  const seen = new Set<string>();
  const unique = tracks.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
  unique.sort((a, b) => relevance(b, q) - relevance(a, q));
  return { tracks: unique, errors };
}

const AUDIUS_GENRES: Record<string, string> = {
  pop: 'Pop', rock: 'Rock', jazz: 'Jazz', 'hip-hop': 'Hip-Hop/Rap', rap: 'Hip-Hop/Rap',
  electronica: 'Electronic', clasica: 'Classical', latin: 'Latin',
};

/** Tendencias de la semana por género (o globales). */
export async function trending(s: Settings, key?: string): Promise<Track[]> {
  const [a, j] = await Promise.allSettled([
    audius.trending(key ? AUDIUS_GENRES[key] : undefined, 15),
    jamendo.popular(s, key),
  ]);
  const out: Track[] = [];
  const A = a.status === 'fulfilled' ? a.value : [], J = j.status === 'fulfilled' ? j.value : [];
  for (let i = 0; i < Math.max(A.length, J.length); i++) { if (J[i]) out.push(J[i]); if (A[i]) out.push(A[i]); }
  return out;
}

export interface Genre { key: string; label: string; query: string; tag?: string }
export const GENRES: Genre[] = [
  { key: 'reggaeton', label: 'Reguetón', query: 'reggaeton' },
  { key: 'vallenato', label: 'Vallenato', query: 'vallenato' },
  { key: 'salsa', label: 'Salsa', query: 'salsa' },
  { key: 'merengue', label: 'Merengue', query: 'merengue' },
  { key: 'bachata', label: 'Bachata', query: 'bachata' },
  { key: 'pop', label: 'Pop', query: 'pop' },
  { key: 'rock', label: 'Rock', query: 'rock' },
  { key: 'electronica', label: 'Electrónica', query: 'electronic' },
  { key: 'popular', label: 'Popular colombiana', query: 'musica popular colombia' },
  { key: 'ranchera', label: 'Rancheras', query: 'ranchera' },
  { key: 'hip-hop', label: 'Hip-hop', query: 'hip hop' },
  { key: 'rap', label: 'Rap', query: 'rap' },
  { key: 'cristiana', label: 'Cristiana', query: 'cristiana worship' },
  { key: 'clasica', label: 'Clásica', query: 'classical' },
  { key: 'jazz', label: 'Jazz', query: 'jazz' },
  { key: 'romantica', label: 'Romántica', query: 'romantic love' },
  { key: 'instrumental', label: 'Instrumental', query: 'instrumental' },
];
export const MOODS: Genre[] = [
  { key: 'estudiar', label: 'Para estudiar', query: 'study focus lofi' },
  { key: 'entrenar', label: 'Para entrenar', query: 'workout energy' },
  { key: 'dormir', label: 'Para dormir', query: 'sleep ambient calm' },
  { key: 'romantica2', label: 'Romántica', query: 'romantic love' },
  { key: 'fiesta', label: 'Para fiestas', query: 'party dance' },
];
