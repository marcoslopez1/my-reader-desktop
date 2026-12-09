import type { View } from 'foliate-js/view.js'
import type { MoonAnnotation, OpenedBook, RemoteAnnotations } from '../../../shared/api'
import type { Annotation } from './annotations/store'
import { anchorOffset, MOON_TEXT, sectionOffsetToTextRange } from './locator'
import { moonTarget, newest } from './moonPosition'

/**
 * Subrayados de Moon+ (`.an`) para el libro abierto: de Dropbox y/o junto al fichero en disco.
 * Gana el `.an` más reciente.
 */
export async function findMoonAnnotations(book: OpenedBook): Promise<RemoteAnnotations | null> {
  return newest(
    await Promise.all([
      window.api.sync.getAnnotations(book.filename).catch(() => null),
      book.localPath ? window.api.sync.getLocalAnnotations(book.localPath).catch(() => null) : null,
    ]),
  )
}

/** Cómo se ancló: por el texto exacto, por su principio, o solo por el offset de Moon+. */
export type Anchoring = 'texto' | 'principio' | 'offset'

export interface MoonHighlight extends Annotation {
  source: 'moon'
  anchoring: Anchoring
}

/** Distancia máxima (caracteres) entre el offset de Moon+ y el texto encontrado. */
const SEARCH_WINDOW = 400

/** Aparición de `needle` en `hay` más cercana a `near`, dentro de la ventana; -1 si no hay. */
function nearest(hay: string, needle: string, near: number): number {
  if (!needle) return -1
  let best = -1
  for (let k = hay.indexOf(needle, Math.max(0, near - SEARCH_WINDOW)); k !== -1 && k <= near + SEARCH_WINDOW; k = hay.indexOf(needle, k + 1)) {
    if (best === -1 || Math.abs(k - near) < Math.abs(best - near)) best = k
  }
  return best
}

/**
 * Sitúa los subrayados de Moon+ en el libro. El offset de Moon+ puede diferir unos caracteres del
 * nuestro (ver docs/moonplus-sync-format.md), así que se busca el **texto exacto** del subrayado
 * alrededor de ese offset; si no aparece, su principio. Si tampoco, se busca el texto exacto en
 * toda la sección y después en las demás (de la más cercana a la más lejana): así, si algún libro
 * numera los capítulos de forma que no sabemos interpretar, el subrayado no se dibuja en otro
 * capítulo. Solo si el texto no aparece en ningún sitio se usa el offset tal cual.
 * Los que no se pueden situar (capítulo inexistente) se omiten.
 */
export async function resolveMoonHighlights(v: View, list: MoonAnnotation[]): Promise<MoonHighlight[]> {
  const docs = new Map<number, Promise<Document | undefined>>()
  const loadDoc = (i: number) => {
    if (!docs.has(i)) docs.set(i, Promise.resolve(v.book.sections[i]?.createDocument?.()).catch(() => undefined))
    return docs.get(i)!
  }
  const texts = new Map<number, string>()
  const textOf = async (i: number) => {
    if (!texts.has(i)) {
      const doc = await loadDoc(i)
      texts.set(i, doc?.body ? MOON_TEXT.buildIndex!(doc.body).text : '')
    }
    return texts.get(i)!
  }
  /** Sección (distinta de `from`, de la más cercana a la más lejana) que contiene `needle`. */
  const findElsewhere = async (needle: string, from: number) => {
    const n = v.book.sections.length
    for (let d = 1; d < n; d++) {
      for (const i of [from - d, from + d]) {
        if (i < 0 || i >= n) continue
        const k = (await textOf(i)).indexOf(needle)
        if (k !== -1) return { section: i, start: k }
      }
    }
    return null
  }

  const out: MoonHighlight[] = []
  for (const m of list) {
    const t = moonTarget(v, m)
    if (t.section == null) continue
    let section = t.section
    const doc = await loadDoc(section)
    if (!doc?.body) continue
    const text = await textOf(section)
    const expected = anchorOffset(doc, t.anchor) + m.offset

    let start = nearest(text, m.text, expected)
    let length = m.text.length
    let anchoring: Anchoring = 'texto'
    if (start === -1) {
      start = nearest(text, m.text.slice(0, 40), expected)
      length = m.length
      anchoring = 'principio'
    }
    if (start === -1 && m.text) {
      length = m.text.length
      anchoring = 'texto'
      start = text.indexOf(m.text)
      if (start === -1) {
        const found = await findElsewhere(m.text, section)
        if (found) ({ section, start } = found)
      }
    }
    if (start === -1) {
      start = expected
      length = m.length
      anchoring = 'offset'
    }
    const target = section === t.section ? doc : await loadDoc(section)
    if (!target) continue
    const range = sectionOffsetToTextRange(target, start, length)
    out.push({
      id: `moon:${m.id}`,
      kind: 'highlight',
      cfi: v.getCFI(section, range),
      sectionIndex: section,
      charOffset: start,
      length,
      text: m.text,
      color: m.color,
      note: m.note,
      createdAt: m.createdAt,
      updatedAt: m.createdAt,
      source: 'moon',
      anchoring,
    })
  }
  return out
}
