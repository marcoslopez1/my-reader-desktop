/** Generadores de fast-check para los tipos de Moon+. */
import fc from 'fast-check'
import type { AnFile, AnRecord } from '../../../src/core/moonplus/types'

/** Cadena de una línea (sin \n ni \r), incluidos unicode, '#', '<BR>' y vacía. */
export const lineArb: fc.Arbitrary<string> = fc.oneof(
  fc.constant(''),
  fc.constant('#'),
  fc.constant('<BR>'),
  fc.string({ unit: 'grapheme', maxLength: 30 }).map((s) => s.replace(/[\r\n]/g, ' ')),
)

export const flagArb: fc.Arbitrary<string> = lineArb.filter((s) => s !== '#')

const intArb = fc.oneof(
  fc.integer({ min: -2147483648, max: 2147483647 }),
  fc.integer({ min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER }),
)

export const anRecordArb: fc.Arbitrary<AnRecord> = fc.record({
  id: fc.oneof(fc.nat().map(String), lineArb),
  bookTitle: lineArb,
  devicePath: lineArb,
  devicePathLower: lineArb,
  chapter: intArb,
  subChapter: intArb,
  offset: intArb,
  length: intArb,
  color: intArb,
  createdAt: intArb,
  bookmarkField: lineArb,
  note: lineArb,
  text: lineArb,
  flags: fc.array(flagArb, { maxLength: 5 }),
})

export const anFileArb: fc.Arbitrary<AnFile> = fc.record({
  header: lineArb,
  settings: fc.array(flagArb, { maxLength: 3 }),
  records: fc.array(anRecordArb, { maxLength: 6 }),
  eol: fc.constantFrom<'\n' | '\r\n'>('\n', '\r\n'),
  finalNewline: fc.boolean(),
})

/**
 * Registro "realista" pequeño para pruebas de fusión: pocos valores posibles para que haya
 * coincidencias de identidad entre listas generadas.
 */
export const smallRecordArb: fc.Arbitrary<AnRecord> = fc.record({
  id: fc.integer({ min: 1, max: 6 }).map(String),
  bookTitle: fc.constant('Libro'),
  devicePath: fc.constant('/sdcard/Libro.epub'),
  devicePathLower: fc.constant('/sdcard/libro.epub'),
  chapter: fc.integer({ min: 0, max: 2 }),
  subChapter: fc.constant(0),
  offset: fc.integer({ min: 0, max: 2 }),
  length: fc.integer({ min: 1, max: 3 }),
  color: fc.constantFrom(-28160, -256, -16711936),
  createdAt: fc.integer({ min: 1, max: 3 }),
  bookmarkField: fc.constantFrom('', '1'),
  note: fc.constantFrom('', 'nota', 'otra nota'),
  text: fc.constantFrom('a', 'b'),
  flags: fc.constant(['0', '0', '0']),
})
