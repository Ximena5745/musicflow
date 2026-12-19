import { describe, expect, it } from 'vitest';
import { Queue } from '../src/queue';
import type { Track } from '../src/types';

const mk = (n: number): Track[] => Array.from({ length: n }, (_, i) => ({
  id: `t${i}`, source: 'audius' as const, title: `T${i}`, artist: 'A', duration: 100, downloadable: false,
}));
const seeded = () => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

describe('Queue', () => {
  it('avanza y retrocede', () => {
    const q = new Queue(); q.set(mk(3), 0);
    expect(q.next()?.id).toBe('t1'); expect(q.next()?.id).toBe('t2'); expect(q.next()).toBeNull();
    expect(q.prev()?.id).toBe('t1');
  });
  it('repetir una repite solo si termina sola', () => {
    const q = new Queue(); q.set(mk(3), 1); q.repeat = 'one';
    expect(q.next(true)?.id).toBe('t1'); expect(q.next(false)?.id).toBe('t2');
  });
  it('repetir lista vuelve al inicio', () => {
    const q = new Queue(); q.set(mk(2), 1); q.repeat = 'all';
    expect(q.next()?.id).toBe('t0');
  });
  it('aleatorio mantiene la pista actual primero y no pierde pistas', () => {
    const q = new Queue(seeded()); q.set(mk(8), 3); q.setShuffle(true);
    expect(q.current?.id).toBe('t3'); expect(q.items.map((t) => t.id).sort()).toEqual(mk(8).map((t) => t.id).sort());
    q.setShuffle(false); expect(q.items.map((t) => t.id)).toEqual(mk(8).map((t) => t.id)); expect(q.current?.id).toBe('t3');
  });
  it('edita la cola: siguiente, encolar, quitar, mover', () => {
    const q = new Queue(); const [a, b, c, d] = mk(4); q.set([a, b], 0);
    q.playNext(c); expect(q.items.map((t) => t.id)).toEqual(['t0', 't2', 't1']);
    q.enqueue(d); expect(q.items.at(-1)?.id).toBe('t3');
    q.remove(0); expect(q.current?.id).toBe('t2');
    q.move(0, 2); expect(q.current?.id).toBe('t2'); expect(q.index).toBe(2);
  });
  it('cola vacía no falla', () => {
    const q = new Queue(); expect(q.next()).toBeNull(); expect(q.prev()).toBeNull(); expect(q.current).toBeUndefined();
  });
});
