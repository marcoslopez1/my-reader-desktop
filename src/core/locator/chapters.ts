/**
 * Numeración de capítulos de Moon+ ⇄ entradas del índice del libro.
 *
 * Moon+ no numera los capítulos por el spine ni por ficheros: **cada entrada del índice (NCX /
 * nav), en orden y aplanada, es un capítulo**, y el offset de Moon+ cuenta desde el ancla de esa
 * entrada (no desde el principio del fichero). Comprobado el 22/11/2026 con dos libros reales:
 *
 *  - EPUB: spine de 10 secciones, índice → secciones 0, 3, 4, 5…; el capítulo 3 de Moon+ es la
 *    entrada 3 del índice, que apunta al principio de la sección 5.
 *  - MOBI: 55 secciones y 221 entradas en el índice (varias por sección, con anclas). Los
 *    subrayados de los capítulos 3, 22, 25, 35 y 44 caen a 1–10 caracteres de
 *    `ancla de la entrada + offset`.
 *
 * Si el libro no tiene índice, capítulo = sección del spine (offset desde el principio).
 * Ver docs/moonplus-sync-format.md.
 */
export interface ChapterMap {
  /** Número de capítulos de Moon+. */
  readonly count: number
  /** `true` si se usa el índice; `false` si, a falta de índice, capítulo = sección. */
  readonly fromToc: boolean
  /**
   * Sección del spine y entrada del índice de un capítulo de Moon+ (`entry` = `null` si no hay
   * índice: el offset cuenta desde el principio de la sección). `null` si no existe o la entrada
   * no se puede resolver a una sección.
   */
  locate(chapter: number): { section: number; entry: number | null } | null
  /**
   * Capítulo de Moon+ y offset dentro de él para un punto de una sección. `anchorAt(entry)` da el
   * offset (en la misma sección) del ancla de una entrada del índice. Se elige la última entrada
   * de esa sección cuya ancla no esté después del punto. Si ninguna cae antes (texto previo a la
   * primera entrada de la sección), se usa la primera entrada de la sección con offset 0 y
   * `exact: false`; si la sección no aparece en el índice, la última entrada de una sección
   * anterior, también con `exact: false`.
   */
  toChapter(
    section: number,
    offsetInSection: number,
    anchorAt: (entry: number) => number,
  ): { chapter: number; offset: number; exact: boolean }
}

export function buildChapterMap(tocSections: Iterable<number | null | undefined>, sectionCount: number): ChapterMap {
  const entries = [...tocSections].map((s) => (s != null && s >= 0 && s < sectionCount ? s : null))
  const fromToc = entries.some((s) => s != null)

  if (!fromToc) {
    return {
      count: sectionCount,
      fromToc,
      locate: (ch) => (Number.isInteger(ch) && ch >= 0 && ch < sectionCount ? { section: ch, entry: null } : null),
      toChapter: (section, offset) => ({ chapter: section, offset, exact: true }),
    }
  }

  return {
    count: entries.length,
    fromToc,
    locate: (ch) => {
      if (!Number.isInteger(ch) || ch < 0) return null
      const section = entries[ch]
      return section == null ? null : { section, entry: ch }
    },
    toChapter: (section, offset, anchorAt) => {
      let best: { chapter: number; offset: number } | null = null
      let first: number | null = null
      let previous: number | null = null
      entries.forEach((s, i) => {
        if (s == null) return
        if (s < section) previous = i
        if (s !== section) return
        if (first == null) first = i
        const at = anchorAt(i)
        if (at <= offset && (!best || at >= offset - best.offset)) best = { chapter: i, offset: offset - at }
      })
      if (best) return { ...(best as { chapter: number; offset: number }), exact: true }
      if (first != null) return { chapter: first, offset: 0, exact: false }
      return { chapter: previous ?? 0, offset: 0, exact: false }
    },
  }
}
