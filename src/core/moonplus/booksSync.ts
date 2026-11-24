/**
 * `books.sync`: metadatos de la biblioteca (zlib + JSON). Ver docs/moonplus-sync-format.md.
 *
 * Moon+ escribe JSON compacto (sin espacios ni salto de línea final), con las claves de cada
 * objeto en orden alfabético y el escapado de Gson en modo «HTML safe»: `<`, `>`, `&`, `=` y `'`
 * se escriben como `\u003c`, `\u003e`, `\u0026`, `\u003d` y `\u0027`; los caracteres no ASCII
 * van sin escapar. `serializeBooksSync` reproduce ese formato.
 */
import { decodeUtf8, deflateZlib, encodeUtf8, inflateZlib } from './codec'
import { MoonFormatError } from './errors'
import type { BooksSyncEntry } from './types'

type StringKey = Exclude<keyof BooksSyncEntry, 'groupBooks' | 'extra' | 'keyOrder'>

const STRING_KEYS: readonly StringKey[] = [
  'addTime',
  'author',
  'bookName',
  'category',
  'description',
  'deviceId',
  'downloadUrl',
  'favorite',
  'filename',
  'groupName',
  'rate',
]
const STRING_KEY_SET = new Set<string>(STRING_KEYS)
/** Claves conocidas de una entrada, en el orden en que las escribe Moon+ (alfabético). */
export const BOOKS_SYNC_KEYS: readonly string[] = [...STRING_KEYS, 'groupBooks'].sort()

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)

/** Escapa una cadena como Gson (`htmlSafe`). */
export function gsonQuote(s: string): string {
  let out = '"'
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    switch (c) {
      case 0x22: out += '\\"'; break
      case 0x5c: out += '\\\\'; break
      case 0x09: out += '\\t'; break
      case 0x08: out += '\\b'; break
      case 0x0a: out += '\\n'; break
      case 0x0d: out += '\\r'; break
      case 0x0c: out += '\\f'; break
      case 0x3c: case 0x3e: case 0x26: case 0x3d: case 0x27:
      case 0x2028: case 0x2029:
        out += '\\u' + c.toString(16).padStart(4, '0')
        break
      default:
        out += c < 0x20 ? '\\u' + c.toString(16).padStart(4, '0') : s[i]
    }
  }
  return out + '"'
}

/** Serializa un valor JSON con el estilo de Gson (compacto, escapado HTML safe). */
export function gsonStringify(value: unknown): string {
  if (value === null) return 'null'
  switch (typeof value) {
    case 'string':
      return gsonQuote(value)
    case 'boolean':
      return String(value)
    case 'number':
      if (!Number.isFinite(value)) throw new MoonFormatError('books.sync', 'número no finito')
      return JSON.stringify(value)
    case 'object': {
      if (Array.isArray(value)) return '[' + value.map((v) => (v === undefined ? 'null' : gsonStringify(v))).join(',') + ']'
      const parts: string[] = []
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (v !== undefined) parts.push(gsonQuote(k) + ':' + gsonStringify(v))
      }
      return '{' + parts.join(',') + '}'
    }
    default:
      throw new MoonFormatError('books.sync', `tipo no serializable: ${typeof value}`)
  }
}

/** Crea una entrada vacía (todas las cadenas vacías, sin grupos). */
export function emptyBooksSyncEntry(): BooksSyncEntry {
  return {
    addTime: '',
    author: '',
    bookName: '',
    category: '',
    description: '',
    deviceId: '',
    downloadUrl: '',
    favorite: '',
    filename: '',
    groupBooks: [],
    groupName: '',
    rate: '',
    extra: {},
  }
}

function setOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  // defineProperty evita que una clave "__proto__" cambie el prototipo.
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

/**
 * Convierte un objeto JSON en entrada. Las claves desconocidas, y las conocidas con un tipo
 * inesperado, van a `extra`; en este último caso el campo tipado queda con su valor vacío.
 */
function toEntry(obj: Record<string, unknown>): BooksSyncEntry {
  const entry = emptyBooksSyncEntry()
  entry.keyOrder = Object.keys(obj)
  for (const key of entry.keyOrder) {
    const v = obj[key]
    if (STRING_KEY_SET.has(key) && typeof v === 'string') entry[key as StringKey] = v
    else if (key === 'groupBooks' && Array.isArray(v)) entry.groupBooks = v
    else setOwn(entry.extra, key, v)
  }
  return entry
}

function isDefault(entry: BooksSyncEntry, key: string): boolean {
  if (key === 'groupBooks') return entry.groupBooks.length === 0
  return entry[key as StringKey] === ''
}

function isKnown(key: string): boolean {
  return STRING_KEY_SET.has(key) || key === 'groupBooks'
}

/**
 * Valor que se escribe para una clave. Para una clave conocida que también está en `extra`
 * (tenía un tipo inesperado), se escribe el valor de `extra` mientras el campo tipado siga vacío.
 */
function valueFor(entry: BooksSyncEntry, key: string): unknown {
  if (!isKnown(key)) return entry.extra[key]
  if (hasOwn(entry.extra, key) && isDefault(entry, key)) return entry.extra[key]
  return key === 'groupBooks' ? entry.groupBooks : entry[key as StringKey]
}

/**
 * Orden de claves al escribir: el original (`keyOrder`) y después, en orden alfabético, las
 * claves nuevas de `extra` y los campos conocidos que no estaban pero ahora tienen valor.
 * Sin `keyOrder` (entrada nueva) se escriben todas en orden alfabético.
 */
function keysFor(entry: BooksSyncEntry): string[] {
  const extraKeys = Object.keys(entry.extra)
  if (!entry.keyOrder) return [...new Set([...BOOKS_SYNC_KEYS, ...extraKeys])].sort()
  const keys = entry.keyOrder.filter((k) => isKnown(k) || hasOwn(entry.extra, k))
  const seen = new Set(keys)
  const rest = [
    ...BOOKS_SYNC_KEYS.filter((k) => !seen.has(k) && !isDefault(entry, k)),
    ...extraKeys.filter((k) => !seen.has(k) && !isKnown(k)),
  ].sort()
  return [...new Set([...keys, ...rest])]
}

/** Escribe una entrada como objeto JSON con el formato de Moon+. */
export function serializeBooksSyncEntry(entry: BooksSyncEntry): string {
  const parts: string[] = []
  for (const key of keysFor(entry)) {
    const v = valueFor(entry, key)
    if (v !== undefined) parts.push(gsonQuote(key) + ':' + gsonStringify(v))
  }
  return '{' + parts.join(',') + '}'
}

/**
 * Lee el JSON (ya descomprimido) de `books.sync`.
 * @throws MoonFormatError si no es JSON o no es un array de objetos.
 */
export function parseBooksSyncText(text: string): BooksSyncEntry[] {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch (cause) {
    throw new MoonFormatError('books.sync', 'JSON no válido', { cause })
  }
  if (!Array.isArray(data)) throw new MoonFormatError('books.sync', 'se esperaba un array')
  return data.map((item, idx) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new MoonFormatError('books.sync', `la entrada ${idx} no es un objeto`)
    }
    return toEntry(item as Record<string, unknown>)
  })
}

/** Escribe el JSON (sin comprimir) de `books.sync`. */
export function serializeBooksSyncText(entries: BooksSyncEntry[]): string {
  return '[' + entries.map(serializeBooksSyncEntry).join(',') + ']'
}

/**
 * Lee `books.sync` (bytes zlib tal como están en Dropbox).
 * @throws MoonFormatError si no es zlib, UTF-8 o JSON válido.
 */
export function parseBooksSync(bytes: Uint8Array): BooksSyncEntry[] {
  return parseBooksSyncText(decodeUtf8(inflateZlib(bytes, 'books.sync'), 'books.sync'))
}

/** Escribe `books.sync` comprimido con zlib (cabecera `78 9C`). */
export function serializeBooksSync(entries: BooksSyncEntry[]): Uint8Array {
  return deflateZlib(encodeUtf8(serializeBooksSyncText(entries)))
}
