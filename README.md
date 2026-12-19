# MusicFlow (uso personal)

Reproductor de música **personal**: sin login, sin pagos, sin servidor. Todo (favoritos, playlists, historial,
descargas) se guarda **solo en tu dispositivo** (IndexedDB). Es una PWA: se instala en Android/iPhone desde el
navegador y funciona sin conexión para lo descargado.

## Qué hace (verificado en navegador)
| Función | Estado |
|---|---|
| Búsqueda en vivo, historial, filtros (fuente/género/año), artistas/álbumes, "¿quisiste decir?", voz | ✅ |
| Catálogo **Audius** (streaming, sin clave) y **Jamendo** (Creative Commons, necesita `client_id` gratis) | ✅ Audius probado · ⚠️ Jamendo sin probar (requiere tu client_id) |
| Reproductor: play/pausa, anterior/siguiente, ±15/30 s, aleatorio, repetir, volumen, cola editable | ✅ |
| Segundo plano, pantalla de bloqueo y botones Bluetooth (Media Session) | ✅ en Android/Chrome · ⚠️ limitado en iOS |
| Ecualizador 5 bandas, temporizador para dormir, fundido entre canciones, continuar al terminar la cola | ✅ |
| Reanuda donde lo dejaste tras cerrar la app | ✅ |
| Descargas offline reales (progreso, pausa/reanudar por `Range`, solo Wi-Fi*, espacio usado, borrar) | ✅ probado con archivo real |
| Importar tus propios archivos de audio (mp3, m4a, ogg, flac…) | ✅ |
| Favoritos, playlists, recientes, más escuchadas, "Para ti" (según tu historial) | ✅ |
| Copia de seguridad exportar/importar (JSON) | ✅ |

\* "Solo Wi-Fi" depende de que el navegador exponga `navigator.connection.type` (Chrome Android sí; iOS no).

## Reglas legales (importante)
- **Audius**: solo streaming. La app **no** descarga de Audius aunque la pista figure como descargable.
- **Jamendo**: se descarga únicamente si la pista trae `audiodownload_allowed` (licencia CC).
- No se extrae audio de Spotify/YouTube/Deezer ni se evade ninguna protección.
- Tus propios archivos locales siempre se pueden importar.

## Ejecutar
```powershell
npm install
npm run dev        # http://localhost:5173
npm test           # tests de cola, búsqueda, utilidades
npm run build      # genera dist/
```

## Instalar en el teléfono
Las PWA exigen **HTTPS** (salvo `localhost`). Opciones gratuitas:
1. Sube la carpeta `dist/` a **Cloudflare Pages**, **Netlify Drop** o **GitHub Pages**.
2. Abre la URL en Chrome (Android) → menú ⋮ → *Instalar aplicación*. En iPhone: Safari → Compartir → *Añadir a pantalla de inicio*.

## Activar Jamendo (opcional, gratis)
1. Crea una app en <https://devportal.jamendo.com> y copia el `client_id`.
2. Pégalo en *Ajustes → Catálogo Jamendo*. Se activan búsqueda, tendencias por género y descargas CC.

## APK de Android (opcional)
La PWA ya se instala como app. Para un `.apk` real hace falta Java + Android SDK (no instalados aquí):
`npx @bubblewrap/cli init --manifest https://TU-URL/manifest.webmanifest` y `bubblewrap build`
(requiere la app publicada en HTTPS), o `Capacitor` si prefieres empaquetar `dist/` localmente.

## Estructura
```
src/queue.ts      cola (aleatorio/repetir/editar) — lógica pura, con tests
src/player.ts     <audio> + MediaSession + EQ + temporizador + persistencia
src/providers.ts  Audius / Jamendo, búsqueda unificada y géneros
src/downloads.ts  descargas con progreso y reanudación
src/local.ts      importar archivos propios
src/store.ts      favoritos, playlists, historial, ajustes (IndexedDB)
src/app.ts        interfaz (Inicio, Buscar, Biblioteca, Descargas, Ajustes, reproductor)
```

## Límites conocidos
- Sin normalización de volumen ni *gapless* real (hay fundido configurable).
- iOS: el audio en segundo plano de las PWA es menos fiable que en Android.
- Audius depende de su red pública de nodos; si falla, se muestra el error y se sigue con lo descargado.
- Si el servidor de descarga de Jamendo no enviara cabeceras CORS, la descarga mostrará "Error (red o CORS)".
