import { readFile, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { cacheFileName, parsePo } from '../core/moonplus'
import type { RemoteAnnotations, RemotePosition } from '../shared/api'
import { moonAnnotationsFromAn } from './moonAnnotations'

/**
 * Posición de Moon+ para un libro abierto desde disco ("Abrir fichero local…"): busca su `.po`
 * con el nombre que usa Moon+ (nombre del libro en minúsculas + `.po`)
 *
 *  1. junto al libro (p. ej. una copia de `samples/` o una carpeta exportada), o
 *  2. en `.Moon+/Cache/` junto al libro (la estructura de Dropbox, p. ej. la carpeta local de
 *     la app de escritorio de Dropbox: `…/Apps/Books/libro.epub` + `…/Apps/Books/.Moon+/Cache/`).
 *
 * La fecha de modificación del fichero hace de `serverModified` (cuándo lo escribió Moon+).
 * Si hay varios, gana el más reciente. `null` si no hay ninguno legible.
 */
export async function findLocalPosition(bookPath: string): Promise<RemotePosition | null> {
  const dir = dirname(bookPath)
  const po = cacheFileName(basename(bookPath), 'po')
  const candidates = [join(dir, po), join(dir, '.Moon+', 'Cache', po)]
  let best: RemotePosition | null = null
  for (const file of candidates) {
    try {
      const [text, info] = await Promise.all([readFile(file, 'utf8'), stat(file)])
      const found: RemotePosition = {
        position: parsePo(text),
        serverModified: info.mtime.toISOString(),
        rev: '',
        source: 'local',
      }
      if (!best || Date.parse(found.serverModified) > Date.parse(best.serverModified)) best = found
    } catch {
      // No existe o no es un .po válido: se ignora.
    }
  }
  return best
}

/**
 * Subrayados de Moon+ (`.an`) para un libro abierto desde disco: mismas ubicaciones que
 * `findLocalPosition`. Si hay varios, gana el más reciente. `null` si no hay ninguno legible.
 */
export async function findLocalAnnotations(bookPath: string): Promise<RemoteAnnotations | null> {
  const dir = dirname(bookPath)
  const an = cacheFileName(basename(bookPath), 'an')
  let best: RemoteAnnotations | null = null
  for (const file of [join(dir, an), join(dir, '.Moon+', 'Cache', an)]) {
    try {
      const [bytes, info] = await Promise.all([readFile(file), stat(file)])
      const found: RemoteAnnotations = {
        source: 'local',
        serverModified: info.mtime.toISOString(),
        annotations: moonAnnotationsFromAn(new Uint8Array(bytes)),
      }
      if (!best || Date.parse(found.serverModified) > Date.parse(best.serverModified)) best = found
    } catch {
      // No existe o no es un .an válido: se ignora.
    }
  }
  return best
}