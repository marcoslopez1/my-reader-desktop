import type { LibraryBook } from '../../../shared/api'
import type { RecentBook } from './recentBooks'

/** Un libro tal como lo muestra la Biblioteca (Dropbox + recientes locales fusionados). */
export interface LibraryItem {
  key: string
  filename: string
  title: string
  author: string
  categories: string[]
  favorite: boolean
  /** 0–100, o `null` si nunca se abrió. */
  progress: number | null
  lastOpened: number | null
  /** Fecha de modificación en Dropbox (ms), si viene de Dropbox. */
  added: number | null
  dropboxPath: string | null
  /** Ruta en disco del último "Abrir fichero local…" de este libro. */
  localPath?: string | null
  cover?: string
}

export type SortKey = 'recientes' | 'titulo' | 'autor' | 'progreso'

/** Órdenes posibles (los nombres visibles están en `i18n/messages.ts`). */
export const SORT_KEYS: readonly SortKey[] = ['recientes', 'titulo', 'autor', 'progreso']

export interface LibraryQuery {
  text: string
  sort: SortKey
  /** `null` = todas. */
  category: string | null
  favoritesOnly: boolean
}

export const DEFAULT_QUERY: LibraryQuery = { text: '', sort: 'recientes', category: null, favoritesOnly: false }

/** Título a partir del nombre de fichero: `Cartas II.epub` → `Cartas II`. */
export const titleFromFilename = (filename: string): string => filename.replace(/\.[^.]+$/, '')

/** Fusiona los libros de Dropbox con los recientes locales (por clave = nombre en minúsculas). */
export function mergeLibrary(remote: LibraryBook[], recent: RecentBook[]): LibraryItem[] {
  const byKey = new Map<string, LibraryItem>()
  for (const b of remote) {
    const key = b.filename.toLowerCase()
    const t = Date.parse(b.serverModified)
    byKey.set(key, {
      key,
      filename: b.filename,
      title: b.title || titleFromFilename(b.filename),
      author: b.author ?? '',
      categories: b.categories ?? [],
      favorite: b.favorite ?? false,
      progress: b.progress ?? null,
      lastOpened: null,
      added: Number.isNaN(t) ? null : t,
      dropboxPath: b.path,
    })
  }
  for (const r of recent) {
    const existing = byKey.get(r.key)
    if (existing) {
      existing.lastOpened = r.lastOpened
      existing.localPath = r.localPath ?? null
      existing.cover = r.cover
      if (!existing.title || existing.title === titleFromFilename(existing.filename)) existing.title = r.title || existing.title
      if (!existing.author) existing.author = r.author
      if (existing.progress == null) existing.progress = r.progress
      if (r.favorite) existing.favorite = true
    } else {
      byKey.set(r.key, {
        key: r.key,
        filename: r.filename,
        title: r.title || titleFromFilename(r.filename),
        author: r.author,
        categories: [],
        favorite: r.favorite ?? false,
        progress: r.progress,
        lastOpened: r.lastOpened,
        added: null,
        dropboxPath: r.dropboxPath,
        localPath: r.localPath ?? null,
        cover: r.cover,
      })
    }
  }
  return [...byKey.values()]
}

/** Minúsculas y sin tildes, para buscar "cancion" y encontrar "Canción". */
export const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('es')

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true })

const compareBy: Record<SortKey, (a: LibraryItem, b: LibraryItem) => number> = {
  recientes: (a, b) =>
    (b.lastOpened ?? -1) - (a.lastOpened ?? -1) || (b.added ?? -1) - (a.added ?? -1) || collator.compare(a.title, b.title),
  titulo: (a, b) => collator.compare(a.title, b.title),
  autor: (a, b) => {
    if (!a.author !== !b.author) return a.author ? -1 : 1 // sin autor al final
    return collator.compare(a.author, b.author) || collator.compare(a.title, b.title)
  },
  progreso: (a, b) => (b.progress ?? -1) - (a.progress ?? -1) || collator.compare(a.title, b.title),
}

export function filterAndSort(items: LibraryItem[], q: LibraryQuery): LibraryItem[] {
  const needle = fold(q.text.trim())
  return items
    .filter((it) => {
      if (q.favoritesOnly && !it.favorite) return false
      if (q.category && !it.categories.includes(q.category)) return false
      if (needle && !fold(`${it.title} ${it.author} ${it.filename}`).includes(needle)) return false
      return true
    })
    .sort(compareBy[q.sort])
}

/** Categorías presentes, ordenadas alfabéticamente. */
export function categoriesOf(items: LibraryItem[]): string[] {
  return [...new Set(items.flatMap((i) => i.categories))].sort(collator.compare)
}

/**
 * Fila "Seguir leyendo": abiertos alguna vez, más recientes primero. Incluye los terminados
 * (100 %): un libro recién acabado no debe desaparecer de la fila. Sin tope propio: muestra todos
 * los recientes que la app recuerda (`MAX_RECENT`); la fila se desplaza en horizontal.
 */
export function continueReading(items: LibraryItem[], max = Infinity): LibraryItem[] {
  return items
    .filter((i) => i.lastOpened != null)
    .sort(compareBy.recientes)
    .slice(0, max)
}
