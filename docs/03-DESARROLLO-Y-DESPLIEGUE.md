# Desarrollo y despliegue

## Requisitos
- Node.js 22 o superior y npm.
- Para el APK **no** hace falta Java ni Android SDK locales: se compila en GitHub Actions.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm install` | Instala dependencias |
| `npm run dev` | Servidor de desarrollo en `http://localhost:5173` |
| `npm test` | Ejecuta las pruebas (Vitest) |
| `npm run typecheck` | Comprueba tipos |
| `npm run build` | Comprueba tipos y genera `dist/` con el service worker |
| `npm run preview` | Sirve `dist/` localmente |
| `npm run icons` | Regenera `public/icon-192.png` e `icon-512.png` |

## Estructura del repositorio

```
.
├── src/                 código de la app (ver 01-ARQUITECTURA.md)
├── tests/               pruebas unitarias (cola, utilidades, nombres de archivo)
├── public/              iconos de la PWA
├── scripts/make-icons.mjs
├── twa/twa-manifest.json  configuración del APK (Bubblewrap)
├── apk/MusicFlow-1.0.0.apk  APK descargable
├── docs/                esta documentación
├── .github/workflows/
│   ├── pages.yml        prueba, compila y publica en GitHub Pages
│   └── apk.yml          genera el APK (ejecución manual)
├── vite.config.ts       Vite + PWA (manifest y caché)
└── index.html
```

## Pruebas

**Automáticas (11, `tests/`):** cola de reproducción (avanzar/retroceder, repetir una/todo, aleatorio conserva pistas y pista actual, editar cola, cola vacía), formato de tiempo/bytes, Levenshtein, corrección ortográfica, relevancia con tildes y lectura de nombres de archivo.

**Verificadas a mano en navegador (Chrome, vista móvil):** tendencias reales de Audius, reproducción de audio, búsqueda con filtros, favoritos, aleatorio/repetir/temporizador, ecualizador activo con audio de Audius, descarga con progreso de un archivo real, reanudación desde una descarga parcial (archivo final idéntico), reproducción desde `blob:` sin red, continuación automática al acabar la cola, salto tocando la onda de progreso y color dinámico del fondo.

**No verificadas todavía:** Jamendo (necesita tu `client_id`), descargas de Jamendo desde el navegador (dependen de sus cabeceras CORS), audio en segundo plano y controles de pantalla de bloqueo/Bluetooth en un teléfono, pantalla completa del APK, iPhone.

## Despliegue web (GitHub Pages)

- Repositorio: `Ximena5745/musicflow`. URL: `https://ximena5745.github.io/musicflow/`.
- `pages.yml` se ejecuta en cada *push* a `main`: `npm ci` → `npm test` → `npm run build` → publica `dist/`. Si una prueba falla, no se publica.
- `vite.config.ts` usa `base: './'`, por lo que funciona bajo el subdirectorio `/musicflow/`.
- Pages se configuró con `build_type: workflow`.

## APK de Android

Es una **Trusted Web Activity (TWA)**: un envoltorio que abre la web en Chrome a pantalla completa. Conserva el audio en segundo plano y los controles del sistema.

| Dato | Valor |
|---|---|
| Paquete | `app.musicflow.personal` |
| Host / inicio | `ximena5745.github.io` / `/musicflow/` |
| minSdk | 24 (Android 7) |
| Configuración | `twa/twa-manifest.json` |
| Generación | Workflow **Generar APK** (manual) |

### Cómo regenerarlo
```powershell
gh workflow run apk.yml --repo Ximena5745/musicflow
gh run list --repo Ximena5745/musicflow --workflow apk.yml --limit 1
gh run download <ID> --repo Ximena5745/musicflow -n MusicFlow-apk -D APK
```
El workflow instala JDK 17 y un Android SDK propio, crea una **clave de firma temporal** con `keytool`, ejecuta `bubblewrap update` y `bubblewrap build`, y sube el artefacto `MusicFlow-apk` (`app-release-signed.apk`). Tarda unos 3 minutos.

### Quitar la barra del navegador (Digital Asset Links)
Para que la TWA se vea a pantalla completa, el dominio debe publicar `/.well-known/assetlinks.json` con el paquete y la huella SHA-256 de la firma. Está en el repositorio `Ximena5745/Ximena5745.github.io`.

Huella actual (APK 1.0.0): `D6:A6:BA:81:CD:5C:5A:FD:F0:31:C6:2C:B8:01:4D:DA:DB:3A:6B:A2:BF:41:C5:4D:E8:8D:12:B5:4F:72:DF:5C`

### ⚠️ Limitación: firma temporal
Cada ejecución del workflow crea una clave nueva, por lo que **cada APK tiene una huella distinta**:
1. Android no permite actualizar encima de una versión con otra firma: hay que desinstalar antes (y se pierden los datos locales; exporta la copia antes).
2. Hay que actualizar la huella en `assetlinks.json` (el repo `Ximena5745.github.io`) o la barra del navegador reaparece.

Solución definitiva: crear **una clave permanente**, guardarla como secretos del repositorio (`KEYSTORE_B64`, `KEYSTORE_PASSWORD`) y hacer que el workflow la use. Requiere que el propietario del repositorio lo autorice; durante el desarrollo se bloqueó crearla automáticamente. Una clave permanente también es imprescindible para publicar en Google Play (cuenta de desarrollador: 25 USD, pago único).

### Problemas encontrados al montar el workflow (ya resueltos)
- Bubblewrap rechazaba el SDK del runner → se instala un SDK propio y se enlaza `tools`.
- `splashScreenFadeOutDuration` vacío rompía `build.gradle` → se fijó en 300 en `twa-manifest.json`.
- Dos rutas de SDK distintas (`ANDROID_HOME` y `ANDROID_SDK_ROOT`) → se igualan.
- Solicitudes interactivas → se responden con `yes |` y se separan `update` y `build`.

## Problemas frecuentes

| Síntoma | Causa y solución |
|---|---|
| La app muestra el diseño o versión anterior | El service worker sirve la copia guardada. Cierra y abre la app dos veces, o recarga forzada (Ctrl+Shift+R); en DevTools → Application → Service Workers → *Unregister* y *Clear site data*. |
| Aparece la barra del navegador en el APK | Falta o no coincide `assetlinks.json`. Reinstala el APK tras comprobar la huella; borra los datos de Chrome para el sitio. |
| No se puede instalar encima de otra versión | Firma distinta. Desinstala la anterior. |
| Jamendo no devuelve nada | Falta el `client_id` o es inválido (Ajustes). |
| Descarga de Jamendo en "Error (red o CORS)" | El servidor de descarga no permite CORS desde el navegador; hay que usar la pista por streaming. |
| "Solo Wi-Fi" no bloquea | El navegador no informa el tipo de red (solo Chrome Android). |
| Sin sonido con el ecualizador | Una pista sin CORS queda muda con Web Audio; desactiva el ecualizador. |
