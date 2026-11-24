/**
 * Modelo de la vista "Subrayados": junta, por libro, los subrayados de Moon+ (`.an` de Dropbox o
 * junto al fichero) y las anotaciones hechas en este PC, y ofrece búsqueda, filtros, orden y
 * exportación. Funciones puras: sin DOM ni `window.api`.
 */
import type { MoonAnnotation, RemoteAnnotations } from '../../../shared/api'
import { fold, titleFromFilename, type LibraryItem } from '../library/libraryModel'
import type { Annotation } from '../reader/annotations/store'

export type QuoteSource = 'moon' | 'local'
export type QuoteKind = 'highlight' | 'bookmark'

export interface Quote {
  /** Único en toda la vista. */
  key: string
  /** Id de la anotación en el lector (``moon:<id>`` o el id local), para saltar a ella. */
  annotationId: string
  kind: QuoteKind
  text: string
  note: string
  /** ARGB con signo (formato Moon+). */
  color: number
  createdAt: number
  source: QuoteSource
  /** Orden de lectura dentro del libro: [capítulo o sección, offset]. */
  order: readonly [number, number]
}

export interface HighlightBook {
  /** Nombre de fichero en minúsculas (como Moon+ nombra sus `.an`). */
  key: string
  filename: string
  title: string
  author: string
  cover?: string
  dropboxPath: string | null
  localPath: string | null
  quotes: Quote[]
  /** Fecha de la anotación más reciente. */
  lastAt: number
  counts: { highlights: number; notes: number; bookmarks: number }
}

/** Un `.an` de Moon+ de un libro (de Dropbox o de disco). */
export interface MoonBookSource extends RemoteAnnotations {
  bookKey: string
  bookTitle?: string
}

export interface HighlightSources {
  moon: MoonBookSource[]
  local: Map<string, Annotation[]>
  library: LibraryItem[]
}

const moonQuote = (bookKey: string, m: MoonAnnotation): Quote => ({
  key: `${bookKey}|moon:${m.id}`,
  annotationId: `moon:${m.id}`,
  kind: 'highlight',
  text: m.text,
  note: m.note,
  color: m.color,
  createdAt: m.createdAt,
  source: 'moon',
  order: [m.chapter, m.offset],
})

const localQuote = (bookKey: string, a: Annotation): Quote => ({
  key: `${bookKey}|${a.id}`,
  annotationId: a.id,
  kind: a.kind,
  text: a.text,
  note: a.note,
  color: a.color,
  createdAt: a.createdAt,
  source: 'local',
  order: [a.sectionIndex, a.charOffset],
})

/** Junta todas las fuentes en una lista de libros con al menos una anotación. */
export function buildHighlightBooks({ moon, local, library }: HighlightSources): HighlightBook[] {
  const items = new Map(library.map((it) => [it.key, it]))
  // Por libro, el `.an` más reciente (Dropbox y disco pueden tener el mismo libro).
  const newestMoon = new Map<string, MoonBookSource>()
  for (const m of moon) {
    const prev = newestMoon.get(m.bookKey)
    if (!prev || Date.parse(m.serverModified) > Date.parse(prev.serverModified)) newestMoon.set(m.bookKey, m)
  }

  const keys = new Set([...newestMoon.keys(), ...[...local.entries()].filter(([, l]) => l.length).map(([k]) => k)])
  const books: HighlightBook[] = []
  for (const key of keys) {
    const m = newestMoon.get(key)
    const quotes = [
      ...(m?.annotations ?? []).map((a) => moonQuote(key, a)),
      ...(local.get(key) ?? []).map((a) => localQuote(key, a)),
    ]
    if (!quotes.length) continue
    const it = items.get(key)
    const filename = it?.filename ?? key
    // Moon+ a veces guarda como título el nombre de fichero: entonces no aporta nada.
    const moonTitle = m?.bookTitle && fold(m.bookTitle) !== fold(filename) ? m.bookTitle : ''
    const libTitle = it?.title && it.title !== titleFromFilename(it.filename) ? it.title : ''
    books.push({
      key,
      filename,
      title: libTitle || moonTitle || it?.title || titleFromFilename(filename),
      author: it?.author ?? '',
      cover: it?.cover,
      dropboxPath: it?.dropboxPath ?? null,
      localPath: it?.localPath ?? null,
      quotes: sortQuotes(quotes, 'libro'),
      lastAt: Math.max(...quotes.map((q) => q.createdAt)),
      counts: countQuotes(quotes),
    })
  }
  return sortBooks(books, 'recientes')
}

export function countQuotes(quotes: Quote[]): HighlightBook['counts'] {
  return {
    highlights: quotes.filter((q) => q.kind === 'highlight').length,
    notes: quotes.filter((q) => q.kind === 'highlight' && q.note.trim() !== '').length,
    bookmarks: quotes.filter((q) => q.kind === 'bookmark').length,
  }
}

export type QuoteFilter = 'todo' | 'subrayados' | 'notas' | 'marcadores'
/** Filtros de citas (los nombres visibles están en `i18n/messages.ts`). */
export const QUOTE_FILTERS: Record<QuoteFilter, { test(q: Quote): boolean }> = {
  todo: { test: () => true },
  subrayados: { test: (q) => q.kind === 'highlight' },
  notas: { test: (q) => q.note.trim() !== '' },
  marcadores: { test: (q) => q.kind === 'bookmark' },
}

export type QuoteSort = 'libro' | 'recientes'
export const QUOTE_SORTS: readonly QuoteSort[] = ['libro', 'recientes']

export function sortQuotes(quotes: Quote[], sort: QuoteSort): Quote[] {
  const out = quotes.slice()
  if (sort === 'recientes') out.sort((a, b) => b.createdAt - a.createdAt)
  // Moon+ y este PC numeran distinto (capítulo del índice vs. sección): se ordena cada origen
  // por su posición y, entre orígenes, Moon+ primero (es lo que se leyó en el móvil).
  else out.sort((a, b) => (a.source === b.source ? a.order[0] - b.order[0] || a.order[1] - b.order[1] : a.source === 'moon' ? -1 : 1))
  return out
}

export type BookSort = 'recientes' | 'titulo' | 'cantidad'
export const BOOK_SORTS: readonly BookSort[] = ['recientes', 'titulo', 'cantidad']

export function sortBooks(books: HighlightBook[], sort: BookSort): HighlightBook[] {
  const out = books.slice()
  if (sort === 'titulo') out.sort((a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base' }))
  else if (sort === 'cantidad') out.sort((a, b) => b.quotes.length - a.quotes.length || b.lastAt - a.lastAt)
  else out.sort((a, b) => b.lastAt - a.lastAt)
  return out
}

/** ¿Coincide la búsqueda (sin acentos ni mayúsculas) con el texto o la nota? */
export function quoteMatches(q: Quote, text: string): boolean {
  const t = fold(text.trim())
  return !t || fold(q.text).includes(t) || fold(q.note).includes(t)
}

/**
 * Búsqueda en todos los libros: los libros cuyo título/autor coincide se quedan enteros; del
 * resto, solo los que tienen citas que coinciden (y solo esas citas).
 */
export function searchBooks(books: HighlightBook[], text: string): HighlightBook[] {
  const t = fold(text.trim())
  if (!t) return books
  const out: HighlightBook[] = []
  for (const b of books) {
    if (fold(b.title).includes(t) || fold(b.author).includes(t)) {
      out.push(b)
      continue
    }
    const quotes = b.quotes.filter((q) => quoteMatches(q, t))
    if (quotes.length) out.push({ ...b, quotes, counts: countQuotes(quotes) })
  }
  return out
}

export interface MarkdownLabels {
  locale: string
  note: string
  bookmark: string
}
const MARKDOWN_ES: MarkdownLabels = { locale: 'es', note: 'Nota', bookmark: 'Marcador' }

/** Citas de un libro en Markdown (para copiar o exportar), con los rótulos del idioma de la interfaz. */
export function bookToMarkdown(book: HighlightBook, quotes: Quote[] = book.quotes, labels: MarkdownLabels = MARKDOWN_ES): string {
  const dateFmt = new Intl.DateTimeFormat(labels.locale, { dateStyle: 'medium' })
  const lines = [`# ${book.title}`]
  if (book.author) lines.push('', `*${book.author}*`)
  for (const q of quotes) {
    lines.push('')
    if (q.kind === 'bookmark') lines.push(`- 🔖 ${labels.bookmark}${q.text ? `: ${q.text}` : ''} (${dateFmt.format(q.createdAt)})`)
    else {
      lines.push(...q.text.trim().split('\n').map((l) => `> ${l}`))
      if (q.note.trim()) lines.push('', `**${labels.note}:** ${q.note.trim()}`)
      lines.push('', `— ${dateFmt.format(q.createdAt)}${q.source === 'moon' ? ' · Moon+' : ''}`)
    }
  }
  return lines.join('\n') + '\n'
}
