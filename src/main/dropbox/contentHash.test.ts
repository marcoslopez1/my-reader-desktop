import { createHash, randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { DROPBOX_HASH_BLOCK_SIZE, dropboxContentHash } from './contentHash'

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest()

/** Implementación de referencia independiente (troceando con Buffer.subarray y concatenando). */
function reference(data: Buffer): string {
  const hashes: Buffer[] = []
  for (let i = 0; i < data.length; i += DROPBOX_HASH_BLOCK_SIZE) hashes.push(sha(data.subarray(i, i + DROPBOX_HASH_BLOCK_SIZE)))
  return createHash('sha256').update(Buffer.concat(hashes)).digest('hex')
}

describe('content_hash de Dropbox', () => {
  // No tenemos aquí el fichero del vector oficial de Dropbox (milky-way-nasa.jpg), así que se
  // comprueba la definición: SHA-256 de la concatenación de los SHA-256 de bloques de 4 MiB.
  it('fichero vacío: SHA-256 de cero bloques', () => {
    expect(dropboxContentHash(new Uint8Array())).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    )
  })

  it('fichero pequeño: SHA-256 del SHA-256', () => {
    const data = new TextEncoder().encode('maría')
    expect(dropboxContentHash(data)).toBe(createHash('sha256').update(sha(data)).digest('hex'))
  })

  it('bloque exacto de 4 MiB y 4 MiB + 1 byte', () => {
    const big = randomBytes(DROPBOX_HASH_BLOCK_SIZE + 1)
    const exact = big.subarray(0, DROPBOX_HASH_BLOCK_SIZE)
    expect(dropboxContentHash(exact)).toBe(createHash('sha256').update(sha(exact)).digest('hex'))
    const twoBlocks = createHash('sha256').update(Buffer.concat([sha(exact), sha(big.subarray(DROPBOX_HASH_BLOCK_SIZE))])).digest('hex')
    expect(dropboxContentHash(big)).toBe(twoBlocks)
    expect(dropboxContentHash(big)).not.toBe(createHash('sha256').update(sha(big)).digest('hex'))
  })

  it('coincide con la implementación de referencia en varios tamaños', () => {
    for (const n of [1, 1000, 3 * DROPBOX_HASH_BLOCK_SIZE - 7]) {
      const data = randomBytes(n)
      expect(dropboxContentHash(data)).toBe(reference(data))
    }
  })
})
