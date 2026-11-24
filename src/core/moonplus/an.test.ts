import fc from 'fast-check'
import { unzlibSync, zlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { anFileArb, lineArb } from '../../../tests/unit/helpers/arbitraries'
import { fixtureText, moonBytes } from '../../../tests/unit/helpers/moonFixtures'
import {
  decodeMoonText,
  emptyAnFile,
  encodeMoonText,
  parseAn,
  parseAnText,
  serializeAn,
  serializeAnText,
} from './an'
import { MoonFormatError } from './errors'
import type { AnFile, AnRecord } from './types'

const inflateText = (b: Uint8Array): string => new TextDecoder('utf-8', { ignoreBOM: true }).decode(unzlibSync(b))

function record(over: Partial<AnRecord> = {}): AnRecord {
  return {
    id: '1',
    bookTitle: 'Libro de prueba',
    devicePath: '/sdcard/Books/Libro.epub',
    devicePathLower: '/sdcard/books/libro.epub',
    chapter: 1,
    subChapter: 0,
    offset: 10,
    length: 5,
    color: -28160,
    createdAt: 1700000000000,
    bookmarkField: '',
    note: '',
    text: 'hola',
    flags: ['0', '0', '0'],
    ...over,
  }
}

function recordText(r: AnRecord): string {
  return [
    r.id, r.bookTitle, r.devicePath, r.devicePathLower, r.chapter, r.subChapter, r.offset, r.length,
    r.color, r.createdAt, r.bookmarkField, r.note, r.text, ...r.flags,
  ].join('\n')
}

describe('parseAn con el fixture inventado', () => {
  const text = fixtureText('an')
  const file = parseAn(moonBytes(text))

  it('lee cabecera, ajustes y registros', () => {
    expect(file.header).toBe('54321')
    expect(file.settings).toEqual(['indent:false', 'trim:false'])
    expect(file.records).toHaveLength(4)
    expect(file.eol).toBe('\n')
    expect(file.finalNewline).toBe(true)
  })

  it('lee los campos del primer registro', () => {
    expect(file.records[0]).toEqual({
      id: '101',
      bookTitle: 'La huerta del molino',
      devicePath: '/sdcard/Books/MoonReader/Cloud/La huerta del molino - Tomás Herrera Vidal.epub',
      devicePathLower: '/sdcard/books/moonreader/cloud/la huerta del molino - tomás herrera vidal.epub',
      chapter: 2,
      subChapter: 0,
      offset: 120,
      length: 63,
      color: -28160,
      createdAt: 1700000100000,
      bookmarkField: '',
      note: '',
      text: 'Al amanecer, el molinero abría las compuertas y el agua cantaba.',
      flags: ['0', '0', '0'],
    })
  })

  it('conserva <BR>, colores negativos, notas y un texto que es literalmente "#"', () => {
    expect(file.records[1]!.text).toContain('<BR>')
    expect(file.records[1]!.color).toBe(-16711936)
    expect(file.records[2]!.note).toMatch(/^Nota inventada/)
    expect(file.records[3]!.text).toBe('#')
    expect(file.records[3]!.flags).toEqual(['0', '0', '0'])
  })

  it('round-trip exacto del texto descomprimido', () => {
    expect(inflateText(serializeAn(file))).toBe(text)
    expect(serializeAnText(parseAnText(text))).toBe(text)
  })

  it('serializeAn usa cabecera zlib 78 9C', () => {
    const out = serializeAn(file)
    expect(out[0]).toBe(0x78)
    expect(out[1]).toBe(0x9c)
  })
})

describe('parseAnText: casos límite', () => {
  const head = '176999\nindent:false\ntrim:false\n#\n'

  it('fichero solo con cabecera y #', () => {
    const f = parseAnText(head)
    expect(f.records).toEqual([])
    expect(serializeAnText(f)).toBe(head)
  })

  it('fichero solo con cabecera, sin # ni salto final', () => {
    const t = '176999\nindent:false'
    const f = parseAnText(t)
    expect(f.missingRecordMarker).toBe(true)
    expect(f.finalNewline).toBe(false)
    expect(f.settings).toEqual(['indent:false'])
    expect(serializeAnText(f)).toBe(t)
  })

  it('solo una línea de cabecera', () => {
    expect(serializeAnText(parseAnText('7'))).toBe('7')
    expect(serializeAnText(parseAnText('7\n'))).toBe('7\n')
  })

  it('CRLF: detecta el fin de línea y lo conserva', () => {
    const t = (head + recordText(record()) + '\n').replace(/\n/g, '\r\n')
    const f = parseAnText(t)
    expect(f.eol).toBe('\r\n')
    expect(f.records[0]!.text).toBe('hola')
    expect(serializeAnText(f)).toBe(t)
  })

  it('fines de línea mezclados: se tratan como LF y el \\r se conserva en el contenido', () => {
    const t = head + recordText(record({ text: 'con retorno\r' })) + '\n'
    const f = parseAnText(t)
    expect(f.eol).toBe('\n')
    expect(f.records[0]!.text).toBe('con retorno\r')
    expect(serializeAnText(f)).toBe(t)
  })

  it('sin salto de línea final', () => {
    const t = head + recordText(record())
    const f = parseAnText(t)
    expect(f.finalNewline).toBe(false)
    expect(serializeAnText(f)).toBe(t)
  })

  it('líneas vacías extra al final van a flags del último registro', () => {
    const t = head + recordText(record()) + '\n\n\n'
    const f = parseAnText(t)
    expect(f.records[0]!.flags).toEqual(['0', '0', '0', '', ''])
    expect(serializeAnText(f)).toBe(t)
  })

  it('# sobrante tras el último registro', () => {
    const t = head + recordText(record()) + '\n#\n'
    const f = parseAnText(t)
    expect(f.records).toHaveLength(1)
    expect(f.trailingMarker).toBe(true)
    expect(serializeAnText(f)).toBe(t)
  })

  it('registros con más o menos flags', () => {
    const t = head + recordText(record({ flags: ['0', '0', '0', 'extra'] })) + '\n#\n' + recordText(record({ id: '2', flags: [] })) + '\n'
    const f = parseAnText(t)
    expect(f.records[0]!.flags).toEqual(['0', '0', '0', 'extra'])
    expect(f.records[1]!.flags).toEqual([])
    expect(serializeAnText(f)).toBe(t)
  })

  it('nota y texto que son "#" no rompen el registro', () => {
    const t = head + recordText(record({ note: '#', text: '#' })) + '\n#\n' + recordText(record({ id: '2' })) + '\n'
    const f = parseAnText(t)
    expect(f.records).toHaveLength(2)
    expect(f.records[0]!.note).toBe('#')
    expect(f.records[1]!.id).toBe('2')
  })

  it('unicode (acentos, emoji, CJK) y BOM', () => {
    const t = '\uFEFF' + head + recordText(record({ text: 'Ñandú 🦤 漢字 — «sí»', bookTitle: 'Título' })) + '\n'
    const f = parseAn(moonBytes(t))
    expect(f.header).toBe('\uFEFF176999')
    expect(f.records[0]!.text).toBe('Ñandú 🦤 漢字 — «sí»')
    expect(inflateText(serializeAn(f))).toBe(t)
  })

  it('offsets enormes y números no canónicos se conservan', () => {
    const t = head + recordText(record()).replace('\n10\n5\n', '\n99999999999999999999\n007\n') + '\n'
    const f = parseAnText(t)
    expect(f.records[0]!.rawNumeric).toEqual({ offset: '99999999999999999999', length: '007' })
    expect(f.records[0]!.length).toBe(7)
    expect(serializeAnText(f)).toBe(t)
  })

  it('campos numéricos vacíos o no numéricos valen NaN y se conservan', () => {
    const t = head + recordText(record()).replace('\n1700000000000\n', '\n\n').replace('\n-28160\n', '\nrojo\n') + '\n'
    const f = parseAnText(t)
    expect(f.records[0]!.createdAt).toBeNaN()
    expect(f.records[0]!.color).toBeNaN()
    expect(serializeAnText(f)).toBe(t)
  })

  it('si cambia un campo numérico con rawNumeric, se escribe el valor nuevo', () => {
    const t = head + recordText(record()).replace('\n5\n', '\n007\n') + '\n'
    const f = parseAnText(t)
    f.records[0]!.length = 8
    expect(serializeAnText(f)).toBe(head + recordText(record({ length: 8 })) + '\n')
  })

  it('offset máximo seguro', () => {
    const t = head + recordText(record({ offset: Number.MAX_SAFE_INTEGER })) + '\n'
    const f = parseAnText(t)
    expect(f.records[0]!.offset).toBe(Number.MAX_SAFE_INTEGER)
    expect(f.records[0]!.rawNumeric).toBeUndefined()
  })
})

describe('parseAn: errores', () => {
  it('texto vacío', () => {
    expect(() => parseAnText('')).toThrow(MoonFormatError)
  })

  it('registro incompleto', () => {
    const t = '1\n#\n1\n2\n3\n'
    expect(() => parseAnText(t)).toThrow(/registro incompleto/)
  })

  it('bytes que no son zlib', () => {
    expect(() => parseAn(new TextEncoder().encode('176999\n#\n'))).toThrow(MoonFormatError)
    expect(() => parseAn(new Uint8Array())).toThrow(MoonFormatError)
  })

  it('zlib truncado', () => {
    const z = zlibSync(new TextEncoder().encode('176999\nindent:false\n#\n'.repeat(50)))
    expect(() => parseAn(z.subarray(0, z.length - 10))).toThrow(MoonFormatError)
  })

  it('UTF-8 no válido', () => {
    expect(() => parseAn(zlibSync(new Uint8Array([0x31, 0x0a, 0xff, 0xfe])))).toThrow(/UTF-8/)
  })
})

describe('serializeAn: validación', () => {
  const file = (r: AnRecord): AnFile => ({ ...emptyAnFile('1'), records: [r] })

  it('rechaza saltos de línea dentro de campos', () => {
    expect(() => serializeAnText(file(record({ note: 'a\nb' })))).toThrow(MoonFormatError)
    expect(() => serializeAnText(file(record({ text: 'a\nb' })))).toThrow(MoonFormatError)
  })

  it('rechaza flags "#" y campos numéricos no enteros', () => {
    expect(() => serializeAnText(file(record({ flags: ['#'] })))).toThrow(MoonFormatError)
    expect(() => serializeAnText(file(record({ offset: 1.5 })))).toThrow(MoonFormatError)
    expect(() => serializeAnText(file(record({ offset: Number.NaN })))).toThrow(MoonFormatError)
  })

  it('fichero nuevo: LF, salto final y # aunque no haya registros', () => {
    expect(serializeAnText(emptyAnFile('9'))).toBe('9\nindent:false\ntrim:false\n#\n')
    expect(serializeAnText(file(record()))).toBe('1\nindent:false\ntrim:false\n#\n' + recordText(record()) + '\n')
  })

  it('missingRecordMarker se ignora si hay registros', () => {
    const f = { ...file(record()), missingRecordMarker: true }
    expect(parseAnText(serializeAnText(f)).records).toHaveLength(1)
  })
})

describe('texto de Moon+ (<BR>)', () => {
  it('decodeMoonText / encodeMoonText', () => {
    expect(decodeMoonText('uno<BR>dos<BR><BR>tres')).toBe('uno\ndos\n\ntres')
    expect(encodeMoonText('uno\r\ndos\ntres\rcuatro')).toBe('uno<BR>dos<BR>tres<BR>cuatro')
    expect(encodeMoonText(decodeMoonText('a<BR>b'))).toBe('a<BR>b')
  })
})

// ---------- Propiedades ----------

describe('round-trip .an (propiedades)', () => {
  it('parseAn(serializeAn(f)) devuelve los mismos registros', () => {
    fc.assert(
      fc.property(anFileArb, (f) => {
        // Un fichero con una sola línea vacía y sin salto final no existe (texto vacío).
        const t = serializeAnText(f)
        // Ambigüedad inevitable: sin salto final y con la última línea vacía, el texto es igual
        // que el de un fichero con salto final; parse elige lo segundo (el texto sí es idéntico).
        fc.pre(t.length > 0 && (f.finalNewline || !t.endsWith(f.eol ?? 'x')))
        const back = parseAn(serializeAn(f))
        expect(back.records).toEqual(f.records)
        expect(back.settings).toEqual(f.settings)
        expect(back.header).toBe(f.header)
        expect(serializeAnText(back)).toBe(t)
      }),
    )
  })

  it('serializeAnText(parseAnText(t)) === t para textos generados', () => {
    fc.assert(
      fc.property(anFileArb, (f) => {
        const t = serializeAnText(f)
        fc.pre(t.length > 0)
        expect(serializeAnText(parseAnText(t))).toBe(t)
      }),
    )
  })

  it('serializeAnText(parseAnText(t)) === t para textos arbitrarios que se puedan leer', () => {
    const textArb = fc
      .array(fc.oneof(lineArb, fc.constant('0'), fc.constant('-5'), fc.constant('#')), { minLength: 1, maxLength: 60 })
      .chain((lines) => fc.tuple(fc.constant(lines), fc.constantFrom('\n', '\r\n'), fc.boolean()))
      .map(([lines, eol, nl]) => lines.join(eol) + (nl ? eol : ''))
    fc.assert(
      fc.property(textArb, (t) => {
        let f: AnFile
        try {
          f = parseAnText(t)
        } catch (e) {
          expect(e).toBeInstanceOf(MoonFormatError)
          return
        }
        expect(serializeAnText(f)).toBe(t)
      }),
      { numRuns: 500 },
    )
  })
})
