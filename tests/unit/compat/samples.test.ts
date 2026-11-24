/**
 * Pruebas de compatibilidad con ficheros REALES de Moon+ en `samples/` (git-ignorado).
 *
 * Esos ficheros son datos privados del usuario. Reglas de este fichero:
 * - Nada de snapshots ni de `toBe(texto)`: si fallara, Vitest imprimiría el contenido en la
 *   consola. Se comparan booleanos y, como diagnóstico, solo el desplazamiento del primer byte
 *   distinto y contadores.
 * - Los nombres de los tests no incluyen nombres de libros (se numeran).
 * - Se omiten si `samples/` no existe.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { unzlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  cacheFileName,
  parseAn,
  parseAnText,
  parseBooksId,
  parseBooksSync,
  parsePo,
  serializeAn,
  serializeAnText,
  serializeBooksSync,
  serializePo,
} from '../../../src/core/moonplus'
import { mergeAnnotations } from '../../../src/core/sync'

const SAMPLES = resolve(__dirname, '../../../samples')
const hasSamples = existsSync(SAMPLES)
const files = hasSamples ? readdirSync(SAMPLES) : []
const read = (name: string): Uint8Array => new Uint8Array(readFileSync(resolve(SAMPLES, name)))
const inflate = (b: Uint8Array): string => new TextDecoder('utf-8', { ignoreBOM: true }).decode(unzlibSync(b))

/** Primer índice en que difieren dos textos (-1 si son iguales). No revela contenido. */
function firstDiff(a: string, b: string): number {
  if (a === b) return -1
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return i
}

const poFiles = files.filter((f) => f.endsWith('.po'))
const anFiles = files.filter((f) => f.endsWith('.an'))

describe.skipIf(!hasSamples)('compatibilidad con samples/ (datos reales, no se suben)', () => {
  it.skipIf(!files.includes('books.id'))('books.id es un número', () => {
    expect(() => parseBooksId(new TextDecoder().decode(read('books.id')))).not.toThrow()
  })

  poFiles.forEach((name, n) => {
    it(`.po #${n + 1}: parse y round-trip exacto`, () => {
      const text = new TextDecoder().decode(read(name))
      const pos = parsePo(text)
      expect(Number.isFinite(pos.percent)).toBe(true)
      expect(serializePo(pos) === text.trim()).toBe(true)
      // El porcentaje real se escribe con un decimal.
      expect(/^\d+\.\d%$/.test(text.trim().split(':').pop()!)).toBe(true)
    })
  })

  anFiles.forEach((name, n) => {
    describe(`.an #${n + 1}`, () => {
      const bytes = read(name)
      const text = hasSamples ? inflate(bytes) : ''

      it('cabecera zlib 78 9C y se lee sin errores', () => {
        expect([bytes[0], bytes[1]]).toEqual([0x78, 0x9c])
        expect(() => parseAn(bytes)).not.toThrow()
      })

      it('round-trip byte a byte del texto descomprimido', () => {
        const file = parseAn(bytes)
        expect(firstDiff(serializeAnText(file), text)).toBe(-1)
        expect(firstDiff(inflate(serializeAn(file)), text)).toBe(-1)
      })

      it('número de registros = número de líneas "#" tras los ajustes', () => {
        const file = parseAnText(text)
        const markers = text.split('\n').filter((l) => l === '#').length
        expect(file.records.length).toBe(markers)
        expect(file.records.length).toBeGreaterThan(0)
      })

      it('estructura esperada: 16 líneas por registro, LF, salto final y números canónicos', () => {
        const file = parseAnText(text)
        expect(file.eol).toBe('\n')
        expect(file.finalNewline).toBe(true)
        expect(file.trailingMarker).toBeUndefined()
        for (const r of file.records) {
          expect(r.flags.length).toBe(3)
          expect(r.rawNumeric).toBeUndefined()
          expect(r.text.includes('\n')).toBe(false)
        }
      })

      it('el nombre del fichero es el de cacheFileName (minúsculas)', () => {
        expect(cacheFileName(name.slice(0, -'.an'.length), 'an') === name).toBe(true)
      })

      it('fusionar sin cambios deja el fichero idéntico', () => {
        const file = parseAn(bytes)
        const { merged, conflicts } = mergeAnnotations(file.records, file.records, file.records)
        expect(conflicts.length).toBe(0)
        expect(firstDiff(serializeAnText({ ...file, records: merged }), text)).toBe(-1)
      })
    })
  })

  it.skipIf(!files.includes('books.sync'))('books.sync: se lee y el JSON se reescribe byte a byte', () => {
    const bytes = read('books.sync')
    expect([bytes[0], bytes[1]]).toEqual([0x78, 0x9c])
    const text = inflate(bytes)
    const entries = parseBooksSync(bytes)
    expect(entries.length).toBeGreaterThan(0)
    expect(firstDiff(inflate(serializeBooksSync(entries)), text)).toBe(-1)
    // No hay claves desconocidas en los datos actuales.
    expect(entries.every((e) => Object.keys(e.extra).length === 0)).toBe(true)
  })
})
