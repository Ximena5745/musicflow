// Motor de reproducción: <audio> + cola + MediaSession (pantalla de bloqueo, Bluetooth) + EQ + temporizador.
import { Queue } from './queue';
import type { Track } from './types';
import { blobGet, kvGet, kvSet } from './db';
import { cacheTrack, logPlay, state } from './store';

export const EQ_FREQS = [60, 230, 910, 3600, 14000];
export const EQ_PRESETS: Record<string, number[]> = {
  Plano: [0, 0, 0, 0, 0], 'Graves+': [6, 4, 0, -1, -2], 'Agudos+': [-2, -1, 0, 4, 6],
  Vocal: [-2, 0, 4, 3, -1], Rock: [4, 2, -2, 3, 5], Electrónica: [6, 3, 0, 2, 4],
};

type Kind = 'track' | 'state' | 'time' | 'queue' | 'error' | 'sleep';
type Handler = (k: Kind, msg?: string) => void;

class Player {
  q = new Queue();
  audio = new Audio();
  playing = false;
  loading = false;
  sleepAt: number | null = null;
  sleepEnd = false;
  onQueueEnd: (() => Promise<Track[]>) | null = null;
  private handlers = new Set<Handler>();
  private token = 0;
  private objUrl: string | null = null;
  private listened = 0;
  private lastT = 0;
  private sleepTimer: ReturnType<typeof setTimeout> | null = null;
  private ctx?: AudioContext;
  private filters: BiquadFilterNode[] = [];
  private fadeIn = 0;

  constructor() {
    const a = this.audio;
    a.preload = 'auto';
    a.addEventListener('timeupdate', () => this.onTime());
    a.addEventListener('play', () => { this.playing = true; this.emit('state'); this.syncSession(); });
    a.addEventListener('pause', () => { this.playing = false; this.emit('state'); this.syncSession(); });
    a.addEventListener('ended', () => void this.ended());
    a.addEventListener('waiting', () => { this.loading = true; this.emit('state'); });
    a.addEventListener('playing', () => { this.loading = false; this.emit('state'); });
    a.addEventListener('error', () => void this.failed());
    setInterval(() => void this.persist(), 4000);
    this.setupSession();
  }

  on(h: Handler): () => void { this.handlers.add(h); return () => this.handlers.delete(h); }
  private emit(k: Kind, msg?: string) { this.handlers.forEach((h) => h(k, msg)); }

  get current(): Track | undefined { return this.q.current; }
  get position(): number { return this.audio.currentTime || 0; }
  get duration(): number { return isFinite(this.audio.duration) && this.audio.duration > 0 ? this.audio.duration : this.current?.duration ?? 0; }

  // ---------- reproducción ----------
  async playList(tracks: Track[], start = 0): Promise<void> {
    if (!tracks.length) return;
    this.q.set(tracks, start); this.emit('queue');
    await this.loadCurrent(true);
  }

  async playTrack(t: Track): Promise<void> { await this.playList([t], 0); }

  private async resolve(t: Track): Promise<{ url: string; blob: boolean } | null> {
    if (this.objUrl) { URL.revokeObjectURL(this.objUrl); this.objUrl = null; }
    const rec = state.downloads.get(t.id);
    if (rec?.status === 'done' || t.source === 'local') {
      const b = await blobGet(t.id);
      if (b) { this.objUrl = URL.createObjectURL(b.blob); return { url: this.objUrl, blob: true }; }
    }
    if (!navigator.onLine) return null;
    if (t.streamUrl) {
      // Jamendo: reaplicar calidad elegida (el ajuste puede haber cambiado desde que se guardó la ficha)
      const q = state.settings.streamQuality === 'high' ? 'mp32' : 'mp31';
      return { url: t.streamUrl.replace(/format=mp3\d?/, `format=${q}`), blob: false };
    }
    return null;
  }

  private async loadCurrent(autoplay: boolean, startAt = 0): Promise<void> {
    const t = this.current; if (!t) return;
    const my = ++this.token;
    this.finishListen();
    this.listened = 0; this.lastT = 0; this.loading = true;
    this.emit('track');
    void cacheTrack(t);
    const src = await this.resolve(t);
    if (my !== this.token) return;
    if (!src) {
      this.loading = false;
      this.emit('error', navigator.onLine ? 'Esta pista no tiene audio disponible' : 'Sin conexión: esta pista no está descargada');
      await this.skipBroken(); return;
    }
    const a = this.audio;
    a.crossOrigin = src.blob ? null : 'anonymous';
    a.src = src.url;
    a.volume = this.fadeVolume(0);
    this.fadeIn = state.settings.fadeSeconds > 0 ? performance.now() : 0;
    if (startAt > 0) a.addEventListener('loadedmetadata', () => { a.currentTime = startAt; }, { once: true });
    this.applyEq();
    if (autoplay) { try { await this.resumeCtx(); await a.play(); } catch { /* requiere gesto del usuario */ } }
    this.syncSession(); void this.persist();
  }

  private async skipBroken(): Promise<void> {
    if (this.q.index + 1 < this.q.items.length) { this.q.next(); await this.loadCurrent(true); }
    else { this.audio.pause(); }
  }
  private async failed(): Promise<void> {
    if (!this.audio.src || this.audio.error?.code === MediaError.MEDIA_ERR_ABORTED) return;
    this.loading = false;
    this.emit('error', navigator.onLine ? 'No se pudo reproducir la pista; paso a la siguiente' : 'Se perdió la conexión');
    if (navigator.onLine) await this.skipBroken(); else { this.audio.pause(); this.emit('state'); }
  }

  toggle(): void {
    if (!this.current) return;
    if (this.audio.paused) { void this.resumeCtx().then(() => this.audio.play().catch(() => this.emit('error', 'No se pudo reproducir'))); }
    else this.audio.pause();
  }
  async next(): Promise<void> {
    const t = this.q.next(false);
    if (!t) { await this.tryContinue(); return; }
    await this.loadCurrent(true);
  }
  async prev(): Promise<void> {
    if (this.position > 3) { this.seek(0); return; }
    this.q.prev(); await this.loadCurrent(true);
  }
  seek(sec: number): void { if (this.current) { this.audio.currentTime = Math.max(0, Math.min(sec, this.duration || sec)); this.syncSession(); } }
  seekBy(d: number): void { this.seek(this.position + d); }
  setVolume(v: number): void { state.settings.volume = v; this.audio.volume = v; }
  async jump(i: number): Promise<void> { if (this.q.jump(i)) await this.loadCurrent(true); }

  setShuffle(on: boolean): void { this.q.setShuffle(on); this.emit('queue'); this.emit('state'); }
  cycleRepeat(): void { this.q.cycleRepeat(); this.emit('state'); }
  playNext(t: Track): void { this.q.playNext(t); this.emit('queue'); if (!this.audio.src) void this.loadCurrent(false); }
  enqueue(t: Track): void { this.q.enqueue(t); this.emit('queue'); if (!this.audio.src) void this.loadCurrent(false); }
  removeAt(i: number): void {
    const wasCurrent = i === this.q.index; this.q.remove(i); this.emit('queue');
    if (wasCurrent) { if (this.current) void this.loadCurrent(!this.audio.paused); else { this.audio.pause(); this.audio.removeAttribute('src'); this.emit('track'); } }
  }
  moveItem(from: number, to: number): void { this.q.move(from, to); this.emit('queue'); }

  private async ended(): Promise<void> {
    this.finishListen();
    if (this.sleepEnd) { this.sleepEnd = false; this.sleepAt = null; this.emit('sleep'); this.audio.pause(); return; }
    const t = this.q.next(true);
    if (t) { await this.loadCurrent(true); return; }
    await this.tryContinue();
  }

  /** Reproducción continua: al acabar la cola busca música relacionada. */
  private async tryContinue(): Promise<void> {
    if (!state.settings.autoContinue || !this.onQueueEnd) { this.audio.pause(); return; }
    try {
      const more = (await this.onQueueEnd()).filter((t) => !this.q.items.some((x) => x.id === t.id));
      if (!more.length) { this.audio.pause(); return; }
      more.forEach((t) => this.q.enqueue(t));
      this.q.next(false); this.emit('queue'); await this.loadCurrent(true);
    } catch { this.audio.pause(); }
  }

  // ---------- tiempo, fundido, historial ----------
  private fadeVolume(pos: number): number {
    const v = state.settings.volume, f = state.settings.fadeSeconds;
    if (f <= 0) return v;
    let k = 1;
    const rem = this.duration - pos;
    if (this.duration > f * 3 && rem < f) k = Math.max(0, rem / f);
    if (this.fadeIn) k = Math.min(k, Math.min(1, (performance.now() - this.fadeIn) / (f * 1000)));
    return Math.max(0, Math.min(1, v * k));
  }
  private onTime(): void {
    const p = this.position;
    if (this.playing && p >= this.lastT && p - this.lastT < 2) this.listened += p - this.lastT;
    this.lastT = p;
    if (state.settings.fadeSeconds > 0) this.audio.volume = this.fadeVolume(p);
    this.emit('time');
  }
  private finishListen(): void {
    const t = this.current; if (!t) return;
    const need = Math.min(30, (t.duration || 60) * 0.5);
    if (this.listened >= need) void logPlay(t, Math.round(this.listened));
    this.listened = 0;
  }

  // ---------- ecualizador (Web Audio) ----------
  private async resumeCtx(): Promise<void> { if (this.ctx?.state === 'suspended') await this.ctx.resume(); }
  applyEq(): void {
    const { eqOn, eqGains } = state.settings;
    if (!eqOn && !this.ctx) return; // nunca se activó: no tocar el grafo
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        const src = this.ctx.createMediaElementSource(this.audio);
        this.filters = EQ_FREQS.map((f) => { const b = this.ctx!.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = f; b.Q.value = 1; return b; });
        const chain: AudioNode[] = [src, ...this.filters, this.ctx.destination];
        for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]);
      } catch { this.ctx = undefined; this.emit('error', 'El ecualizador no está disponible en este navegador'); return; }
    }
    this.filters.forEach((f, i) => { f.gain.value = eqOn ? eqGains[i] ?? 0 : 0; });
  }

  // ---------- temporizador para dormir ----------
  setSleep(minutes: number | 'end' | null): void {
    if (this.sleepTimer) clearTimeout(this.sleepTimer);
    this.sleepTimer = null; this.sleepAt = null; this.sleepEnd = false;
    if (minutes === 'end') this.sleepEnd = true;
    else if (minutes) {
      this.sleepAt = Date.now() + minutes * 60000;
      this.sleepTimer = setTimeout(() => { this.audio.pause(); this.sleepAt = null; this.emit('sleep'); }, minutes * 60000);
    }
    this.emit('sleep');
  }

  // ---------- MediaSession: pantalla de bloqueo / auriculares ----------
  private setupSession(): void {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const set = (a: MediaSessionAction, f: MediaSessionActionHandler) => { try { ms.setActionHandler(a, f); } catch { /* no soportado */ } };
    set('play', () => this.toggle()); set('pause', () => this.toggle());
    set('previoustrack', () => void this.prev()); set('nexttrack', () => void this.next());
    set('seekbackward', () => this.seekBy(-15)); set('seekforward', () => this.seekBy(30));
    set('seekto', (d) => { if (d.seekTime != null) this.seek(d.seekTime); });
  }
  private syncSession(): void {
    if (!('mediaSession' in navigator)) return;
    const t = this.current, ms = navigator.mediaSession;
    if (!t) { ms.metadata = null; return; }
    ms.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album ?? '', artwork: t.cover ? [{ src: t.cover, sizes: '512x512' }] : [] });
    ms.playbackState = this.audio.paused ? 'paused' : 'playing';
    try { if (this.duration) ms.setPositionState({ duration: this.duration, position: Math.min(this.position, this.duration), playbackRate: 1 }); } catch { /* ignore */ }
  }

  // ---------- persistencia (recuperarse de cierres inesperados) ----------
  private async persist(): Promise<void> {
    if (!this.current) return;
    await kvSet('player', {
      items: this.q.items.map((t) => t.id), original: this.q.original.map((t) => t.id), index: this.q.index,
      position: this.position, shuffle: this.q.shuffle, repeat: this.q.repeat,
    });
  }
  async restore(): Promise<void> {
    const s = await kvGet<{ items: string[]; original: string[]; index: number; position: number; shuffle: boolean; repeat: 'off' | 'all' | 'one' } | null>('player', null);
    if (!s) return;
    const get = (ids: string[]) => ids.map((id) => state.trackCache.get(id)).filter((t): t is Track => !!t);
    const items = get(s.items); if (!items.length) return;
    this.q.shuffle = s.shuffle; this.q.repeat = s.repeat;
    const idx = Math.min(s.index, items.length - 1);
    this.q.restore(items, idx, get(s.original));
    this.emit('queue');
    await this.loadCurrent(false, s.position);
  }
}

export const player = new Player();
