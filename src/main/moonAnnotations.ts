import { decodeMoonText, parseAn } from '../core/moonplus'
import type { MoonAnnotation } from '../shared/api'

/**
 * Convierte un `.an` (zlib) en la lista de subrayados que entiende el renderer. Solo se
 * devuelven registros con texto (los marcadores de Moon+ aún no se sabe cómo se guardan:
 * ver docs/moonplus-sync-format.md). Los registros con números no válidos se descartan.
 */
export function moonAnnotationsFromAn(bytes: Uint8Array): MoonAnnotation[] {
  return parseMoonAn(bytes).annotations
}

/** Como `moonAnnotationsFromAn`, con el título del libro que guarda Moon+ (primer registro). */
export function parseMoonAn(bytes: Uint8Array): { bookTitle: string; annotations: MoonAnnotation[] } {
  const file = parseAn(bytes)
  const out: MoonAnnotation[] = []
  for (const r of file.records) {
    if (![r.chapter, r.subChapter, r.offset, r.length].every((n) => Number.isFinite(n) && n >= 0)) continue
    const text = decodeMoonText(r.text)
    if (!text.trim()) continue
    out.push({
      id: r.id,
      chapter: r.chapter,
      subChapter: r.subChapter,
      offset: r.offset,
      length: r.length,
      color: Number.isFinite(r.color) ? r.color : -28160,
      createdAt: Number.isFinite(r.createdAt) ? r.createdAt : 0,
      text,
      note: decodeMoonText(r.note),
    })
  }
  return { bookTitle: file.records.find((r) => r.bookTitle.trim())?.bookTitle.trim() ?? '', annotations: out }
}
