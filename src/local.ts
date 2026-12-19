// Importa archivos de audio propios del usuario (siempre legales: es su música) como pistas offline.
import type { Track } from './types';
import { blobPut, dbPut } from './db';
import { cacheTrack, emit, state } from './store';
import { uid } from './util';

function probeDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const a = new Audio(), url = URL.createObjectURL(file);
    const done = (d: number) => { URL.revokeObjectURL(url); resolve(isFinite(d) ? d : 0); };
    a.preload = 'metadata'; a.onloadedmetadata = () => done(a.duration); a.onerror = () => done(0); a.src = url;
  });
}

/** "Artista - Título.mp3" → {artist, title} */
export function parseFileName(name: string): { artist: string; title: string } {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const m = base.match(/^(.+?)\s+-\s+(.+)$/);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: 'Archivo local', title: base };
}

export async function importFiles(files: FileList | File[]): Promise<number> {
  let n = 0;
  for (const f of Array.from(files)) {
    if (!f.type.startsWith('audio/') && !/\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(f.name)) continue;
    const id = `local:${uid()}`, { artist, title } = parseFileName(f.name);
    const track: Track = { id, source: 'local', title, artist, duration: await probeDuration(f), downloadable: false };
    await blobPut(id, f); await cacheTrack(track);
    const rec = { trackId: id, status: 'done' as const, received: f.size, total: f.size, size: f.size, at: Date.now(), mime: f.type };
    state.downloads.set(id, rec); await dbPut('downloads', rec); n++;
  }
  emit('downloads');
  return n;
}
