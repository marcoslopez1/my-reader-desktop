/**
 * Configuración del proceso principal.
 *
 * DROPBOX_APP_KEY: electron-vite la lee de `.env` al compilar (en `npm run dev` y en
 * `npm run build`) y la sustituye en `import.meta.env.DROPBOX_APP_KEY` gracias a `envPrefix`
 * en electron.vite.config.ts. Así la app empaquetada no necesita `.env`.
 * La App key de una app PKCE es pública (va en la URL de autorización), por eso puede ir
 * dentro del ejecutable. El App secret NO se usa en ningún sitio.
 *
 * Una variable de entorno DROPBOX_APP_KEY en tiempo de ejecución tiene prioridad (útil para
 * probar con otra app de Dropbox sin recompilar).
 */

/** Puerto del redirect de OAuth: `http://127.0.0.1:53682/callback` (registrado en Dropbox). */
export const OAUTH_PORT = 53682
export const OAUTH_REDIRECT_PATH = '/callback'

/** Carpeta de libros de Moon+ en Dropbox y sus ficheros de sincronización. */
export const BOOKS_FOLDER = '/Apps/Books'
export const MOON_FOLDER = `${BOOKS_FOLDER}/.Moon+`
export const MOON_CACHE_FOLDER = `${MOON_FOLDER}/Cache`
export const BOOKS_SYNC_PATH = `${MOON_FOLDER}/books.sync`

export const BOOK_EXTENSIONS = ['epub', 'mobi', 'azw3', 'azw', 'fb2', 'fbz', 'cbz', 'pdf']

function buildTimeAppKey(): string | undefined {
  try {
    return import.meta.env?.DROPBOX_APP_KEY
  } catch {
    return undefined
  }
}

/** Devuelve la App key de Dropbox, o `undefined` si no está configurada. Nunca la registres en logs. */
export function getDropboxAppKey(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const key = env.DROPBOX_APP_KEY?.trim() || buildTimeAppKey()?.trim()
  return key ? key : undefined
}

/** Si está definida, la app usa un FakeDropbox sembrado desde esa carpeta (tests e2e). */
export function getFakeDropboxDir(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const dir = env.MYREADER_FAKE_DROPBOX?.trim()
  return dir ? dir : undefined
}
