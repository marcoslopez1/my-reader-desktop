import fc from 'fast-check'
import { unzlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fixtureText, moonBytes } from '../../../tests/unit/helpers/moonFixtures'
import {
  BOOKS_SYNC_KEYS,
  emptyBooksSyncEntry,
  gsonQuote,
  gsonStringify,
  parseBooksSync,
  parseBooksSyncText,
  serializeBooksSync,
  serializeBooksSyncText,
} from './booksSync'
import { MoonFormatError } from './errors'

const inflateText = (b: Uint8Array): string => new TextDecoder().decode(unzlibSync(b))

describe('books.sync con el fixture inventado', () => {
  const text = fixtureText('books.sync')
  const entries = parseBooksSync(moonBytes(text))

  it('lee las entradas y sus campos', () => {
    expect(entries).toHaveLength(3)
    expect(entries[0]!.bookName).toBe('La huerta del molino')
    expect(entries[0]!.category).toBe('Novela\nCampo\n')
    expect(entries[0]!.description).toContain("O'Neill")
    expect(entries[0]!.description).toContain('<b>marcas</b>')
    expect(entries[1]!.author).toBe('Ana Ruiz & Luis Gil')
    expect(entries[1]!.favorite).toBe('1')
    expect(entries[0]!.extra).toEqual({})
  })

  it('las claves desconocidas van a extra', () => {
    expect(entries[2]!.extra).toEqual({ nuevaClave: { x: 1, y: [true, null] } })
  })

  it('round-trip exacto del JSON descomprimido (orden de claves y escapado de Gson)', () => {
    expect(inflateText(serializeBooksSync(entries))).toBe(text)
  })

  it('cabecera zlib 78 9C', () => {
    const out = serializeBooksSync(entries)
    expect([out[0], out[1]]).toEqual([0x78, 0x9c])
  })

  it('modificar un campo solo cambia ese campo', () => {
    const copy = parseBooksSyncText(text)
    copy[1]!.favorite = ''
    expect(serializeBooksSyncText(copy)).toBe(text.replace('"favorite":"1"', '"favorite":""'))
  })
})

describe('gsonQuote (escapado como Gson htmlSafe)', () => {
  it.each([
    ['simple', '"simple"'],
    ["O'Neill", '"O\\u0027Neill"'],
    ['<a href="x">&</a>', '"\\u003ca href\\u003d\\"x\\"\\u003e\\u0026\\u003c/a\\u003e"'],
    ['línea\nsegunda\ttab\r', '"línea\\nsegunda\\ttab\\r"'],
    ['barra \\ y / normal', '"barra \\\\ y / normal"'],
    ['\u0001\u001f\b\f', '"\\u0001\\u001f\\b\\f"'],
    ['\u2028\u2029', '"\\u2028\\u2029"'],
    ['ñ 😀 \u200b', '"ñ 😀 \u200b"'],
  ])('%j', (input, expected) => {
    expect(gsonQuote(input)).toBe(expected)
  })

  it('JSON.parse(gsonQuote(s)) === s', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary' }), (s) => JSON.parse(gsonQuote(s)) === s))
  })
})

describe('books.sync: orden de claves', () => {
  it('entrada nueva: orden alfabético (el de Moon+)', () => {
    const e = { ...emptyBooksSyncEntry(), bookName: 'X', extra: { zeta: 1, beta: 'b' } }
    const keys = Object.keys(JSON.parse(serializeBooksSyncText([e]))[0])
    expect(keys).toEqual([...BOOKS_SYNC_KEYS, 'beta', 'zeta'].sort())
  })

  it('conserva un orden original no alfabético', () => {
    const t = '[{"rate":"","zeta":1,"addTime":"1","bookName":"b"}]'
    expect(serializeBooksSyncText(parseBooksSyncText(t))).toBe(t)
  })

  it('campos conocidos ausentes: no se añaden salvo que tengan valor', () => {
    const t = '[{"bookName":"b"}]'
    const [e] = parseBooksSyncText(t)
    expect(serializeBooksSyncText([e!])).toBe(t)
    e!.favorite = '1'
    expect(serializeBooksSyncText([e!])).toBe('[{"bookName":"b","favorite":"1"}]')
  })

  it('campo conocido con tipo inesperado se conserva vía extra', () => {
    const t = '[{"addTime":1509796000000,"bookName":"b","groupBooks":null}]'
    const [e] = parseBooksSyncText(t)
    expect(e!.addTime).toBe('')
    expect(e!.extra).toEqual({ addTime: 1509796000000, groupBooks: null })
    expect(serializeBooksSyncText([e!])).toBe(t)
    e!.addTime = '5'
    expect(serializeBooksSyncText([e!])).toBe('[{"addTime":"5","bookName":"b","groupBooks":null}]')
  })

  it('groupBooks con contenido', () => {
    const t = '[{"groupBooks":["a.epub",{"f":"b.epub"}],"groupName":"Saga"}]'
    const [e] = parseBooksSyncText(t)
    expect(e!.groupBooks).toEqual(['a.epub', { f: 'b.epub' }])
    expect(serializeBooksSyncText([e!])).toBe(t)
  })

  it('una clave "__proto__" no altera el prototipo y se conserva', () => {
    const t = '[{"__proto__":{"x":1},"bookName":"b"}]'
    const [e] = parseBooksSyncText(t)
    expect(Object.getPrototypeOf(e!.extra)).toBe(Object.prototype)
    expect(serializeBooksSyncText([e!])).toBe(t)
  })

  it('array vacío', () => {
    expect(serializeBooksSyncText(parseBooksSyncText('[]'))).toBe('[]')
  })
})

describe('books.sync: errores', () => {
  it.each([['no es json'], ['{}'], ['[1]'], ['[null]'], ['[[]]']])('%j', (t) => {
    expect(() => parseBooksSyncText(t)).toThrow(MoonFormatError)
  })

  it('bytes que no son zlib', () => {
    expect(() => parseBooksSync(new TextEncoder().encode('[]'))).toThrow(MoonFormatError)
  })
})

describe('round-trip books.sync (propiedades)', () => {
  const str = fc.string({ unit: 'grapheme', maxLength: 20 })
  const entryJson = fc.record(
    {
      addTime: fc.nat().map(String),
      author: str,
      bookName: str,
      category: fc.array(str, { maxLength: 3 }).map((a) => a.map((s) => s + '\n').join('')),
      description: str,
      deviceId: fc.nat().map(String),
      downloadUrl: str,
      favorite: fc.constantFrom('', '1'),
      filename: str,
      groupBooks: fc.array(str, { maxLength: 2 }),
      groupName: str,
      rate: fc.constantFrom('', '0', '5'),
      otraClave: fc.oneof(str, fc.integer(), fc.boolean(), fc.constant(null)),
    },
    { requiredKeys: ['bookName', 'filename'] },
  )

  it('texto con escapado de Gson: serialize(parse(t)) === t', () => {
    fc.assert(
      fc.property(fc.array(entryJson, { maxLength: 4 }), (arr) => {
        // Construye el texto con el mismo formato que Moon+ (claves en orden alfabético).
        const t =
          '[' +
          arr
            .map((o) => {
              const keys = Object.keys(o).sort()
              return '{' + keys.map((k) => gsonQuote(k) + ':' + gsonStringify((o as Record<string, unknown>)[k])).join(',') + '}'
            })
            .join(',') +
          ']'
        expect(serializeBooksSyncText(parseBooksSyncText(t))).toBe(t)
      }),
    )
  })
})
