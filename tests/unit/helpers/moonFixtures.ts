/**
 * Carga los ficheros Moon+ inventados de `fixtures/moonplus/`.
 *
 * Se guardan como texto (`.txt`) porque `.gitignore` excluye `*.po`, `*.an` y `books.sync`
 * (datos reales del usuario). Los binarios zlib se generan en memoria con `moonBytes`.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { zlibSync } from 'fflate'

export const FIXTURES_DIR = resolve(__dirname, '../../../fixtures/moonplus')

export const FIXTURE_BOOK = 'La huerta del molino.epub'

export function fixtureText(name: 'po' | 'an' | 'books.sync'): string {
  const file =
    name === 'books.sync' ? 'books.sync.json.txt' : `${FIXTURE_BOOK.toLowerCase()}.${name}.txt`
  return readFileSync(resolve(FIXTURES_DIR, file), 'utf8')
}

/** Comprime texto como lo guarda Moon+ en Dropbox (zlib). */
export function moonBytes(text: string): Uint8Array {
  return zlibSync(new TextEncoder().encode(text))
}
