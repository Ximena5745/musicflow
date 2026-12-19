// Descargas offline REALES: se baja el archivo de audio por HTTP (con progreso, pausa/reanudación por
// cabecera Range) y se guarda en el almacenamiento privado de la app (IndexedDB). Solo pistas cuya
// licencia/proveedor permite la descarga (Jamendo con audiodownload_allowed, o archivos propios).
import type { DownloadRec, Track } from './types';
import { blobDel, blobGet, blobPut, dbDel, dbPut } from './db';
import { cacheTrack, emit, state } from './store';

const active = new Map<string, AbortController>();
const MAX_PARALLEL = 2;
const partId = (id: string) => `part:${id}`;

export function canDownload(t: Track): { ok: boolean; reason?: string } {
  if (t.source === 'local') return { ok: false, reason: 'Ya es un archivo local' };
  if (!t.downloadable || !t.downloadUrl) {
    return { ok: false, reason: t.source === 'audius' ? 'Audius solo permite streaming' : 'La licencia no permite descarga' };
  }
  return { ok: true };
}

function onCellular(): boolean {
  const c = (navigator as unknown as { connection?: { type?: string } }).connection;
  return c?.type === 'cellular';
}

async function save(rec: DownloadRec, notify = true): Promise<void> {
  state.downloads.set(rec.trackId, rec); await dbPut('downloads', rec); if (notify) emit('downloads');
}

export async function enqueue(t: Track): Promise<string | null> {
  const c = canDownload(t); if (!c.ok) return c.reason!;
  const cur = state.downloads.get(t.id);
  if (cur && (cur.status === 'done' || cur.status === 'downloading' || cur.status === 'queued')) return null;
  await cacheTrack(t);
  await save({ trackId: t.id, status: 'queued', received: cur?.received ?? 0, total: cur?.total ?? 0, size: 0, at: Date.now() });
  pump();
  return null;
}

export async function pause(id: string): Promise<void> {
  const rec = state.downloads.get(id); if (!rec) return;
  active.get(id)?.abort();
  if (rec.status === 'queued' || rec.status === 'downloading') await save({ ...rec, status: 'paused' });
}

export async function resume(id: string): Promise<void> {
  const rec = state.downloads.get(id); if (!rec || rec.status === 'done') return;
  await save({ ...rec, status: 'queued', error: undefined }); pump();
}

export async function remove(id: string): Promise<void> {
  active.get(id)?.abort();
  state.downloads.delete(id);
  await Promise.all([dbDel('downloads', id), blobDel(id), blobDel(partId(id))]);
  emit('downloads');
}

export async function removeAll(): Promise<void> {
  for (const id of [...state.downloads.keys()]) await remove(id);
}

/** Marca como pausadas las descargas que quedaron a medias al cerrar la app. */
export async function recoverInterrupted(): Promise<void> {
  for (const r of state.downloads.values())
    if (r.status === 'downloading' || r.status === 'queued') await save({ ...r, status: 'paused' }, false);
}

export function usedBytes(): number {
  let n = 0; state.downloads.forEach((d) => { n += d.status === 'done' ? d.size : d.received; }); return n;
}

function pump(): void {
  const running = [...state.downloads.values()].filter((d) => d.status === 'downloading').length;
  let slots = MAX_PARALLEL - running;
  for (const r of state.downloads.values()) {
    if (slots <= 0) break;
    if (r.status === 'queued') { slots--; void run(r.trackId); }
  }
}

async function run(id: string): Promise<void> {
  const track = state.trackCache.get(id), rec0 = state.downloads.get(id);
  if (!track || !rec0 || !track.downloadUrl) return;
  if (state.settings.wifiOnly && onCellular()) {
    await save({ ...rec0, status: 'paused', error: 'Solo Wi-Fi activado' }); return;
  }
  const ctrl = new AbortController(); active.set(id, ctrl);
  const parts: Blob[] = [];
  let received = 0;
  try {
    const prev = rec0.received > 0 ? await blobGet(partId(id)) : undefined;
    if (prev && prev.blob.size === rec0.received) { parts.push(prev.blob); received = prev.blob.size; }
    await save({ ...rec0, status: 'downloading', received, error: undefined });

    const res = await fetch(track.downloadUrl, { signal: ctrl.signal, headers: received ? { Range: `bytes=${received}-` } : {} });
    if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);
    if (received && res.status !== 206) { parts.length = 0; received = 0; } // el servidor ignoró Range
    const len = Number(res.headers.get('content-length') ?? 0);
    const total = res.status === 206 ? received + len : len;
    const mime = res.headers.get('content-type') ?? 'audio/mpeg';
    if (!res.body) throw new Error('Respuesta sin cuerpo');

    const reader = res.body.getReader();
    let lastEmit = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(new Blob([value as BlobPart])); received += value.length;
      if (Date.now() - lastEmit > 250) {
        lastEmit = Date.now();
        await save({ ...state.downloads.get(id)!, status: 'downloading', received, total, mime });
      }
    }
    const blob = new Blob(parts, { type: mime });
    if (blob.size < 1024) throw new Error('Archivo vacío o inválido');
    await blobPut(id, blob); await blobDel(partId(id));
    await save({ trackId: id, status: 'done', received: blob.size, total: blob.size, size: blob.size, at: Date.now(), mime });
  } catch (e) {
    const cur = state.downloads.get(id);
    if (!cur) return; // eliminada mientras bajaba
    if ((e as Error).name === 'AbortError') {
      if (parts.length) await blobPut(partId(id), new Blob(parts)); // conserva el avance para reanudar
      await save({ ...cur, status: 'paused', received: parts.reduce((n, p) => n + p.size, 0) });
    } else {
      const cors = e instanceof TypeError ? ' (red o CORS bloqueado)' : '';
      await save({ ...cur, status: 'error', error: `${(e as Error).message}${cors}` });
    }
  } finally {
    active.delete(id); pump();
  }
}

export const isDownloaded = (id: string): boolean => state.downloads.get(id)?.status === 'done';
