/**
 * Genera backups `.mrpro` de Moon+ inventados para los tests: un ZIP con `_names.list`, algunos
 * `n.tag` de relleno y `mrbooks.db` (SQLite con la tabla `notes` real).
 */
import { randomUUID } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { strToU8, zipSync } from 'fflate'

export interface FakeNote {
  id: number
  file: string
  title?: string
  chapter?: number
  offset?: number
  text: string
  note?: string
  bookmark?: string
  time?: number
}

const NOTES_SQL =
  'CREATE TABLE notes (_id integer primary key autoincrement, book text, filename text, lowerFilename text, lastChapter NUMERIC, lastSplitIndex NUMERIC, lastPosition NUMERIC, highlightLength NUMERIC, highlightColor NUMERIC, time NUMERIC, bookmark text, note text, original text, underline NUMERIC, strikethrough NUMERIC, bak text)'

export async function mrbooksDb(notes: FakeNote[]): Promise<Uint8Array> {
  const path = join(tmpdir(), `myreader-test-${randomUUID()}.db`)
  const db = new DatabaseSync(path)
  db.exec(NOTES_SQL)
  db.exec('CREATE TABLE books (_id integer primary key autoincrement, book text, filename text)')
  const ins = db.prepare(
    'INSERT INTO notes (_id, book, filename, lowerFilename, lastChapter, lastSplitIndex, lastPosition, highlightLength, highlightColor, time, bookmark, note, original, underline, strikethrough, bak) VALUES (?, ?, ?, ?, ?, 0, ?, ?, -28160, ?, ?, ?, ?, 0, 0, \'\')',
  )
  for (const n of notes) {
    const full = `/sdcard/Books/MoonReader/Cloud/${n.file}`
    ins.run(n.id, n.title ?? n.file, full, full.toLowerCase(), n.chapter ?? 0, n.offset ?? n.id * 10, n.text.replace(/<BR>/g, ' ').length, n.time ?? 1_700_000_000_000 + n.id, n.bookmark ?? '', n.note ?? '', n.text)
  }
  db.close()
  try {
    return new Uint8Array(await readFile(path))
  } finally {
    await rm(path, { force: true })
  }
}

/** ZIP `.mrpro`: la base de datos va en la posición `dbIndex` de `_names.list`. */
export async function mrproBytes(notes: FakeNote[], dbIndex = 3): Promise<Uint8Array> {
  const root = 'com.flyersoft.moonreaderp'
  const names: string[] = []
  const files: Record<string, Uint8Array> = {}
  for (let i = 1; i <= dbIndex + 1; i++) {
    const name = i === dbIndex ? `${root}/databases/mrbooks.db` : `${root}/shared_prefs/prefs${i}.xml`
    names.push(name)
    files[`${root}/${i}.tag`] = i === dbIndex ? await mrbooksDb(notes) : strToU8(`<map>${i}</map>`)
  }
  files[`${root}/_names.list`] = strToU8(names.join('\n'))
  return zipSync(files)
}
