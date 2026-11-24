/**
 * Tipos de los ficheros de sincronización de Moon+ Reader.
 * Referencia del formato: docs/moonplus-sync-format.md
 *
 * Contrato público de `@core/moonplus` (lo implementa `index.ts`):
 *   parsePo(text: string): MoonPosition
 *   serializePo(pos: MoonPosition): string
 *   parseAn(bytes: Uint8Array): AnFile
 *   serializeAn(file: AnFile): Uint8Array
 *   parseBooksSync(bytes: Uint8Array): BooksSyncEntry[]
 *   serializeBooksSync(entries: BooksSyncEntry[]): Uint8Array
 *   cacheFileName(bookFilename: string, kind: 'po' | 'an'): string
 */

/** Contenido de un `.po`: `deviceId*chapter@subChapter#offset:percent%`. */
export interface MoonPosition {
  deviceId: string
  chapter: number
  subChapter: number
  offset: number
  /** Porcentaje 0–100 tal como aparece en el fichero (p. ej. 47.6). */
  percent: number
  /**
   * Texto original del porcentaje sin `%` (p. ej. "47.6"), lo rellena `parsePo`.
   * `serializePo` lo reutiliza si sigue representando el mismo `percent`, para que el
   * round-trip sea exacto aunque Moon+ use otro formato; si no, escribe `percent.toFixed(1)`.
   */
  percentText?: string
}

/** Campos numéricos de un registro `.an`. */
export type AnNumericField = 'chapter' | 'subChapter' | 'offset' | 'length' | 'color' | 'createdAt'

/** Un registro de anotación de un `.an` (16 líneas). */
export interface AnRecord {
  id: string
  bookTitle: string
  devicePath: string
  devicePathLower: string
  chapter: number
  subChapter: number
  offset: number
  length: number
  /** Color ARGB con signo, como lo guarda Java (p. ej. -28160). */
  color: number
  /** Fecha de creación en ms desde epoch. */
  createdAt: number
  /** Línea 10: probablemente marca de bookmark (sin confirmar). Se conserva tal cual. */
  bookmarkField: string
  /** Línea 11: probablemente el texto de la nota (sin confirmar). Se conserva tal cual. */
  note: string
  /** Texto subrayado, con `<BR>` como salto de línea (tal cual en el fichero). */
  text: string
  /** Líneas 13–15 y cualquier línea extra: se conservan tal cual. */
  flags: string[]
  /**
   * Texto original de los campos numéricos que no eran un entero canónico (vacíos, con ceros a
   * la izquierda, enteros enormes…). En ese caso el campo numérico vale `NaN` o el valor
   * aproximado. `serializeAn` reescribe el texto original mientras el valor no cambie.
   * Normalmente no existe.
   */
  rawNumeric?: Partial<Record<AnNumericField, string>>
}

/** Un `.an` completo, ya descomprimido. */
export interface AnFile {
  /** Primera línea, significado desconocido (p. ej. "176999"). Se conserva tal cual. */
  header: string
  /** Líneas de ajustes entre la cabecera y el primer `#` (p. ej. "indent:false"). */
  settings: string[]
  records: AnRecord[]
  /** Fin de línea del fichero. Por defecto `\n` (lo que escribe Moon+). */
  eol?: '\n' | '\r\n'
  /** Si el texto termina con fin de línea. Por defecto `true` (lo que escribe Moon+). */
  finalNewline?: boolean
  /** `true` si el fichero no tenía la línea `#` tras los ajustes (solo posible sin registros). */
  missingRecordMarker?: boolean
  /** `true` si había una línea `#` sobrante tras el último registro. */
  trailingMarker?: boolean
}

/** Una entrada de `books.sync`. Los campos desconocidos se conservan en `extra`. */
export interface BooksSyncEntry {
  addTime: string
  author: string
  bookName: string
  category: string
  description: string
  deviceId: string
  downloadUrl: string
  favorite: string
  filename: string
  groupBooks: unknown[]
  groupName: string
  rate: string
  extra: Record<string, unknown>
  /**
   * Orden original de las claves del objeto JSON (lo rellena `parseBooksSync`). Si falta,
   * se escribe en orden alfabético, que es el que usa Moon+.
   */
  keyOrder?: string[]
}
