/**
 * `.po`: posición de lectura, una sola línea `deviceId*chapter@subChapter#offset:percent%`.
 * Ver docs/moonplus-sync-format.md.
 */
import { MoonFormatError } from './errors'
import type { MoonPosition } from './types'

const INT = '(0|[1-9]\\d*)'
const PERCENT = '(\\d+(?:[.,]\\d+)?)'
const PO_RE = new RegExp(`^([^*\\r\\n]+)\\*${INT}@${INT}#${INT}:${PERCENT}%$`)
const PERCENT_RE = new RegExp(`^${PERCENT}$`)

/**
 * Convierte el texto de un porcentaje (`"47.6"`, `"47,6"`) en número.
 * Devuelve `NaN` si no tiene el formato esperado.
 */
export function parsePercentText(text: string): number {
  if (!PERCENT_RE.test(text)) return Number.NaN
  return Number(text.replace(',', '.'))
}

/**
 * Formato del porcentaje que usa Moon+: siempre un decimal y punto decimal (`47.6`).
 * Suposición sin verificar para 0, 100 y enteros: `0.0`, `100.0`, `50.0`
 * (ver docs/moonplus-sync-format.md).
 */
export function formatPercent(percent: number): string {
  return percent.toFixed(1)
}

/**
 * Lee el contenido de un `.po`. Se ignoran espacios y saltos de línea al principio y al final.
 * @throws MoonFormatError si el texto no tiene el formato esperado.
 */
export function parsePo(text: string): MoonPosition {
  const m = PO_RE.exec(text.trim())
  if (!m) throw new MoonFormatError('po', 'formato no reconocido (se esperaba deviceId*cap@sub#offset:pct%)')
  const [, deviceId, chapter, subChapter, offset, percentText] = m as unknown as [string, string, string, string, string, string]
  const nums = [chapter, subChapter, offset].map(Number)
  if (!nums.every(Number.isSafeInteger)) throw new MoonFormatError('po', 'número fuera de rango')
  return {
    deviceId,
    chapter: nums[0]!,
    subChapter: nums[1]!,
    offset: nums[2]!,
    percent: parsePercentText(percentText),
    percentText,
  }
}

function checkInt(n: number, what: string): void {
  if (!Number.isSafeInteger(n) || n < 0) throw new MoonFormatError('po', `${what} debe ser un entero >= 0`)
}

/**
 * Escribe el contenido de un `.po` (sin salto de línea final, como Moon+).
 * Si `percentText` sigue representando `percent`, se reutiliza tal cual; si no, se usa
 * `formatPercent(percent)`.
 * @throws MoonFormatError si algún campo no se puede representar.
 */
export function serializePo(pos: MoonPosition): string {
  if (pos.deviceId.length === 0 || /[*\r\n]/.test(pos.deviceId) || pos.deviceId.trim() !== pos.deviceId) {
    throw new MoonFormatError('po', 'deviceId vacío o con caracteres no permitidos')
  }
  checkInt(pos.chapter, 'chapter')
  checkInt(pos.subChapter, 'subChapter')
  checkInt(pos.offset, 'offset')
  if (!Number.isFinite(pos.percent) || pos.percent < 0) {
    throw new MoonFormatError('po', 'percent debe ser un número finito >= 0')
  }
  const pct =
    pos.percentText !== undefined && parsePercentText(pos.percentText) === pos.percent
      ? pos.percentText
      : formatPercent(pos.percent)
  return `${pos.deviceId}*${pos.chapter}@${pos.subChapter}#${pos.offset}:${pct}%`
}
