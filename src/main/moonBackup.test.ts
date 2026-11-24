import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { mrbooksDb, mrproBytes } from '../../tests/helpers/mrpro'
import type { BookAnnotations, MoonAnnotation } from '../shared/api'
import { backupDevice, bookKeyFromPath, extractMrbooksDb, latestBackupPerDevice, mergeBackupBooks, readBackupNotes } from './moonBackup'

describe('extractMrbooksDb', () => {
  it('busca la base de datos por su ruta en _names.list, no por el número', async () => {
    for (const idx of [1, 4]) {
      const db = extractMrbooksDb(await mrproBytes([{ id: 1, file: 'a.epub', text: 'hola' }], idx))
      expect(new TextDecoder().decode(db.slice(0, 15))).toBe('SQLite format 3')
    }
  })

  it('lanza si no es un backup de Moon+', () => {
    expect(() => extractMrbooksDb(zipSync({ 'otra/cosa.txt': strToU8('x') }))).toThrow(/_names.list/)
    expect(() => extractMrbooksDb(strToU8('no es un zip'))).toThrow()
  })
})

describe('readBackupNotes', () => {
  it('agrupa por libro (nombre de fichero en minúsculas) y omite los marcadores', async () => {
    const db = await mrbooksDb([
      { id: 1, file: 'El Faro.epub', title: 'El faro', text: 'uno<BR>dos', note: 'mi nota' },
      { id: 2, file: 'El Faro.epub', title: 'El faro', text: 'tres' },
      { id: 3, file: 'Otro.pdf', text: 'cuatro', chapter: 5 },
      { id: 4, file: 'Otro.pdf', text: '', bookmark: 'Capítulo 2' },
    ])
    const books = await readBackupNotes(db, '2026-11-21T10:00:00Z')
    expect(books.map((b) => [b.bookKey, b.bookTitle, b.annotations.length])).toEqual([
      ['el faro.epub', 'El faro', 2],
      ['otro.pdf', 'Otro.pdf', 1],
    ])
    expect(books[0]).toMatchObject({ source: 'dropbox', origin: 'backup', serverModified: '2026-11-21T10:00:00Z' })
    expect(books[0]!.annotations[0]).toMatchObject({ id: '1', text: 'uno\ndos', note: 'mi nota', color: -28160, chapter: 0, offset: 10 })
    expect(books[1]!.annotations[0]).toMatchObject({ id: '3', chapter: 5 })
  })
})

describe('backups por dispositivo', () => {
  it('saca el dispositivo del nombre', () => {
    expect(backupDevice('2026-11-21 AUTO (SM-S921B).mrpro')).toBe('SM-S921B')
    expect(backupDevice('mi copia.mrpro')).toBe('')
    expect(bookKeyFromPath('/sdcard/Books/Mi Libro.EPUB')).toBe('mi libro.epub')
  })

  it('elige el backup más reciente de cada dispositivo', () => {
    const f = (name: string, serverModified: string) => ({ name, serverModified })
    const latest = latestBackupPerDevice([
      f('2026-11-17 AUTO (SM-X110).mrpro', '2026-11-17T00:00:00Z'),
      f('2026-11-21 AUTO (SM-S921B).mrpro', '2026-11-21T00:00:00Z'),
      f('2026-11-10 AUTO (SM-X110).mrpro', '2026-11-10T00:00:00Z'),
      f('2026-11-13 AUTO (SM-S921B).mrpro', '2026-11-13T00:00:00Z'),
      f('notas.txt', '2026-12-01T00:00:00Z'),
    ])
    expect(latest.map((x) => x.name).sort()).toEqual(['2026-11-17 AUTO (SM-X110).mrpro', '2026-11-21 AUTO (SM-S921B).mrpro'])
  })
})

describe('mergeBackupBooks', () => {
  const ann = (id: string, text: string, offset = 0): MoonAnnotation => ({ id, chapter: 1, subChapter: 0, offset, length: text.length, color: 0, createdAt: 100 + offset, text, note: '' })
  const book = (key: string, when: string, annotations: MoonAnnotation[], bookTitle = ''): BookAnnotations => ({
    source: 'dropbox',
    origin: 'backup',
    serverModified: when,
    bookKey: key,
    bookTitle,
    annotations,
  })

  it('une los dispositivos sin repetir la misma anotación aunque cambie el ID', () => {
    const tablet = [book('a.epub', '2026-11-17T00:00:00Z', [ann('1', 'uno', 1), ann('2', 'dos', 2)], 'A')]
    const movil = [book('a.epub', '2026-11-21T00:00:00Z', [ann('7', 'uno', 1), ann('2', 'tres', 3)]), book('b.epub', '2026-11-21T00:00:00Z', [ann('9', 'x')])]
    const merged = mergeBackupBooks([tablet, movil])
    const a = merged.find((b) => b.bookKey === 'a.epub')!
    expect(a.annotations.map((x) => [x.id, x.text])).toEqual([
      ['1', 'uno'],
      ['2', 'dos'],
      ['2~2', 'tres'],
    ])
    expect(a.bookTitle).toBe('A')
    expect(a.serverModified).toBe('2026-11-21T00:00:00Z')
    expect(merged.map((b) => b.bookKey)).toEqual(['a.epub', 'b.epub'])
  })
})
