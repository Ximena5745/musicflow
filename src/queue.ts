import type { Track } from './types';
import { shuffled } from './util';

export type Repeat = 'off' | 'all' | 'one';

/** Cola de reproducción: lógica pura (sin DOM) para poder probarla. */
export class Queue {
  original: Track[] = [];
  items: Track[] = [];
  index = -1;
  shuffle = false;
  repeat: Repeat = 'off';
  constructor(private rand: () => number = Math.random) {}

  get current(): Track | undefined { return this.items[this.index]; }

  set(tracks: Track[], start = 0): void {
    this.original = [...tracks];
    const first = tracks[start];
    if (this.shuffle && first) {
      this.items = [first, ...shuffled(tracks.filter((_, i) => i !== start), this.rand)];
      this.index = 0;
    } else {
      this.items = [...tracks];
      this.index = tracks.length ? Math.min(Math.max(start, 0), tracks.length - 1) : -1;
    }
  }

  restore(items: Track[], index: number, original?: Track[]): void {
    this.items = [...items];
    this.original = [...(original ?? items)];
    this.index = items.length ? Math.min(index, items.length - 1) : -1;
  }

  setShuffle(on: boolean): void {
    if (on === this.shuffle) return;
    this.shuffle = on;
    const cur = this.current;
    if (on) {
      if (!cur) return;
      this.items = [cur, ...shuffled(this.items.filter((_, i) => i !== this.index), this.rand)];
      this.index = 0;
    } else {
      this.items = [...this.original];
      this.index = cur ? Math.max(0, this.items.findIndex((t) => t.id === cur.id)) : -1;
    }
  }

  cycleRepeat(): Repeat {
    this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
    return this.repeat;
  }

  /** auto=true: la pista terminó sola (respeta "repetir una"). */
  next(auto = false): Track | null {
    if (!this.items.length) return null;
    if (auto && this.repeat === 'one') return this.current ?? null;
    if (this.index + 1 < this.items.length) { this.index++; return this.current!; }
    if (this.repeat === 'all') {
      if (this.shuffle) this.items = [...shuffled(this.items, this.rand)];
      this.index = 0;
      return this.current!;
    }
    return null;
  }

  prev(): Track | null {
    if (!this.items.length) return null;
    this.index = Math.max(0, this.index - 1);
    return this.current!;
  }

  playNext(t: Track): void {
    this.items.splice(this.index + 1, 0, t);
    const ci = this.original.findIndex((x) => x.id === this.current?.id);
    this.original.splice(ci + 1, 0, t);
    if (this.index < 0) this.index = 0;
  }

  enqueue(t: Track): void {
    this.items.push(t); this.original.push(t);
    if (this.index < 0) this.index = 0;
  }

  remove(i: number): void {
    if (i < 0 || i >= this.items.length) return;
    const [t] = this.items.splice(i, 1);
    const oi = this.original.findIndex((x) => x.id === t.id);
    if (oi >= 0) this.original.splice(oi, 1);
    if (i < this.index) this.index--;
    else if (i === this.index) this.index = Math.min(this.index, this.items.length - 1);
  }

  move(from: number, to: number): void {
    if (from === to || from < 0 || to < 0 || from >= this.items.length || to >= this.items.length) return;
    const cur = this.current;
    const [t] = this.items.splice(from, 1);
    this.items.splice(to, 0, t);
    if (cur) this.index = this.items.findIndex((x) => x === cur);
    if (!this.shuffle) this.original = [...this.items];
  }

  jump(i: number): Track | null {
    if (i < 0 || i >= this.items.length) return null;
    this.index = i;
    return this.current!;
  }
}
