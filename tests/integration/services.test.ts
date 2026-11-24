import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDropboxAppKey } from '../../src/main/config'
import { WriteDisabledError } from '../../src/main/dropbox/errors'
import { FileSyncLog, redact } from '../../src/main/log'
import { createServices } from '../../src/main/services'
import type { SecretBox } from '../../src/main/storage/tokens'

const SEED = resolve(import.meta.dirname, '../../fixtures/dropbox')
const box: SecretBox = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s, 'utf8').reverse(),
  decryptString: (b) => Buffer.from(b).reverse().toString('utf8'),
}

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'myreader-svc-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

/** fetch que falla si alguien intenta salir a la red. */
const noNetwork = vi.fn(async () => {
  throw new Error('red prohibida en tests')
}) as unknown as typeof fetch

describe('createServices', () => {
  it('MYREADER_FAKE_DROPBOX: sesión "Prueba", biblioteca del fake y escritura desactivada', async () => {
    const openExternal = vi.fn(async () => undefined)
    const s = await createServices({
      userDataDir: dir,
      secretBox: box,
      openExternal,
      env: { MYREADER_FAKE_DROPBOX: SEED },
      fetch: noNetwork,
    })
    expect(s.mode).toBe('fake')
    expect(await s.auth.getState()).toEqual({ status: 'signed-in', accountName: 'Prueba' })
    const books = await s.library.list()
    expect(books.length).toBe(3)
    expect(await s.library.getPosition('El faro del norte - Lucía Martín.epub')).not.toBeNull()
    expect((await s.settings.get()).allowWrite).toBe(false)
    await expect(s.client.upload('/x.po', new Uint8Array(), { rev: '1' })).rejects.toBeInstanceOf(WriteDisabledError)
    await s.auth.signOut()
    expect(await s.auth.getState()).toEqual({ status: 'signed-out' })
    expect(openExternal).not.toHaveBeenCalled()
    expect(noNetwork).not.toHaveBeenCalled()
    await (s.log as FileSyncLog).flush()
    const lines = (await readFile(join(dir, 'logs', 'sync.log'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
    expect(lines.some((l) => l.op === 'library:list' && l.ok)).toBe(true)
  })

  it('modo Dropbox sin sesión: signed-out y sin llamadas de red', async () => {
    const s = await createServices({
      userDataDir: dir,
      secretBox: box,
      openExternal: async () => undefined,
      env: { DROPBOX_APP_KEY: 'clave-de-prueba' },
      fetch: noNetwork,
    })
    expect(s.mode).toBe('dropbox')
    expect(await s.auth.getState()).toEqual({ status: 'signed-out' })
    expect(await s.auth.isSignedIn()).toBe(false)
    expect(noNetwork).not.toHaveBeenCalled()
  })

  it('sin App key, signIn da un error claro', async () => {
    const s = await createServices({
      userDataDir: dir,
      secretBox: box,
      openExternal: async () => undefined,
      env: { DROPBOX_APP_KEY: '' },
      fetch: noNetwork,
    })
    // Puede haber clave de compilación (import.meta.env) solo en builds de electron-vite, no en vitest.
    if (!getDropboxAppKey({})) await expect(s.auth.signIn()).rejects.toThrow(/DROPBOX_APP_KEY/)
  })
})

describe('registro de sincronización', () => {
  it('nunca escribe tokens', async () => {
    const file = join(dir, 'logs', 'sync.log')
    const log = new FileSyncLog(file)
    log.write({ op: 'x', ok: false, error: 'Authorization: Bearer sl.ABCDEFGHIJKLMNOPQRSTUVWXYZ0123 refresh_token=secreto' })
    await log.flush()
    const text = await readFile(file, 'utf8')
    expect(text).not.toContain('sl.ABCDEF')
    expect(text).not.toContain('secreto')
    expect(redact('code=abc&state=1')).toBe('code=[oculto]&state=1')
  })
})
