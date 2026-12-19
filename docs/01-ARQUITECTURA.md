# Arquitectura de MusicFlow

## Visión general

MusicFlow es una **PWA de uso personal**: toda la lógica corre en el dispositivo y no existe servidor propio, cuenta de usuario ni pasarela de pago. Los datos del usuario viven en el navegador (IndexedDB). El catálogo se consulta directamente a APIs públicas.

```
┌────────────────────────── Dispositivo (navegador / APK TWA) ──────────────────────────┐
│  app.ts (interfaz)  ──►  player.ts (audio, cola, EQ, MediaSession)                    │
│        │                       │                                                      │
│        ├──► providers.ts ──────┼──► Audius API  (streaming, sin clave)                │
│        │    (búsqueda unificada)└──► Jamendo API (CC, requiere client_id gratuito)    │
│        ├──► downloads.ts  (Range + progreso) ──► blobs en IndexedDB                   │
│        ├──► local.ts      (importar archivos propios) ──► blobs en IndexedDB          │
│        └──► store.ts ──► db.ts ──► IndexedDB (favoritos, playlists, historial, ajustes)│
│  Service worker (Workbox): app shell offline + caché de carátulas                     │
└───────────────────────────────────────────────────────────────────────────────────────┘
        Publicación: GitHub Pages (HTTPS)  ·  Android: APK TWA que abre esa URL
```

## Tecnologías

| Capa | Elección | Motivo |
|---|---|---|
| Lenguaje | TypeScript estricto | Tipado sin coste en ejecución |
| Empaquetado | Vite 6 | Arranque y build rápidos |
| PWA | `vite-plugin-pwa` (Workbox `generateSW`) | Instalable y funciona sin conexión |
| UI | HTML por plantillas + delegación de eventos, sin framework | 65 KB de JS (23 KB gzip); arranque inmediato |
| Persistencia | IndexedDB (API nativa) | Guarda blobs de audio de varios MB |
| Audio | `<audio>` + Web Audio API (EQ) + Media Session | Estándares del navegador, sin dependencias |
| Pruebas | Vitest | Lógica pura (cola, búsqueda, utilidades) |
| Android | Bubblewrap (TWA) en GitHub Actions | Sin Android Studio local |

## Módulos (`src/`)

| Archivo | Responsabilidad |
|---|---|
| `types.ts` | Modelos: `Track`, `Playlist`, `HistoryEntry`, `DownloadRec`, `Settings`, valores por defecto |
| `util.ts` | Formato de tiempo/bytes, normalización, Levenshtein, `suggestCorrection`, `relevance`, `debounce`, `shuffled`, `hue` |
| `queue.ts` | Cola pura: aleatorio, repetir (off/all/one), siguiente, anterior, reproducir a continuación, encolar, quitar, mover |
| `db.ts` | Apertura de IndexedDB y operaciones `get/put/del/all/clear`, `kv*` y `blob*` |
| `store.ts` | Estado en memoria sincronizado con la base: ajustes, favoritos, playlists, historial, descargas, caché de fichas, estadísticas (más escuchadas, géneros/artistas top) y eventos de cambio |
| `providers.ts` | Clientes Audius y Jamendo, `searchAll`, `trending`, listas de géneros y momentos |
| `player.ts` | Motor de reproducción (singleton `player`) |
| `downloads.ts` | Cola de descargas con progreso, pausa/reanudación y limpieza |
| `local.ts` | Importar archivos de audio del usuario |
| `app.ts` | Todas las pantallas, menús, acciones y el reproductor a pantalla completa |
| `icons.ts` | Iconos SVG en línea |
| `style.css` | Sistema visual "Pulse" |
| `main.ts` | Arranque: carga datos, recupera descargas interrumpidas, restaura la reproducción, registra el service worker |

## Modelo de datos (IndexedDB `musicflow`, versión 1)

| Almacén | Clave | Contenido |
|---|---|---|
| `tracks` | `id` | Ficha de cada pista vista/guardada (para mostrarla sin conexión) |
| `favorites` | `id` | `{id, at}` |
| `playlists` | `id` | `{id, name, trackIds[], created}` |
| `history` | autoincremental (índices `trackId`, `at`) | `{trackId, at, listened}` |
| `downloads` | `trackId` | `{status, received, total, size, at, mime, error}` |
| `blobs` | `id` | Audio descargado o importado. Descargas a medias: `part:<trackId>` |
| `kv` | `key` | `settings`, `searches` (últimas 20) y `player` (cola, posición, aleatorio y repetir) |

**Identificadores:** `"<fuente>:<id>"`, con fuente `audius`, `jamendo` o `local`.

## Proveedores de catálogo

| | Audius | Jamendo |
|---|---|---|
| Acceso | `https://api.audius.co/v1`, `app_name=musicflow_personal`, sin clave | `https://api.jamendo.com/v3.0`, requiere `client_id` gratuito (Ajustes) |
| Búsqueda | `/tracks/search?query=` | `/tracks/?search=&order=relevance` |
| Tendencias | `/tracks/trending?time=week[&genre=]` | `order=popularity_week[&tags=]` |
| Reproducir | `/tracks/{id}/stream` (redirige a un nodo con CORS abierto) | campo `audio` (calidad `mp31` 96 kbps o `mp32` ~192 kbps) |
| Descargar | **No** (solo streaming, aunque la pista figure como descargable) | Solo si `audiodownload_allowed` |

`searchAll` consulta ambos en paralelo (`Promise.allSettled`), tolera fallos parciales, elimina duplicados y ordena por `relevance` (coincidencia exacta/prefijo/contiene en título y artista, álbum, género, palabras sueltas; ignora tildes).

## Reproductor (`player.ts`)

- **Fuente del audio:** si la pista está descargada o es local, usa un `blob:`; si no, la URL de streaming (solo con conexión). Sin conexión y sin descarga → aviso y salto a la siguiente.
- **Errores:** si falla la carga y hay red, salta a la siguiente; sin red, pausa.
- **Reproducción continua:** al acabar la cola, `onQueueEnd` busca música relacionada (género o artista) y la añade.
- **Historial:** una escucha cuenta si se oyó `min(30 s, 50 % de la duración)`.
- **Fundido:** rampa de volumen en los últimos y primeros *n* segundos (0 a 8 s configurable). No es *gapless* ni *crossfade* real.
- **Ecualizador:** 5 filtros `peaking` (60, 230, 910, 3600, 14000 Hz, ±12 dB) con presets. Se crea el grafo de Web Audio solo la primera vez que se activa. Audius y los blobs son compatibles porque sus respuestas permiten CORS.
- **Temporizador para dormir:** 15/30/45/60 min o al final de la canción.
- **Media Session:** metadatos, portada, play/pausa, anterior/siguiente, ±15/30 s y `seekto`; permite controlar desde la pantalla de bloqueo y los auriculares.
- **Persistencia:** cada 4 s guarda cola, posición, aleatorio y repetir; `restore()` los recupera tras un cierre inesperado.

## Descargas (`downloads.ts`)

Estados: `queued → downloading → done`, con `paused` y `error`.

1. `canDownload` valida que la licencia/proveedor lo permita.
2. `fetch` en streaming con lectura por bloques; el progreso se guarda cada 250 ms.
3. **Pausa:** `AbortController`; lo recibido se guarda como `part:<id>`. **Reanudar:** cabecera `Range: bytes=<recibido>-`; si el servidor responde 200 (ignora `Range`) reinicia.
4. Al terminar se guarda el blob y se borra la parcial. Hasta 2 descargas en paralelo.
5. Al arrancar, las que estaban en curso pasan a `paused`.
6. "Solo Wi-Fi" usa `navigator.connection.type` (solo Chrome Android lo informa).
7. `navigator.storage.persist()` pide que el navegador no borre los datos.

## Interfaz (`app.ts`)

- Navegación por *vistas* (`home`, `search`, `library`, `playlist`, `downloads`, `settings`, `genre`, `artist`, `group`) con un token de render (`vt`) que descarta cargas asíncronas obsoletas.
- **Delegación de eventos:** un solo `click` global lee `data-a` (acción) y `data-*` (parámetros). Las listas de pistas se registran con `reg()` y los botones guardan clave e índice.
- **Para ti:** recomendación local y privada a partir de artistas y géneros más frecuentes en favoritos e historial (los favoritos pesan ×3), excluyendo lo ya conocido.
- **Reproductor completo:** barra de progreso en forma de onda (48 barras generadas de forma determinista por pista, arrastrable con *pointer events*) y fondo con el color dominante de la portada (canvas 8×8; si falla por CORS usa un tono derivado del título).

## PWA y caché

- Service worker con `registerType: 'autoUpdate'`: precachea el *app shell* (JS, CSS, HTML, iconos).
- Carátulas: `CacheFirst`, máx. 400 entradas, 60 días.
- **El audio nunca pasa por el service worker**: las descargas se gestionan solo en IndexedDB.
- Consecuencia: tras publicar una versión nueva, el dispositivo puede mostrar la anterior una vez (ver `03-DESARROLLO-Y-DESPLIEGUE.md`, "Problemas frecuentes").

## Seguridad y privacidad

- Todo el texto externo (títulos, artistas) se escapa con `esc()` antes de insertarse en el HTML.
- No hay cuentas, telemetría ni envío de datos personales. Las únicas peticiones externas son a Audius, Jamendo y a las carátulas.
- El `client_id` de Jamendo se guarda solo en el navegador del dispositivo, no en el repositorio.
- Búsqueda por voz: usa el reconocimiento del navegador (Chrome puede enviar el audio a su servicio de voz).
- Cumplimiento: no se extrae audio de plataformas comerciales ni se evaden protecciones (ver `04-ESTADO-Y-ALCANCE.md`).
