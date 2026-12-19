export type Source = 'audius' | 'jamendo' | 'local';

export interface Track {
  id: string; // "<source>:<id>"
  source: Source;
  title: string;
  artist: string;
  album?: string;
  genre?: string;
  year?: number;
  duration: number; // segundos
  cover?: string;
  streamUrl?: string;
  downloadUrl?: string;
  downloadable: boolean; // el proveedor/licencia permite guardar offline
  license?: string;
}

export interface Playlist { id: string; name: string; trackIds: string[]; created: number }
export interface HistoryEntry { id?: number; trackId: string; at: number; listened: number }

export type DlStatus = 'queued' | 'downloading' | 'paused' | 'done' | 'error';
export interface DownloadRec {
  trackId: string; status: DlStatus; received: number; total: number;
  size: number; at: number; mime?: string; error?: string;
}

export interface Settings {
  theme: 'dark' | 'light';
  streamQuality: 'low' | 'high';   // Jamendo mp31 (96 kbps) / mp32 (VBR ~192)
  downloadQuality: 'low' | 'high';
  wifiOnly: boolean;
  fadeSeconds: number;             // fundido al final/inicio de cada pista (0 = off)
  autoContinue: boolean;           // reproducción continua al acabar la cola
  eqOn: boolean;
  eqGains: number[];               // 5 bandas en dB
  jamendoClientId: string;
  volume: number;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark', streamQuality: 'high', downloadQuality: 'high', wifiOnly: true,
  fadeSeconds: 0, autoContinue: true, eqOn: false, eqGains: [0, 0, 0, 0, 0],
  jamendoClientId: '', volume: 1,
};
