import type { Track } from './types';

export const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return `${n.toFixed(n >= 100 ? 0 : 1)} ${u[i]}`;
}

export const norm = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** Corrección ortográfica: devuelve el término del vocabulario más cercano (o null). */
export function suggestCorrection(query: string, vocab: string[]): string | null {
  const q = norm(query);
  if (q.length < 4) return null;
  let best: string | null = null, bestD = Infinity;
  for (const v of new Set(vocab)) {
    const nv = norm(v);
    if (nv === q) return null; // ya existe tal cual
    if (Math.abs(nv.length - q.length) > 2) continue;
    const d = levenshtein(q, nv);
    if (d < bestD) { bestD = d; best = v; }
  }
  const limit = q.length <= 5 ? 1 : 2;
  return best && bestD <= limit ? best : null;
}

/** Puntuación de relevancia de una pista para una consulta (mayor = mejor). */
export function relevance(t: Track, query: string): number {
  const q = norm(query);
  if (!q) return 0;
  const title = norm(t.title), artist = norm(t.artist), album = norm(t.album ?? ''), genre = norm(t.genre ?? '');
  let s = 0;
  if (title === q) s += 100; else if (title.startsWith(q)) s += 70; else if (title.includes(q)) s += 45;
  if (artist === q) s += 80; else if (artist.startsWith(q)) s += 55; else if (artist.includes(q)) s += 35;
  if (album.includes(q)) s += 15;
  if (genre.includes(q)) s += 10;
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1) s += words.filter((w) => (title + ' ' + artist).includes(w)).length * 8;
  return s;
}

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let t: ReturnType<typeof setTimeout>;
  return (...a: A) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export const uid = (): string => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function hue(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function shuffled<T>(arr: T[], rand: () => number = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
