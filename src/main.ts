import { registerSW } from 'virtual:pwa-register';
import { loadStore, state } from './store';
import { recoverInterrupted } from './downloads';
import { player } from './player';
import { startApp } from './app';

async function boot(): Promise<void> {
  await loadStore();
  await recoverInterrupted();
  player.audio.volume = state.settings.volume;
  startApp();
  await player.restore().catch(() => undefined);
  registerSW({ immediate: true });
  if (navigator.storage?.persist) void navigator.storage.persist(); // evita que el navegador borre las descargas
}
void boot();
