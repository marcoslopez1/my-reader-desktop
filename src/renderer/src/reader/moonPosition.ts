import type { TocItem, View } from 'foliate-js/view.js'
import { buildChapterMap } from '../../../core/locator/chapters'
import type { OpenedBook, RemotePosition } from '../../../shared/api'
import type { FoliateAnchor } from './locator'

/**
 * Dónde está una posición de Moon+ en el libro abierto. Moon+ numera los capítulos por las
 * entradas del índice y cuenta el offset desde el ancla de la entrada (ver
 * `core/locator/chapters.ts`). `section: null` = no se puede situar (se usará el porcentaje).
 */
export function moonTarget(
  v: View,
  pos: { chapter: number; subChapter: number },
): { section: number | null; anchor?: FoliateAnchor } {
  const b = v.book
  const entries: TocItem[] = []
  const walk = (items: TocItem[] | null | undefined) => {
    for (const it of items ?? []) {
      entries.push(it)
      walk(it.subitems)
    }
  }
  walk(b.toc)
  const resolved = entries.map((e) => b.resolveHref(e.href))
  const map = buildChapterMap(
    resolved.map((r) => r?.index),
    b.sections.length,
  )
  // La subdivisión (`@n`) aún no se sabe interpretar: solo se confía en `@0`.
  if (pos.subChapter !== 0) return { section: null }
  const hit = map.locate(pos.chapter)
  if (!hit) return { section: null }
  const anchor = hit.entry == null ? undefined : (resolved[hit.entry]?.anchor as unknown as FoliateAnchor | undefined)
  return { section: hit.section, anchor }
}

/** El más reciente de varios resultados con `serverModified` (o `null`). */
export function newest<T extends { serverModified: string }>(items: (T | null | undefined)[]): T | null {
  return items.reduce<T | null>(
    (best, p) => (p && (!best || Date.parse(p.serverModified) > Date.parse(best.serverModified)) ? p : best),
    null,
  )
}

/**
 * Posición de Moon+ para el libro abierto: el `.po` de Dropbox (libros de la biblioteca, o un
 * libro local con el mismo nombre si hay sesión iniciada) y el `.po` junto al fichero en disco
 * (libros abiertos con "Abrir fichero local…"). Gana el más reciente.
 */
export async function findMoonPosition(book: OpenedBook): Promise<RemotePosition | null> {
  return newest(
    await Promise.all([
      window.api.sync.getPosition(book.filename).catch(() => null),
      book.localPath ? window.api.sync.getLocalPosition(book.localPath).catch(() => null) : null,
    ]),
  )
}
