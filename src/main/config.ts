/**
 * Configuración del proceso principal.
 *
 * App key de Dropbox: identifica a *la aplicación* ante Dropbox (cada usuario inicia sesión con su
 * propia cuenta en el navegador, como en Moon+). En una app PKCE es pública por diseño: va en la
 * URL de autorización y el App secret NO se usa en ningún sitio. Por eso está en el código
 * (`DEFAULT_DROPBOX_APP_KEY`) y no hace falta configurar nada para compilar.
 *
 * Para usar otra app de Dropbox, por orden de prioridad:
 *  1. variable de entorno DROPBOX_APP_KEY al ejecutar;
 *  2. DROPBOX_APP_KEY en `.env` o en el entorno al compilar (`import.meta.env`, vía `envPrefix`
 *     en electron.vite.config.ts);
 *  3. `DEFAULT_DROPBOX_APP_KEY`.
 */

/** Puerto del redirect de OAuth: `http://127.0.0.1:53682/callback` (registrado en Dropbox). */
export const OAUTH_PORT = 53682
export const OAUTH_REDIRECT_PATH = '/callback'

/** Carpeta de libros de Moon+ en Dropbox y sus ficheros de sincronización. */
export const BOOKS_FOLDER = '/Apps/Books'
export const MOON_FOLDER = `${BOOKS_FOLDER}/.Moon+`
export const MOON_CACHE_FOLDER = `${MOON_FOLDER}/Cache`
export const MOON_BACKUP_FOLDER = `${MOON_FOLDER}/Backup`
export const BOOKS_SYNC_PATH = `${MOON_FOLDER}/books.sync`

export const BOOK_EXTENSIONS = ['epub', 'mobi', 'azw3', 'azw', 'fb2', 'fbz', 'cbz', 'pdf']

/** App key pública de la app "My Reader" en el Dropbox App Console (ver arriba). */
export const DEFAULT_DROPBOX_APP_KEY = 'czuvqz1tljoldsp'

function buildTimeAppKey(): string | undefined {
  try {
    return import.meta.env?.DROPBOX_APP_KEY
  } catch {
    return undefined
  }
}

/** App key de Dropbox que usará la app (ver prioridades arriba). */
export function getDropboxAppKey(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const key = env.DROPBOX_APP_KEY?.trim() || buildTimeAppKey()?.trim() || DEFAULT_DROPBOX_APP_KEY
  return key ? key : undefined
}

/** Si está definida, la app usa un FakeDropbox sembrado desde esa carpeta (tests e2e). */
export function getFakeDropboxDir(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const dir = env.MYREADER_FAKE_DROPBOX?.trim()
  return dir ? dir : undefined
}
