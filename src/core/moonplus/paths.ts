/**
 * Nombres y rutas de los ficheros de Moon+ en Dropbox.
 */
import { MoonFormatError } from './errors'

/** Carpeta de Moon+ dentro de la biblioteca de Dropbox. */
export const MOON_DIR = '/Apps/Books/.Moon+'
/** Carpeta con los `.po` y `.an`. */
export const MOON_CACHE_DIR = `${MOON_DIR}/Cache`

/**
 * Nombre del fichero de `Cache/` para un libro: nombre de fichero en minúsculas + `.po`/`.an`.
 * Si se pasa una ruta, solo se usa el último componente.
 *
 * Nota: Moon+ usa `String.toLowerCase()` de Java; para casi todos los caracteres coincide con
 * `toLowerCase()` de JavaScript (no se ha verificado con alfabetos con reglas especiales).
 */
export function cacheFileName(bookFilename: string, kind: 'po' | 'an'): string {
  const base = bookFilename.split(/[\\/]/).pop() ?? ''
  if (base.length === 0) throw new MoonFormatError(kind, 'nombre de fichero del libro vacío')
  return `${base.toLowerCase()}.${kind}`
}

/** Ruta completa en Dropbox del `.po`/`.an` de un libro. */
export function cacheFilePath(bookFilename: string, kind: 'po' | 'an'): string {
  return `${MOON_CACHE_DIR}/${cacheFileName(bookFilename, kind)}`
}

/**
 * Lee `books.id` (ID del dispositivo, texto plano con dígitos).
 * @throws MoonFormatError si no es un número.
 */
export function parseBooksId(text: string): string {
  const id = text.trim()
  if (!/^\d+$/.test(id)) throw new MoonFormatError('books.id', 'se esperaba un número')
  return id
}
