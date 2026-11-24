import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type SecretBox, TokenStore } from './tokens'

/** SecretBox de prueba: "cifra" invirtiendo bytes y añadiendo una marca. */
const fakeBox: SecretBox = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.concat([Buffer.from('ENC:'), Buffer.from(s, 'utf8').reverse()]),
  decryptString: (b) => {
    if (b.subarray(0, 4).toString() !== 'ENC:') throw new Error('no cifrado')
    return Buffer.from(b.subarray(4)).reverse().toString('utf8')
  },
}

const tokens = { accessToken: 'acceso-secreto', refreshToken: 'refresco-secreto', expiresAt: 123, accountName: 'Ana' }

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'myreader-tokens-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('TokenStore', () => {
  it('guarda cifrado y lee lo mismo', async () => {
    const file = join(dir, 'sub', 'dropbox-tokens.bin')
    const store = new TokenStore(file, fakeBox)
    expect(await store.load()).toBeNull()
    await store.save(tokens)
    const raw = await readFile(file)
    expect(raw.toString('utf8')).not.toContain('acceso-secreto')
    expect(await new TokenStore(file, fakeBox).load()).toEqual(tokens)
  })

  it('sin cifrado disponible no escribe nada en disco', async () => {
    const file = join(dir, 't.bin')
    const box: SecretBox = { ...fakeBox, isEncryptionAvailable: () => false }
    const store = new TokenStore(file, box)
    await store.save(tokens)
    await expect(readFile(file)).rejects.toThrow()
    expect(await store.load()).toEqual(tokens)
  })

  it('un fichero ilegible equivale a no tener sesión', async () => {
    const file = join(dir, 't.bin')
    await new TokenStore(file, { ...fakeBox, encryptString: (s) => Buffer.from(s) }).save(tokens)
    expect(await new TokenStore(file, fakeBox).load()).toBeNull()
  })

  it('signOut revoca y borra', async () => {
    const file = join(dir, 't.bin')
    const store = new TokenStore(file, fakeBox)
    await store.save(tokens)
    const revoke = vi.fn(async () => undefined)
    expect(await store.signOut(revoke)).toBeNull()
    expect(revoke).toHaveBeenCalledWith('acceso-secreto')
    expect(await store.load()).toBeNull()
    await expect(readFile(file)).rejects.toThrow()
  })

  it('signOut borra aunque la revocación falle', async () => {
    const store = new TokenStore(join(dir, 't.bin'), fakeBox)
    await store.save(tokens)
    const err = await store.signOut(async () => {
      throw new Error('sin conexión')
    })
    expect(err?.message).toBe('sin conexión')
    expect(await store.load()).toBeNull()
  })
})
