import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { MoonFormatError } from './errors'
import { formatPercent, parsePo, serializePo } from './po'
import type { MoonPosition } from './types'

describe('parsePo', () => {
  it('lee el ejemplo documentado', () => {
    expect(parsePo('1700000000001*3@0#78323:47.6%')).toEqual({
      deviceId: '1700000000001',
      chapter: 3,
      subChapter: 0,
      offset: 78323,
      percent: 47.6,
      percentText: '47.6',
    })
  })

  it('ignora espacios y saltos de línea alrededor (LF y CRLF)', () => {
    expect(parsePo('  1*1@2#3:4.5%\r\n').offset).toBe(3)
    expect(parsePo('1*1@2#3:4.5%\n').percent).toBe(4.5)
  })

  it('acepta porcentajes enteros, 0, 100 y con coma decimal', () => {
    expect(parsePo('1*0@0#0:0%').percent).toBe(0)
    expect(parsePo('1*0@0#0:100.0%').percent).toBe(100)
    expect(parsePo('1*0@0#0:50%').percent).toBe(50)
    expect(parsePo('1*0@0#0:47,6%').percent).toBe(47.6)
  })

  it('acepta offsets enormes dentro del rango seguro', () => {
    expect(parsePo(`1*0@0#${Number.MAX_SAFE_INTEGER}:1.0%`).offset).toBe(Number.MAX_SAFE_INTEGER)
  })

  it.each([
    [''],
    ['basura'],
    ['1700000000001*3@0#78323:47.6'],
    ['1700000000001*3@0#78323'],
    ['*3@0#78323:47.6%'],
    ['1*a@0#1:1.0%'],
    ['1*-1@0#1:1.0%'],
    ['1*01@0#1:1.0%'],
    ['1*1@0#1:%'],
    ['1*1@0#1:1.0%%'],
    ['1*1@0#99999999999999999999:1.0%'],
    ['1*1@0#1:1.0%\nsegunda línea'],
  ])('lanza MoonFormatError con %j', (input) => {
    expect(() => parsePo(input)).toThrow(MoonFormatError)
  })

  it('el error no incluye el contenido del fichero', () => {
    try {
      parsePo('secreto-del-usuario')
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(MoonFormatError)
      expect((e as Error).message).not.toContain('secreto')
      expect((e as MoonFormatError).file).toBe('po')
    }
  })
})

describe('serializePo', () => {
  const base: MoonPosition = { deviceId: '1', chapter: 3, subChapter: 0, offset: 78323, percent: 47.6 }

  it('escribe una sola línea sin salto final', () => {
    expect(serializePo(base)).toBe('1*3@0#78323:47.6%')
  })

  it('formatea el porcentaje con un decimal (suposición para 0, 100 y enteros)', () => {
    expect(formatPercent(0)).toBe('0.0')
    expect(formatPercent(100)).toBe('100.0')
    expect(formatPercent(50)).toBe('50.0')
    expect(formatPercent(33.333)).toBe('33.3')
    expect(serializePo({ ...base, percent: 0 })).toBe('1*3@0#78323:0.0%')
  })

  it('reutiliza percentText si sigue valiendo lo mismo', () => {
    expect(serializePo({ ...base, percent: 50, percentText: '50' })).toBe('1*3@0#78323:50%')
    expect(serializePo({ ...base, percent: 47.6, percentText: '47,6' })).toBe('1*3@0#78323:47,6%')
  })

  it('ignora percentText si el porcentaje cambió', () => {
    expect(serializePo({ ...base, percent: 51.25, percentText: '50' })).toBe('1*3@0#78323:51.3%')
  })

  it.each<[string, Partial<MoonPosition>]>([
    ['deviceId vacío', { deviceId: '' }],
    ['deviceId con *', { deviceId: 'a*b' }],
    ['deviceId con salto', { deviceId: 'a\nb' }],
    ['capítulo negativo', { chapter: -1 }],
    ['offset decimal', { offset: 1.5 }],
    ['porcentaje NaN', { percent: Number.NaN }],
    ['porcentaje negativo', { percent: -1 }],
  ])('lanza MoonFormatError: %s', (_name, patch) => {
    expect(() => serializePo({ ...base, ...patch })).toThrow(MoonFormatError)
  })
})

describe('round-trip .po (propiedades)', () => {
  const int = fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER })
  const deviceId = fc.stringMatching(/^[0-9]{1,16}$/)
  const percentText = fc.oneof(
    fc.integer({ min: 0, max: 1000 }).map((n) => (n / 10).toFixed(1)),
    fc.integer({ min: 0, max: 100 }).map(String),
    fc.tuple(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 99 })).map(([a, b]) => `${a},${b}`),
  )

  it('serializePo(parsePo(s)) === s.trim()', () => {
    fc.assert(
      fc.property(deviceId, int, int, int, percentText, fc.constantFrom('', '\n', '\r\n', '  '), (d, c, s, o, p, pad) => {
        const line = `${d}*${c}@${s}#${o}:${p}%`
        expect(serializePo(parsePo(pad + line + pad))).toBe(line)
      }),
    )
  })

  it('parsePo(serializePo(pos)) conserva la posición (porcentaje con un decimal)', () => {
    fc.assert(
      fc.property(deviceId, int, int, int, fc.integer({ min: 0, max: 1000 }), (d, c, s, o, p10) => {
        const pos: MoonPosition = { deviceId: d, chapter: c, subChapter: s, offset: o, percent: p10 / 10 }
        const back = parsePo(serializePo(pos))
        expect({ ...back, percentText: undefined }).toEqual({ ...pos, percentText: undefined })
      }),
    )
  })
})
