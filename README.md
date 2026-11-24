# my-reader-desktop

Lector de ebooks para Windows que comparte la biblioteca y la sincronización de
**Moon+ Reader Pro** (Android) a través de Dropbox.

## Objetivo

- Abrir los libros de la biblioteca de Dropbox (`/Apps/Books`): EPUB, MOBI, AZW3, FB2, PDF...
- Leer y escribir la **posición de lectura** en el mismo formato que Moon+ Reader, para seguir
  en Windows donde se dejó en el móvil, y al revés.
- Sincronizar **highlights, notas y bookmarks** en los dos sentidos.
- Lanzarse desde un acceso directo en el escritorio de Windows.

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
| `npm run dist` | Genera el instalador de Windows |
