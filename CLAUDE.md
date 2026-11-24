# CLAUDE.md

App de escritorio para Windows que lee ebooks desde Dropbox y sincroniza posición, highlights,
notas y bookmarks con Moon+ Reader Pro en Android.

- El formato de los ficheros de sincronización de Moon+ está en `docs/moonplus-sync-format.md`.
  Léelo antes de tocar código de sincronización y actualízalo si descubres algo nuevo.
- Nunca escribas en la carpeta real `/Apps/Books/.Moon+/` del usuario sin una copia de
  seguridad previa y sin su confirmación. Prueba primero con un libro de prueba.
- No subas al repo ficheros reales del usuario (`.po`, `.an`, `books.sync`, backups `.mrpro`):
  contienen sus datos personales. Para tests, usa ficheros de ejemplo inventados en `fixtures/`.
- Los secretos de Dropbox (tokens de usuario, App secret) van en `.env`, nunca en el repo. La App key
  es pública (PKCE) y se decidió publicarla: está en `src/main/config.ts`.
- Idioma de la documentación: español.
- La interfaz se puede ver en español (por defecto) o en inglés (Ajustes → Idioma). Ningún texto
  visible va escrito directamente en los componentes: va en `src/renderer/src/i18n/messages.ts`,
  en `es` y en `en` (TypeScript obliga a que tengan las mismas claves), y se usa con `useI18n()`.
