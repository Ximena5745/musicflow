# Diseño visual

## Sistema "Pulse" (aplicado)

Estilo editorial oscuro: tipografía grande, etiquetas pequeñas en monoespaciada, tarjetas con esquinas muy redondeadas y una onda de audio como barra de progreso.

### Colores

| Token | Oscuro | Claro | Uso |
|---|---|---|---|
| `--bg` | `#0B0B10` | `#F5F4FB` | Fondo |
| `--bg2` | `#15151D` | `#FFFFFF` | Tarjetas |
| `--bg3` | `#1A1A24` | `#E9E8F5` | Chips, campos, barra de navegación |
| `--line` | `#2A2A3A` | `#D5D3EA` | Bordes |
| `--fg` | `#F4F3FF` | `#14142A` | Texto |
| `--mut` | `#8C8AA8` | `#6A6890` | Texto secundario |
| `--vio` | `#8B5CF6` | `#7C3AED` | Acento principal (héroe, minirreproductor, chips activos) |
| `--neon` | `#38BDF8` | `#0A84C6` | Acento secundario (play, ondas, favorito, activo) |

Verde `--ok` para "offline" y rojo `--err` para errores.

### Tipografía
Sistema (`system-ui`) para el texto y `ui-monospace` para etiquetas en mayúsculas (`.mono`), tiempos y cifras. Titulares de 30–32 px con espaciado negativo.

### Componentes
- **Barra de navegación en cápsula:** solo iconos, flotante, con punto bajo el activo.
- **Minirreproductor:** cápsula violeta sobre la barra; barra de progreso fina.
- **Héroe "Continuar":** tarjeta violeta con portada, título y botón de play.
- **Bento:** dos tarjetas de acceso (Favoritas, Sin conexión).
- **Tendencias:** carrusel con numeración 01, 02, 03 sobre cada portada.
- **Reproductor completo:** fondo degradado desde el color dominante de la portada, portada de 30 px de radio, onda de 48 barras (azul = reproducido), botón de play azul neón.
- **Hojas inferiores:** menús de canción y ajustes de sonido con esquinas de 26 px.

### Tema claro
Mismos componentes con la paleta clara y violeta `#7C3AED`; se cambia en *Ajustes → Tema*.

## Propuestas descartadas (solo maquetas)

Se presentaron seis direcciones; se aplicó la primera. Las otras quedan como referencia si se quiere cambiar de estilo:

| # | Nombre | Idea |
|---|---|---|
| 1 | **Pulse** (aplicada) | Editorial oscura, violeta y azul neón, onda de audio |
| 2 | Analógico | Papel crema, vinilo girando, tipografía de máquina, acento naranja |
| 3 | Bloques | Alto contraste, bordes negros gruesos, colores planos |
| 4 | Cine | Feed vertical de tarjetas a sangre y reproductor con título gigante |
| 5 | Estéreo | Equipo de sonido: sintonizador de géneros, presets, medidores LED |
| 6 | Suizo | Tipográfica y minimalista en blanco, negro y rojo |

## Cómo cambiar el estilo
Todo el aspecto está en `src/style.css` (variables en `:root` y `[data-theme=light]`). La estructura de las pantallas está en `src/app.ts` (funciones `loadHome`, `renderFull`, `row`, etc.). Cambiar colores solo requiere editar las variables; un rediseño completo implica ajustar también las plantillas HTML de esas funciones.

## Iconos de la app
Generados por `scripts/make-icons.mjs`: degradado violeta→azul con cinco barras de ecualizador blancas (192 y 512 px). El icono maskable reutiliza el de 512 px.
