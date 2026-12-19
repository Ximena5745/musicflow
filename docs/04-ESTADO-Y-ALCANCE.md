# Estado, alcance y decisiones

## Origen del proyecto

El encargo inicial describía una plataforma comercial completa: app Flutter, backend NestJS, PostgreSQL, Firebase Auth, S3/HLS, panel Next.js, motor de IA, pagos con Google Play y App Store, en cuatro fases.

Tras validar el prompt se detectó que:
- era un alcance de equipo de 8 a 15 personas durante 9 a 12 meses;
- un catálogo comercial real exige contratos con sellos y regalías (las APIs de Spotify, Deezer o YouTube no permiten reproducir pistas completas ni descargarlas fuera de sus SDK);
- el entorno no tenía Flutter ni Android SDK.

Luego el propietario acotó el objetivo: **aplicación de uso propio, sin login ni pagos**. Esa decisión simplificó todo: PWA sin servidor, sin autenticación y con datos locales.

## Qué se entregó frente a lo pedido

| Requisito original | Estado | Nota |
|---|---|---|
| Diseño oscuro, violeta y azul neón, claro opcional | ✅ | Sistema "Pulse" (ver `05-DISENO.md`) |
| Pantallas: inicio, buscar, biblioteca, descargas, reproductor, playlists, artistas, álbumes, favoritos, configuración | ✅ | Artistas y álbumes se derivan de lo que has guardado |
| Perfil, suscripciones | ➖ Fuera de alcance | No hay cuentas ni pagos |
| Búsqueda en vivo, sugerencias, historial, filtros, voz, corrección ortográfica, relevancia | ✅ | Sugerencias = historial + "¿Quisiste decir?" |
| Catálogo real por APIs autorizadas | ✅ parcial | Audius (probado); Jamendo implementado pero sin probar |
| Reproductor completo (cola editable, aleatorio, repetir, segundo plano, pantalla de bloqueo, Bluetooth) | ✅ | Pantalla de bloqueo/Bluetooth sin verificar en teléfono |
| Ecualizador, temporizador, fundido, calidad configurable, reproducción continua | ✅ | Fundido, no *crossfade* ni *gapless* real |
| Normalización de volumen | ❌ | No implementada |
| Descargas offline (pausar, reanudar, espacio, solo Wi-Fi, eliminar, calidad) | ✅ | Solo licencias que lo permiten y archivos propios |
| Cifrado de descargas | ❌ | Se guardan en el almacenamiento privado de la app, sin cifrado adicional |
| Biblioteca: favoritos, playlists, recientes, más escuchadas | ✅ | |
| "Seguir artistas" | ❌ | No implementado |
| Playlists inteligentes por momento | ✅ parcial | Momentos = búsquedas por etiquetas, no listas guardadas |
| IA: recomendaciones | ✅ básico | Heurística local (género y artista frecuentes), sin modelo de IA |
| IA: DJ inteligente, playlists por texto libre, recomendaciones diarias | ❌ | |
| Géneros solicitados (17) | ✅ | Lista fija; el panel de administración no existe |
| Registro/login (correo, Google, Apple), perfil, sincronización | ➖ Fuera de alcance | Reemplazado por copia de seguridad en JSON |
| Plan gratuito/Premium, facturación, publicidad | ➖ Fuera de alcance | |
| Panel administrativo web | ➖ Fuera de alcance | |
| Backend, PostgreSQL, S3, HLS, notificaciones push | ➖ Fuera de alcance | La arquitectura no los necesita para uso personal |
| Seguridad: HTTPS, escape de contenido | ✅ | HTTPS vía GitHub Pages; sin cuentas ni tokens que proteger |
| Pruebas automatizadas | ✅ parcial | 11 pruebas de lógica; sin pruebas de interfaz automáticas |
| Versión ejecutable Android | ✅ | APK TWA, firma temporal |
| iOS | ✅ parcial | Solo como PWA desde Safari |
| Publicación en Google Play | ❌ | Requiere firma permanente y cuenta de desarrollador |
| Política de privacidad y términos | ❌ | No necesarias para uso personal; sí para publicar |

## Decisiones de diseño

1. **PWA en vez de Flutter:** se podía probar y publicar de inmediato sin instalar SDK pesados, y se instala en Android e iPhone.
2. **TWA en vez de WebView/Capacitor:** usa Chrome real, por lo que mantiene Media Session y audio en segundo plano.
3. **Sin backend:** el uso personal no lo necesita; elimina costes, mantenimiento y riesgo de datos ajenos.
4. **Sin framework de UI:** la app es pequeña y se priorizó arranque rápido y cero dependencias.
5. **Audius solo streaming y Jamendo con control de licencia:** respeta los términos de cada fuente. No se extrae audio de ninguna plataforma comercial.
6. **Audio fuera del service worker:** evita llenar la caché automática; las descargas son explícitas y medibles.

## Cumplimiento legal

- No se descarga de Audius aunque la pista figure como descargable.
- Jamendo: solo pistas con `audiodownload_allowed`, bajo su licencia Creative Commons (consulta la licencia de cada pista en su menú ⋯; algunas prohíben uso comercial).
- Los archivos importados son del propio usuario.
- No se evaden protecciones técnicas de ninguna plataforma.

## Limitaciones conocidas

- Firma del APK temporal: ver `03-DESARROLLO-Y-DESPLIEGUE.md`.
- El audio en segundo plano en PWA de iPhone es menos fiable que en Android.
- Audius depende de su red de nodos: si falla, la app lo muestra y sigue funcionando con lo descargado.
- El tinte dinámico del reproductor usa un tono derivado del título si la portada no permite lectura por CORS.
- Los datos viven en el dispositivo: si borras los datos del navegador/app, se pierden (exporta copias).
- Cada actualización requiere cerrar y abrir la app para ver los cambios (service worker).

## Siguientes pasos sugeridos

1. **Clave de firma permanente** y workflow que la use (permite actualizar el APK encima y mantener `assetlinks.json`).
2. **Aviso "Hay una versión nueva"** con botón para recargar al instante.
3. Probar Jamendo con un `client_id` real y ajustar la descarga si hay bloqueo CORS.
4. Verificar en el teléfono: audio con pantalla bloqueada, Bluetooth, pantalla completa.
5. Normalización de volumen y reproducción sin pausa real (dos elementos de audio o Web Audio).
6. Pruebas de interfaz (Playwright) y de las descargas.
7. Playlists inteligentes guardadas y más fuentes de catálogo (por ejemplo Internet Archive o Free Music Archive).
8. Si algún día se quisiera publicar o compartir: política de privacidad, términos, firma permanente y cuenta de desarrollador de Google Play.

## Repositorios y enlaces

| Recurso | Enlace |
|---|---|
| App publicada | https://ximena5745.github.io/musicflow/ |
| Código | https://github.com/Ximena5745/musicflow |
| APK (archivo) | https://github.com/Ximena5745/musicflow/raw/main/apk/MusicFlow-1.0.0.apk |
| Versión publicada (release) | https://github.com/Ximena5745/musicflow/releases/tag/v1.0.0 |
| Verificación de enlaces (barra) | https://github.com/Ximena5745/Ximena5745.github.io |
