/**
 * Lectura de los backups `.mrpro` de Moon+ (`/Apps/Books/.Moon+/Backup/`): un ZIP con la base de
 * datos SQLite `mrbooks.db`, cuya tabla `notes` tiene **todas** las anotaciones del dispositivo,
 * también las de libros que no tienen `.an` en `Cache/`. Formato: docs/moonplus-sync-format.md.
 * Solo lectura.
 */
import { randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { unzipSync } from 'fflate'
import { decodeMoonText } from '@core/moonplus'
import type { BookAnnotations, MoonAnnotation } from '../shared/api'

const ROOT = 'com.flyersoft.moonreaderp/'
const NAMES_LIST = `${ROOT}_names.list`
export const MRBOOKS_DB = `${ROOT}databases/mrbooks.db`

/** Saca `mrbooks.db` de un `.mrpro`. Lanza si no es un ZIP de Moon+ o no trae la base de datos. */
export function extractMrbooksDb(zip: Uint8Array): Uint8Array {
  const names = unzipSync(zip, { filter: (f) => f.name === NAMES_LIST })[NAMES_LIST]
  if (!names) throw new Error('El backup no tiene _names.list')
  // La línea n de `_names.list` es la ruta original de `n.tag` (la numeración cambia entre backups).
  const lines = new TextDecoder('utf-8').decode(names).split(/\r?\n/)
  const n = lines.indexOf(MRBOOKS_DB) + 1
  if (n === 0) throw new Error('El backup no tiene mrbooks.db')
  const tag = `${ROOT}${n}.tag`
  const db = unzipSync(zip, { filter: (f) => f.name === tag })[tag]
  if (!db) throw new Error(`El backup no tiene ${tag}`)
  return db
}

/** Dispositivo de un backup: `2026-11-21 AUTO (SM-S921B).mrpro` → `SM-S921B` (`''` si no se sabe). */
export function backupDevice(filename: string): string {
  return /\(([^()]+)\)\.mrpro$/i.exec(filename)?.[1]?.trim() ?? ''
}

export function isBackupFile(name: string): boolean {
  return name.toLowerCase().endsWith('.mrpro')
}

/** El backup más reciente de cada dispositivo. */
export function latestBackupPerDevice<T extends { name: string; serverModified: string }>(files: readonly T[]): T[] {
  const best = new Map<string, T>()
  for (const f of files) {
    if (!isBackupFile(f.name)) continue
    const device = backupDevice(f.name).toLowerCase()
    const prev = best.get(device)
    if (!prev || Date.parse(f.serverModified) > Date.parse(prev.serverModified)) best.set(device, f)
  }
  return [...best.values()]
}

interface NoteRow {
  _id: number | string | null
  book: string | null
  filename: string | null
  lowerFilename: string | null
  lastChapter: number | string | null
  lastSplitIndex: number | string | null
  lastPosition: number | string | null
  highlightLength: number | string | null
  highlightColor: number | string | null
  time: number | string | null
  note: string | null
  original: string | null
}

const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)

/** Nombre de fichero (sin carpeta) en minúsculas: la misma clave que el nombre del `.an`. */
export function bookKeyFromPath(path: string): string {
  return (path.split(/[\\/]/).pop() ?? '').toLowerCase()
}

/** Lee la tabla `notes` de `mrbooks.db`: subrayados por libro (los marcadores, sin texto, se omiten). */
export async function readBackupNotes(dbBytes: Uint8Array, serverModified: string): Promise<BookAnnotations[]> {
  // node:sqlite solo abre ficheros (deserialize no existe en todas las versiones de Node).
  const path = join(tmpdir(), `myreader-mrbooks-${randomUUID()}.db`)
  await writeFile(path, dbBytes)
  let rows: NoteRow[]
  try {
    const db = new DatabaseSync(path, { readOnly: true })
    try {
      rows = db
        .prepare(
          'SELECT _id, book, filename, lowerFilename, lastChapter, lastSplitIndex, lastPosition, highlightLength, highlightColor, time, note, original FROM notes ORDER BY _id',
        )
        .all() as unknown as NoteRow[]
    } finally {
      db.close()
    }
  } finally {
    await rm(path, { force: true }).catch(() => {})
  }

  const books = new Map<string, BookAnnotations>()
  for (const r of rows) {
    const bookKey = bookKeyFromPath(r.lowerFilename || r.filename || '')
    const text = decodeMoonText(r.original ?? '')
    if (!bookKey || !text.trim()) continue
    const chapter = num(r.lastChapter)
    const subChapter = num(r.lastSplitIndex)
    const offset = num(r.lastPosition)
    const length = num(r.highlightLength)
    if (![chapter, subChapter, offset, length].every((n) => Number.isFinite(n) && n >= 0)) continue
    const color = num(r.highlightColor)
    const createdAt = num(r.time)
    const a: MoonAnnotation = {
      id: String(r._id ?? ''),
      chapter,
      subChapter,
      offset,
      length,
      color: Number.isFinite(color) ? color : -28160,
      createdAt: Number.isFinite(createdAt) ? createdAt : 0,
      text,
      note: decodeMoonText(r.note ?? ''),
    }
    let b = books.get(bookKey)
    if (!b) {
      b = { source: 'dropbox', origin: 'backup', serverModified, annotations: [], bookKey, bookTitle: '' }
      books.set(bookKey, b)
    }
    if (!b.bookTitle && r.book?.trim()) b.bookTitle = r.book.trim()
    b.annotations.push(a)
  }
  return [...books.values()]
}

/** Firma para reconocer la misma anotación en dos dispositivos (el `_id` no sirve: cambia entre ellos). */
const signature = (a: MoonAnnotation) => [a.chapter, a.subChapter, a.offset, a.length, a.createdAt, a.text].join('\u0000')

/**
 * Junta los libros de varios backups (uno por dispositivo) sin repetir anotaciones. Si dos
 * anotaciones distintas tienen el mismo ID, la segunda recibe un sufijo para que sigan siendo únicos.
 */
export function mergeBackupBooks(backups: readonly (readonly BookAnnotations[])[]): BookAnnotations[] {
  const out = new Map<string, { book: BookAnnotations; sigs: Set<string>; ids: Set<string> }>()
  for (const books of backups) {
    for (const b of books) {
      let acc = out.get(b.bookKey)
      if (!acc) {
        acc = { book: { ...b, annotations: [] }, sigs: new Set(), ids: new Set() }
        out.set(b.bookKey, acc)
      } else {
        if (Date.parse(b.serverModified) > Date.parse(acc.book.serverModified)) acc.book.serverModified = b.serverModified
        if (!acc.book.bookTitle) acc.book.bookTitle = b.bookTitle
      }
      for (const a of b.annotations) {
        const sig = signature(a)
        if (acc.sigs.has(sig)) continue
        acc.sigs.add(sig)
        let id = a.id
        for (let n = 2; acc.ids.has(id); n++) id = `${a.id}~${n}`
        acc.ids.add(id)
        acc.book.annotations.push(id === a.id ? a : { ...a, id })
      }
    }
  }
  return [...out.values()].map((x) => x.book)
}
