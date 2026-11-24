import { createHash } from 'node:crypto'

/** Tamaño de bloque del `content_hash` de Dropbox: 4 MiB. */
export const DROPBOX_HASH_BLOCK_SIZE = 4 * 1024 * 1024

/**
 * `content_hash` de Dropbox: se parte el fichero en bloques de 4 MiB, se calcula el SHA-256
 * de cada bloque, se concatenan esos hashes (binarios) y se calcula el SHA-256 del resultado.
 * https://www.dropbox.com/developers/reference/content-hash
 */
export function dropboxContentHash(data: Uint8Array): string {
  const overall = createHash('sha256')
  for (let start = 0; start < data.length; start += DROPBOX_HASH_BLOCK_SIZE) {
    const block = data.subarray(start, Math.min(start + DROPBOX_HASH_BLOCK_SIZE, data.length))
    overall.update(createHash('sha256').update(block).digest())
  }
  return overall.digest('hex')
}
