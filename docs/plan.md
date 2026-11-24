# Plan de construcción

Documento vivo: se actualiza al cerrar cada fase.

## Principios

1. **Moon+ es la fuente de verdad del formato.** La app lee y escribe exactamente lo que escribe
   Moon+; nunca inventa campos. Lo que no entendamos se conserva byte a byte.
2. **Solo lectura por defecto.** La escritura en `/Apps/Books/.Moon+/` está desactivada hasta que
   el usuario la active en Ajustes, y la primera vez se hace antes una copia de seguridad local.
3. **Nada de pisar cambios ajenos.** Toda subida a Dropbox usa `WriteMode.update(rev)`: si Moon+
   escribió entre medias, la subida falla y se vuelve a fusionar.
4. **Núcleo puro y testeable.** Formatos, fusión y conversión de posiciones viven en `src/core/`
   sin dependencias de Electron ni de red.

## Arquitectura

```
src/
├── core/                  ← TypeScript puro, sin Electron (tests unitarios)
│   ├── moonplus/          ← .po, .an, books.sync: parse + serialize (round-trip exacto)
│   ├── sync/              ← reglas de fusión (posición, anotaciones a 3 vías)
│   └── locator/           ← posición Moon+ (capítulo, subdivisión, offset) ⇄ rango del lector
├── main/                  ← proceso principal de Electron
│   ├── dropbox/           ← OAuth PKCE, cliente, FakeDropbox para tests
│   ├── storage/           ← caché de libros, estado local, base de fusión, backups
│   └── ipc.ts             ← API expuesta al renderer
├── preload/               ← puente seguro (contextIsolation)
└── renderer/              ← React: Biblioteca, Lector, Ajustes
    └── reader/            ← integración con foliate-js
```

## Casos de uso

### Biblioteca
- Ver libros de `/Apps/Books` en cuadrícula/lista con portada, título, autor y progreso.
- Buscar, ordenar (recientes, título, autor, progreso, fecha añadido) y filtrar por categoría
  y favoritos (datos de `books.sync`).
- Sección "Seguir leyendo" con los últimos libros abiertos en cualquier dispositivo.
- Abrir también un fichero local (sin Dropbox).
- Funciona sin conexión con los libros ya descargados.

### Lectura
- Formatos: EPUB, MOBI, AZW3, FB2, CBZ (foliate-js); PDF en fase posterior.
- Paginado y desplazamiento continuo; una o dos columnas.
- Navegación: teclado (flechas, RePág/AvPág, Inicio/Fin), rueda, clic en márgenes,
  índice (TOC), barra de progreso con salto, ir a porcentaje.
- Aspecto: tema día / noche / sepia, fuente, tamaño, interlineado, márgenes, justificado.
- Búsqueda de texto en el libro.
- Pantalla completa (F11) y recuerdo de tamaño de ventana.

### Anotaciones
- Subrayar con los colores de Moon+, añadir/editar nota, borrar.
- Marcadores (añadir, listar, saltar, borrar).
- Panel de anotaciones del libro, con salto a cada una.
- Mostrar las anotaciones hechas en el móvil, y que las hechas aquí aparezcan en el móvil.

### Sincronización con Moon+
- Al abrir un libro: si la posición del `.po` en Dropbox es más reciente que la local, saltar
  a ella (con aviso "Continuar donde lo dejaste en el móvil").
- Al pasar página (con retardo) y al cerrar: escribir `.po` con el ID de dispositivo de Windows.
- Anotaciones: fusión a 3 vías (base = última versión sincronizada) para detectar altas,
  cambios y borrados en ambos lados sin perder nada.
- Indicador de estado de sincronización y botón "Sincronizar ahora".
- Cola de cambios pendientes cuando no hay conexión.

### Seguridad de datos
- Interruptor "Permitir escribir en Moon+" (desactivado por defecto).
- Copia de seguridad local de `.Moon+/` antes de la primera escritura y antes de cada
  escritura de `.an` (se guardan las N últimas).
- Registro de operaciones de sincronización consultable.

### Sistema
- Inicio de sesión con Dropbox (PKCE, token en `safeStorage`), cerrar sesión.
- Instalador para Windows con acceso directo en el escritorio.

## Fases

| Fase | Contenido | Hecho cuando |
|---|---|---|
| 0 | Esqueleto Electron + Vite + TS + React, Vitest, Playwright, CI | `npm test` y `npm run dev` funcionan |
| 1 | `core/moonplus`: parsers y serializadores | round-trip exacto con fixtures y con `samples/` |
| 2 | Lector local con foliate-js y todos los casos de "Lectura" | abrir un EPUB de fixture y leerlo de punta a punta |
| 3 | Dropbox solo lectura: login, biblioteca, descarga, caché, leer `.po` y saltar | abre un libro del móvil en la página correcta |
| 4 | `core/locator` validado con libros reales | posición y subrayados caen en el sitio exacto |
| 5 | Escritura de posición (`.po`) con backup y `rev` | Moon+ abre en la página dejada en Windows |
| 6 | Anotaciones en ambos sentidos (`.an`, fusión a 3 vías) | pruebas manuales A1–A6 superadas |
| 7 | `books.sync`: categorías, favoritos | filtros iguales que en Moon+ |
| 8 | Instalador NSIS y acceso directo | instalación limpia en Windows |

Las fases 1, 2 y 3 son independientes y se hacen en paralelo.

### Estado (22/11/2026)

- **Fases 0, 1 y 2: hechas.** 266 tests de Vitest y 12 de Playwright en verde. PDF incluido.
- **Fase 3: hecha.** Login real probado por el usuario; al abrir un libro de Dropbox se salta a la
  posición de Moon+ si es más reciente que la de este PC, con aviso y opción de volver.
- **Fase 4: hecha para la lectura.** Capítulo = fichero del índice (no del spine) y conteo
  `MOON_TEXT`; con el libro real, la página abierta contiene el offset del `.po` y los subrayados
  caen a ≤ 1 carácter. Pendiente: el porcentaje de Moon+ y la subdivisión `@n`.
- **Fase 6 (lectura): hecha.** Los subrayados y notas del `.an` de Moon+ se muestran (solo lectura), anclados por su texto exacto alrededor del offset; también para libros abiertos con "Abrir fichero local…" (`.po`/`.an` junto al fichero o en `.Moon+/Cache/`). Pendiente: marcadores de Moon+ y escritura.
- **Pestaña "Subrayados" (nueva): hecha.** Cabecera común con pestañas Biblioteca / Subrayados (Ctrl+1 / Ctrl+2). Reúne por libro los subrayados y notas de todos los `.an` de Moon+ (Dropbox y junto a libros locales) y las anotaciones de este PC; búsqueda sin acentos, filtros, orden, copiar en Markdown e "Ir al texto" (abre el libro en la cita).
- **Pestaña "Explorar Dropbox" (nueva): hecha.** Navega por cualquier carpeta de Dropbox (migas, subir, acceso directo a `/Apps/Books`, filtro, ocultos/otros ficheros) y abre libros de cualquier carpeta; la posición y los subrayados de Moon+ funcionan igual porque su caché va por nombre de fichero.
- Decisión: margen de 60 s para el desfase de reloj propio (`DEFAULT_OWN_DEVICE_SKEW_MS`).
- Pendiente de decidir en la fase 5: cómo crear un `.po` que aún no existe (subida en modo
  `add`, sin sobrescribir).

## Pruebas

| Nivel | Herramienta | Qué cubre |
|---|---|---|
| Unitarias | Vitest | parsers, serializadores, reglas de fusión, locator |
| Propiedades | fast-check | `serialize(parse(x)) === x`; la fusión es conmutativa e idempotente |
| Compatibilidad | Vitest + `samples/` | round-trip byte a byte con datos reales (se omiten si `samples/` no existe; nunca se suben) |
| Integración | Vitest + `FakeDropbox` | escenarios de sincronización: móvil más nuevo, Windows más nuevo, ambos editan, conflicto de `rev`, sin conexión |
| Componentes | Vitest + Testing Library | vistas de la biblioteca y paneles |
| Extremo a extremo | Playwright (Electron) | abrir libro, pasar páginas, subrayar, persistir, con `FakeDropbox` |
| Manuales | `docs/pruebas-manuales.md` | ciclo real con el móvil sobre un libro de prueba |

Fixtures: EPUB generados por script (`fixtures/books/`) con textos inventados o de dominio
público, y ficheros Moon+ inventados (`fixtures/moonplus/`).

CI: GitHub Actions en `windows-latest` con lint, typecheck, Vitest y Playwright.

## Pendiente del usuario

- `.an` con una nota escrita y un marcador (antes de la fase 6).
- El EPUB de `samples/` (copiarlo a `samples/`, que no se sube) para validar el locator en la fase 4.
