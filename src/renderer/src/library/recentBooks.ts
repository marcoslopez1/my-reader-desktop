import { readJSON, writeJSON } from '../lib/storage'

/** Libro abierto recientemente en este equipo (se guarda en `localStorage`). */
export interface RecentBook {
  /** Clave del libro: nombre de fichero en minúsculas (`bookKeyOf`). */
  key: string
  filename: string
  title: string
  author: string
  /** Ruta en Dropbox, o `null` si se abrió desde disco. */
  dropboxPath: string | null
  /** Ruta en disco si se abrió con "Abrir fichero local…" (para buscar su `.po` de Moon+). */
  localPath?: string | null
  /** ms desde epoch. */
  lastOpened: number
  /** Progreso 0–100. */
  progress: number
  /** Última posición (CFI de foliate-js). */
  cfi?: string
  /** Cuándo cambió por última vez la posición en este PC (ms desde epoch). */
  positionAt?: number
  /** Portada reducida como `data:` URL. */
  cover?: string
  favorite?: boolean
}

const KEY = 'recent-books'
export const MAX_RECENT = 50

export function loadRecent(): RecentBook[] {
  const raw = readJSON<unknown>(KEY, [])
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (r): r is RecentBook =>
      !!r && typeof r === 'object' && typeof (r as RecentBook).key === 'string' && typeof (r as RecentBook).filename === 'string',
  )
}

export function saveRecent(list: RecentBook[]): void {
  writeJSON(KEY, list.slice(0, MAX_RECENT))
}

/** Inserta o actualiza un libro y lo pone el primero. Función pura. */
export function upsertRecent(list: RecentBook[], entry: Partial<RecentBook> & Pick<RecentBook, 'key'>): RecentBook[] {
  const old = list.find((r) => r.key === entry.key)
  const merged: RecentBook = {
    filename: entry.key,
    title: '',
    author: '',
    dropboxPath: null,
    lastOpened: Date.now(),
    progress: 0,
    ...old,
    ...Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined)),
  } as RecentBook
  return [merged, ...list.filter((r) => r.key !== entry.key)].slice(0, MAX_RECENT)
}

/** Actualiza campos sin cambiar el orden. Función pura. */
export function patchRecent(list: RecentBook[], key: string, patch: Partial<RecentBook>): RecentBook[] {
  return list.map((r) => (r.key === key ? { ...r, ...patch } : r))
}

export function removeRecent(list: RecentBook[], key: string): RecentBook[] {
  return list.filter((r) => r.key !== key)
}
