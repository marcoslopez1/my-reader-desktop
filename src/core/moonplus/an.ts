/**
 * `.an`: highlights, notas y bookmarks (zlib + texto UTF-8). Ver docs/moonplus-sync-format.md.
 *
 * Estructura del texto descomprimido:
 *
 * ```
 * <cabecera>
 * <ajustes…>      (hasta la primera línea que sea exactamente `#`)
 * #
 * <registro>      (13 líneas fijas + líneas de flags hasta el siguiente `#` o el final)
 * #
 * <registro>
 * ```
 *
 * Decisiones para que `serializeAn(parseAn(x))` descomprima exactamente al texto original:
 * - Las 13 primeras líneas de cada registro se leen por posición, no buscando `#`: así un
 *   texto subrayado o una nota que sea literalmente `#` no rompe el registro.
 * - Las líneas a partir de la 13 (flags) llegan hasta la siguiente línea `#`; se guardan tal cual
 *   en `flags`, haya 3 (lo normal) o cualquier otro número.
 * - Fin de línea: si todos los `\n` van precedidos de `\r` se trata como CRLF; si no, LF (los `\r`
 *   sueltos se quedan dentro del contenido de la línea).
 * - Se recuerda si hay salto de línea final, si falta el `#` tras los ajustes y si sobra un `#` al
 *   final (campos opcionales de `AnFile`).
 * - Los campos numéricos que no sean enteros canónicos se guardan también en `rawNumeric`.
 * - Moon+ escribe los saltos de línea del texto como `<BR>`; aquí no se convierten (ver
 *   `decodeMoonText` / `encodeMoonText`).
 */
import { decodeUtf8, deflateZlib, encodeUtf8, inflateZlib } from './codec'
import { MoonFormatError } from './errors'
import type { AnFile, AnNumericField, AnRecord } from './types'

/** Número de líneas fijas (0–12) de un registro, antes de los flags. */
export const AN_FIXED_LINES = 13

const MARKER = '#'
const CANONICAL_INT = /^-?(0|[1-9]\d*)$/
const LOOSE_INT = /^[+-]?\d+$/

/** Convierte un texto en entero de forma permisiva (`NaN` si no es un entero). */
function parseLooseInt(raw: string): number {
  const t = raw.trim()
  return LOOSE_INT.test(t) ? Number(t) : Number.NaN
}

function sameNumber(a: number, b: number): boolean {
  return Object.is(a, b) || (a === b)
}

function readNumeric(rec: Partial<AnRecord>, field: AnNumericField, raw: string): void {
  if (CANONICAL_INT.test(raw) && Number.isSafeInteger(Number(raw)) && raw !== '-0') {
    rec[field] = Number(raw)
    return
  }
  rec[field] = parseLooseInt(raw)
  rec.rawNumeric = { ...rec.rawNumeric, [field]: raw }
}

function writeNumeric(rec: AnRecord, field: AnNumericField): string {
  const value = rec[field]
  const raw = rec.rawNumeric?.[field]
  if (raw !== undefined && sameNumber(parseLooseInt(raw), value)) return raw
  if (!Number.isInteger(value)) {
    throw new MoonFormatError('an', `el campo ${field} del registro ${rec.id} no es un entero`)
  }
  return Math.abs(value) >= 1e21 ? BigInt(value).toString() : String(value)
}

/** Construye un registro a partir de sus 13 líneas fijas y sus flags. */
function buildRecord(fixed: string[], flags: string[]): AnRecord {
  const rec: Partial<AnRecord> = {
    id: fixed[0]!,
    bookTitle: fixed[1]!,
    devicePath: fixed[2]!,
    devicePathLower: fixed[3]!,
  }
  readNumeric(rec, 'chapter', fixed[4]!)
  readNumeric(rec, 'subChapter', fixed[5]!)
  readNumeric(rec, 'offset', fixed[6]!)
  readNumeric(rec, 'length', fixed[7]!)
  readNumeric(rec, 'color', fixed[8]!)
  readNumeric(rec, 'createdAt', fixed[9]!)
  rec.bookmarkField = fixed[10]!
  rec.note = fixed[11]!
  rec.text = fixed[12]!
  rec.flags = flags
  // Orden de propiedades estable (rawNumeric al final, solo si existe).
  const { rawNumeric, ...rest } = rec as AnRecord
  return rawNumeric ? { ...rest, rawNumeric } : rest
}

/** Líneas de un registro tal como se escriben en el fichero. */
export function recordLines(rec: AnRecord): string[] {
  const lines = [
    rec.id,
    rec.bookTitle,
    rec.devicePath,
    rec.devicePathLower,
    writeNumeric(rec, 'chapter'),
    writeNumeric(rec, 'subChapter'),
    writeNumeric(rec, 'offset'),
    writeNumeric(rec, 'length'),
    writeNumeric(rec, 'color'),
    writeNumeric(rec, 'createdAt'),
    rec.bookmarkField,
    rec.note,
    rec.text,
  ]
  for (const line of lines) {
    if (line.includes('\n')) {
      throw new MoonFormatError('an', `el registro ${rec.id} contiene un salto de línea (usa <BR>)`)
    }
  }
  for (const flag of rec.flags) {
    if (flag.includes('\n') || flag === MARKER) {
      throw new MoonFormatError('an', `el registro ${rec.id} tiene un flag no válido`)
    }
  }
  return [...lines, ...rec.flags]
}

/**
 * Lee el texto ya descomprimido de un `.an`.
 * @throws MoonFormatError si el texto está vacío o hay un registro incompleto.
 */
export function parseAnText(text: string): AnFile {
  if (text.length === 0) throw new MoonFormatError('an', 'fichero vacío')

  const lf = text.split('\n').length - 1
  const crlf = lf > 0 && text.split('\r\n').length - 1 === lf
  const eol = crlf ? '\r\n' : '\n'
  const lines = text.split(eol)
  if (lines.length > 1 && lines[lines.length - 1] === '') {
    // Lo normal: el texto termina en salto de línea. Si así el último registro queda incompleto,
    // se prueba la otra lectura (sin salto final y con la última línea vacía).
    try {
      return parseLines(lines.slice(0, -1), eol, true)
    } catch (e) {
      if (!(e instanceof MoonFormatError)) throw e
      try {
        return parseLines(lines, eol, false)
      } catch {
        throw e
      }
    }
  }
  return parseLines(lines, eol, false)
}

function parseLines(lines: string[], eol: '\n' | '\r\n', finalNewline: boolean): AnFile {
  const header = lines[0]!
  let i = 1
  const settings: string[] = []
  while (i < lines.length && lines[i] !== MARKER) settings.push(lines[i++]!)

  const file: AnFile = { header, settings, records: [], eol, finalNewline }
  if (i >= lines.length) {
    file.missingRecordMarker = true
    return file
  }
  i++ // salta el `#` que cierra los ajustes

  while (i < lines.length) {
    if (i + AN_FIXED_LINES > lines.length) {
      throw new MoonFormatError('an', 'registro incompleto', { line: i + 1 })
    }
    const fixed = lines.slice(i, i + AN_FIXED_LINES)
    i += AN_FIXED_LINES
    const flags: string[] = []
    while (i < lines.length && lines[i] !== MARKER) flags.push(lines[i++]!)
    file.records.push(buildRecord(fixed, flags))
    if (i < lines.length) {
      i++ // salta el `#`
      if (i === lines.length) file.trailingMarker = true
    }
  }
  return file
}

/** Escribe el texto (sin comprimir) de un `.an`. */
export function serializeAnText(file: AnFile): string {
  const eol = file.eol ?? '\n'
  if (file.header.includes('\n')) throw new MoonFormatError('an', 'la cabecera contiene un salto de línea')
  for (const s of file.settings) {
    if (s.includes('\n') || s === MARKER) throw new MoonFormatError('an', 'línea de ajustes no válida')
  }
  const out: string[] = [file.header, ...file.settings]
  if (file.records.length > 0 || !file.missingRecordMarker) out.push(MARKER)
  file.records.forEach((rec, idx) => {
    if (idx > 0) out.push(MARKER)
    out.push(...recordLines(rec))
  })
  if (file.records.length > 0 && file.trailingMarker) out.push(MARKER)
  return out.join(eol) + ((file.finalNewline ?? true) ? eol : '')
}

/**
 * Lee un `.an` (bytes zlib tal como están en Dropbox).
 * @throws MoonFormatError si no es zlib, no es UTF-8 o la estructura no es válida.
 */
export function parseAn(bytes: Uint8Array): AnFile {
  return parseAnText(decodeUtf8(inflateZlib(bytes, 'an'), 'an'))
}

/** Escribe un `.an` comprimido con zlib (cabecera `78 9C`). */
export function serializeAn(file: AnFile): Uint8Array {
  return deflateZlib(encodeUtf8(serializeAnText(file)))
}

/** Convierte el texto de Moon+ (`<BR>` = salto de línea) en texto normal con `\n`. */
export function decodeMoonText(text: string): string {
  return text.replace(/<BR>/g, '\n')
}

/** Convierte texto normal al formato de Moon+: cada salto de línea (`\r\n`, `\n`, `\r`) pasa a `<BR>`. */
export function encodeMoonText(text: string): string {
  return text.replace(/\r\n|\n|\r/g, '<BR>')
}

/** Cabecera y ajustes por defecto para crear un `.an` nuevo (los vistos en ficheros reales). */
export function emptyAnFile(header = '0'): AnFile {
  return { header, settings: ['indent:false', 'trim:false'], records: [] }
}
