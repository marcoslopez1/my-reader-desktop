# my-reader-desktop

Lector de ebooks para Windows que comparte la biblioteca y la sincronización de
**Moon+ Reader Pro** (Android) a través de Dropbox.

## Objetivo

- Abrir los libros de la biblioteca de Dropbox (`/Apps/Books`): EPUB, MOBI, AZW3, FB2, PDF...
- Leer y escribir la **posición de lectura** en el mismo formato que Moon+ Reader, para seguir
  en Windows donde se dejó en el móvil, y al revés.
- Sincronizar **highlights, notas y bookmarks** en los dos sentidos.
- Lanzarse desde un acceso directo en el escritorio de Windows.

## Instalar

Descarga el último ejecutable desde la pestaña **[Releases](https://github.com/marcoslopez1/my-reader-desktop/releases)**:

- **`My Reader Setup <versión>.exe`**: instalador. Crea accesos directos en el escritorio y en el menú Inicio.
- **`My Reader <versión> portable.exe`**: se abre con doble clic, sin instalar.

Los ejecutables no están firmados, así que la primera vez Windows SmartScreen puede avisar:
pulsa «Más información» → «Ejecutar de todas formas».

## Estado

En desarrollo. Plan y fases en [docs/plan.md](docs/plan.md); formato de sincronización en
[docs/moonplus-sync-format.md](docs/moonplus-sync-format.md); pruebas con el móvil en
[docs/pruebas-manuales.md](docs/pruebas-manuales.md).

## Decisiones técnicas

- **Acceso a Dropbox:** API oficial de Dropbox con OAuth (flujo PKCE). No hace falta la app de
  escritorio de Dropbox.
- **Motor de lectura:** [foliate-js](https://github.com/johnfactotum/foliate-js).
- **Empaquetado:** Electron + electron-vite + React + TypeScript; instalador con electron-builder.

## Requisitos de desarrollo

- Node.js 22+
- Una app registrada en el [Dropbox App Console](https://www.dropbox.com/developers/apps)
  (acceso "Full Dropbox"; la clave va en `.env`, ver `.env.example`)

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Arranca la app en modo desarrollo |
| `npm run dev:local` | Igual, pero con un Dropbox simulado hecho con `samples/` (sin conexión; `-- --reset` para empezar de cero) |
| `npm test` | Tests unitarios y de integración (Vitest) |
| `npm run test:e2e` | Compila y lanza los tests extremo a extremo (Playwright + Electron) |
| `npm run typecheck` | Comprobación de tipos |
| `npm run fixtures` | Regenera los EPUB de prueba de `fixtures/books/` |
| `npm run dist` | Genera en `release/` el instalador y la versión portable para Windows |
| `npm run icon` | Regenera `resources/icon.ico` y `icon.png` desde `resources/icon.svg` |

## Publicar una versión

1. Sube la versión en `package.json` (p. ej. `0.2.0`) y haz commit.
2. Crea y sube la etiqueta: `git tag v0.2.0` y `git push origin v0.2.0`.
3. GitHub Actions (`.github/workflows/release.yml`) pasa las pruebas, empaqueta, prueba el ejecutable y publica la Release con los dos `.exe`.

Requiere el secreto `DROPBOX_APP_KEY` en el repositorio (Settings → Secrets and variables → Actions).
