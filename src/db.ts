// Base de datos local (IndexedDB). Todo vive en el dispositivo: sin cuentas ni servidor.
export type StoreName = 'tracks' | 'favorites' | 'playlists' | 'history' | 'downloads' | 'blobs' | 'kv';

const NAME = 'musicflow';
const VERSION = 1;
let dbp: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('tracks', { keyPath: 'id' });
      db.createObjectStore('favorites', { keyPath: 'id' });
      db.createObjectStore('playlists', { keyPath: 'id' });
      const h = db.createObjectStore('history', { keyPath: 'id', autoIncrement: true });
      h.createIndex('trackId', 'trackId');
      h.createIndex('at', 'at');
      db.createObjectStore('downloads', { keyPath: 'trackId' });
      db.createObjectStore('blobs', { keyPath: 'id' });
      db.createObjectStore('kv', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const r = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(r.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export const dbGet = <T>(s: StoreName, k: IDBValidKey) => run<T | undefined>(s, 'readonly', (st) => st.get(k));
export const dbAll = <T>(s: StoreName) => run<T[]>(s, 'readonly', (st) => st.getAll());
export const dbPut = (s: StoreName, v: unknown) => run(s, 'readwrite', (st) => st.put(v));
export const dbDel = (s: StoreName, k: IDBValidKey) => run(s, 'readwrite', (st) => st.delete(k));
export const dbClear = (s: StoreName) => run(s, 'readwrite', (st) => st.clear());

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const r = await dbGet<{ key: string; value: T }>('kv', key);
  return r ? r.value : fallback;
}
export const kvSet = (key: string, value: unknown) => dbPut('kv', { key, value });

export interface BlobRec { id: string; blob: Blob }
export const blobGet = (id: string) => dbGet<BlobRec>('blobs', id);
export const blobPut = (id: string, blob: Blob) => dbPut('blobs', { id, blob } satisfies BlobRec);
export const blobDel = (id: string) => dbDel('blobs', id);
