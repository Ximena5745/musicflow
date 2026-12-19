# MusicFlow

Reproductor de música **personal** (sin cuentas, sin pagos, sin servidor). PWA instalable y APK de Android.
Todo se guarda en tu dispositivo; el catálogo viene de **Audius** (streaming) y **Jamendo** (Creative Commons), y puedes importar tus propios archivos.

| | |
|---|---|
| App | https://ximena5745.github.io/musicflow/ |
| APK Android | [`apk/MusicFlow-1.0.0.apk`](apk/MusicFlow-1.0.0.apk) · [descarga directa](https://github.com/Ximena5745/musicflow/raw/main/apk/MusicFlow-1.0.0.apk) |

## Qué hace
- Búsqueda en vivo con filtros, historial, corrección ortográfica y voz.
- Reproductor con cola editable, aleatorio, repetir, ecualizador de 5 bandas, temporizador para dormir, fundido y controles en pantalla de bloqueo.
- Descargas offline reales (progreso, pausa/reanudación, espacio usado) solo de música cuya licencia lo permite, e importación de archivos propios.
- Favoritos, playlists, recientes, más escuchadas, recomendaciones locales "Para ti".
- Copia de seguridad en JSON, tema oscuro/claro, diseño "Pulse".

## Documentación

| Documento | Contenido |
|---|---|
| [01 · Arquitectura](docs/01-ARQUITECTURA.md) | Módulos, datos, proveedores, reproductor, descargas, PWA, privacidad |
| [02 · Guía de uso](docs/02-GUIA-DE-USO.md) | Instalación, pantallas, música sin conexión, Jamendo, copias |
| [03 · Desarrollo y despliegue](docs/03-DESARROLLO-Y-DESPLIEGUE.md) | Comandos, pruebas, GitHub Pages, APK, firma, problemas frecuentes |
| [04 · Estado y alcance](docs/04-ESTADO-Y-ALCANCE.md) | Qué se entregó frente a lo pedido, decisiones, límites, próximos pasos |
| [05 · Diseño](docs/05-DISENO.md) | Sistema visual y propuestas alternativas |

## Inicio rápido
```powershell
npm install
npm run dev      # http://localhost:5173
npm test
npm run build
```

## Reglas de contenido
Audius solo por streaming. Jamendo solo se descarga si la pista lo permite. No se extrae audio de plataformas comerciales ni se evaden protecciones.

## Estado
Probado en navegador (búsqueda, reproducción, descargas, reanudación, ecualizador). Sin verificar en teléfono: audio con pantalla bloqueada, Bluetooth, pantalla completa del APK y Jamendo. Detalle en [04 · Estado y alcance](docs/04-ESTADO-Y-ALCANCE.md).
