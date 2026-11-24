import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dropboxContentHash } from '../../src/main/dropbox/contentHash'
import { DropboxConflictError, DropboxNetworkError } from '../../src/main/dropbox/errors'
import { FakeDropboxClient } from '../../src/main/dropbox/fake'

const SEED = resolve(import.meta.dirname, '../../fixtures/dropbox')
const enc = (s: string) => new TextEncoder().encode(s)

describe('FakeDropboxClient', () => {
  it('asigna rev, server_modified y content_hash reales', async () => {
    const fake = new FakeDropboxClient({ now: () => Date.UTC(2026, 10, 22, 10, 0, 0, 500) })
    const meta = fake.putFile('/Apps/Books/Josémaría.epub', enc('hola'))
    expect(meta.rev).toMatch(/^[0-9a-f]{9,}$/)
    expect(meta.serverModified).toBe('2026-11-22T10:00:00Z')
    expect(meta.contentHash).toBe(dropboxContentHash(enc('hola')))
    expect((await fake.getMetadata('/apps/books/JOSÉMARÍA.EPUB'))?.tag).toBe('file')
  })

  it('upload con el rev correcto crea un rev nuevo; con uno viejo, conflicto', async () => {
    const fake = new FakeDropboxClient()
    const v1 = fake.putFile('/a.po', 'uno')
    const v2 = await fake.upload('/a.po', enc('dos'), { rev: v1.rev })
    expect(v2.rev).not.toBe(v1.rev)
    await expect(fake.upload('/a.po', enc('tres'), { rev: v1.rev })).rejects.toBeInstanceOf(DropboxConflictError)
    expect(new TextDecoder().decode(fake.readFileBytes('/a.po'))).toBe('dos')
  })

  it('upload de un fichero que no existe es conflicto (no se crea a ciegas)', async () => {
    const fake = new FakeDropboxClient()
    await expect(fake.upload('/nuevo.po', enc('x'), { rev: '000001000' })).rejects.toBeInstanceOf(DropboxConflictError)
    expect(await fake.getMetadata('/nuevo.po')).toBeNull()
  })

  it('subir el mismo contenido no cambia el rev', async () => {
    const fake = new FakeDropboxClient()
    const v1 = fake.putFile('/a.po', 'uno')
    expect((await fake.upload('/a.po', enc('uno'), { rev: v1.rev })).rev).toBe(v1.rev)
  })

  it('copy falla si el destino existe y copia carpetas', async () => {
    const fake = new FakeDropboxClient()
    fake.putFile('/M/Cache/a.po', 'a')
    fake.putFile('/M/books.sync', 'b')
    await fake.copy('/M', '/Backup/M-1')
    expect(new TextDecoder().decode(fake.readFileBytes('/Backup/M-1/Cache/a.po'))).toBe('a')
    await expect(fake.copy('/M/books.sync', '/Backup/M-1/books.sync')).rejects.toThrow(/conflict/)
  })

  it('modo sin conexión', async () => {
    const fake = new FakeDropboxClient()
    fake.offline = true
    await expect(fake.listFolder('/')).rejects.toBeInstanceOf(DropboxNetworkError)
  })

  it('se siembra desde fixtures/dropbox (incluidas carpetas con punto) sin escribir en disco', async () => {
    const fake = await FakeDropboxClient.fromDirectory(SEED)
    const books = await fake.listFolder('/Apps/Books')
    const names = books!.map((e) => `${e.tag}:${e.name}`).sort()
    expect(names).toContain('folder:.Moon+')
    expect(names).toContain('file:El faro del norte - Lucía Martín.epub')
    const po = await fake.download('/Apps/Books/.Moon+/Cache/el faro del norte - lucía martín.epub.po')
    expect(new TextDecoder().decode(po!.bytes)).toBe('1700000000001*3@0#1520:47.6%')
    // Escribir en el fake no toca la carpeta de semillas.
    await fake.upload(po!.metadata.pathDisplay, enc('1700000000001*4@0#0:50.0%'), { rev: po!.rev })
    expect(await readFile(resolve(SEED, 'Apps/Books/.Moon+/Cache/el faro del norte - lucía martín.epub.po'), 'utf8')).toBe(
      '1700000000001*3@0#1520:47.6%',
    )
  })
})
