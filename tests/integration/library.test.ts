import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { serializeBooksSync, emptyBooksSyncEntry } from '@core/moonplus'
import { strToU8, zlibSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FakeDropboxClient } from '../../src/main/dropbox/fake'
import { WriteDisabledError } from '../../src/main/dropbox/errors'
import { WriteGuardedClient } from '../../src/main/dropbox/writeGuard'
import { LibraryService, mapLimit } from '../../src/main/library'
import { MemorySyncLog } from '../../src/main/log'
import { BookCache } from '../../src/main/storage/bookCache'
import { mrproBytes } from '../helpers/mrpro'

const SEED = resolve(import.meta.dirname, '../../fixtures/dropbox')
const FARO = '/Apps/Books/El faro del norte - Lucía Martín.epub'
const FARO_PO = '/Apps/Books/.Moon+/Cache/el faro del norte - lucía martín.epub.po'

let dir: string
let fake: FakeDropboxClient
let log: MemorySyncLog

function service(client = fake) {
  return new LibraryService({
    client,
    bookCache: new BookCache(join(dir, 'books')),
    log,
    concurrency: 2,
    listCachePath: join(dir, 'library.json'),
  })
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'myreader-lib-'))
  fake = await FakeDropboxClient.fromDirectory(SEED)
  log = new MemorySyncLog()
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const downloads = () => fake.calls.filter((c) => c.method === 'download').map((c) => c.path)

describe('LibraryService.list', () => {
  it('lista solo libros (sin carpetas, ocultos ni otras extensiones) con metadatos y progreso', async () => {
    const books = await service().list()
    expect(books.map((b) => b.filename)).toEqual([
      'Diario de un viajero - José Núñez.epub',
      'El faro del norte - Lucía Martín.epub',
      'Poemas del alba.fb2',
    ])
    const faro = books.find((b) => b.filename.startsWith('El faro'))!
    expect(faro).toMatchObject({
      path: FARO,
      title: 'El faro del norte',
      author: 'Lucía Martín',
      categories: ['Novela', 'Mar'],
      favorite: true,
      progress: 47.6,
    })
    expect(faro.contentHash).toMatch(/^[0-9a-f]{64}$/)
    expect(faro.serverModified).toMatch(/Z$/)
    const diario = books.find((b) => b.filename.startsWith('Diario'))!
    expect(diario).toMatchObject({ author: 'José Núñez', favorite: false, progress: 12.5 })
    expect(diario.categories).toBeUndefined()
    const poemas = books.find((b) => b.filename.startsWith('Poemas'))!
    expect(poemas.title).toBeUndefined()
    expect(poemas.progress).toBeUndefined()
  })

  it('descarga solo books.sync y los .po de libros listados, y los reutiliza si no cambian', async () => {
    const lib = service()
    await lib.list()
    expect(downloads().sort()).toEqual(
      [
        '/Apps/Books/.Moon+/books.sync',
        '/Apps/Books/.Moon+/Cache/diario de un viajero - josé núñez.epub.po',
        FARO_PO,
      ].sort(),
    )
    // Nunca se descarga el .po de un libro que ya no está en la carpeta.
    expect(downloads()).not.toContain('/Apps/Books/.Moon+/Cache/libro borrado.epub.po')
    expect(fake.calls.filter((c) => c.method === 'listFolder')).toHaveLength(3)

    fake.calls.length = 0
    await lib.list()
    expect(downloads()).toEqual([])

    // Si cambia un .po (nuevo rev), solo se vuelve a bajar ese.
    fake.putFile(FARO_PO, '1700000000001*5@0#0:80.0%')
    fake.calls.length = 0
    const books = await lib.list()
    expect(downloads().map((p) => p?.toLowerCase())).toEqual([FARO_PO.toLowerCase()])
    expect(books.find((b) => b.path === FARO)?.progress).toBe(80)
  })

  it('books.sync escrito con el serializador del núcleo', async () => {
    const e = { ...emptyBooksSyncEntry(), filename: 'Poemas del alba.fb2', bookName: 'Poemas', author: 'Ana', category: 'Poesía\n' }
    fake.putFile('/Apps/Books/.Moon+/books.sync', serializeBooksSync([e]))
    const poemas = (await service().list()).find((b) => b.filename === 'Poemas del alba.fb2')!
    expect(poemas).toMatchObject({ title: 'Poemas', author: 'Ana', categories: ['Poesía'] })
  })

  it('un .po corrupto no rompe la lista', async () => {
    fake.putFile(FARO_PO, 'basura')
    const faro = (await service().list()).find((b) => b.path === FARO)!
    expect(faro.progress).toBeUndefined()
    expect(log.entries.some((l) => l.op === 'po:parse' && !l.ok)).toBe(true)
  })

  it('sin .Moon+ ni Cache sigue listando', async () => {
    const empty = new FakeDropboxClient()
    empty.putFile('/Apps/Books/Solo.epub', 'x')
    expect((await service(empty).list()).map((b) => b.filename)).toEqual(['Solo.epub'])
  })

  it('sin conexión devuelve la última lista guardada', async () => {
    const lib = service()
    const online = await lib.list()
    fake.offline = true
    expect(await lib.list()).toEqual(online)
    // También con un servicio nuevo (tras reiniciar la app).
    expect(await service().list()).toEqual(online)
  })
})

describe('LibraryService.open (caché de libros)', () => {
  it('descarga la primera vez y luego usa la caché por content_hash', async () => {
    const lib = service()
    const first = await lib.open(FARO)
    expect(first.filename).toBe('El faro del norte - Lucía Martín.epub')
    expect(first.dropboxPath).toBe(FARO)
    const original = await readFile(join(SEED, 'Apps/Books/El faro del norte - Lucía Martín.epub'))
    expect(Buffer.from(first.data).equals(original)).toBe(true)
    expect(downloads()).toEqual([FARO])

    fake.calls.length = 0
    const second = await service().open(FARO) // servicio nuevo: la caché está en disco
    expect(Buffer.from(second.data).equals(original)).toBe(true)
    expect(downloads()).toEqual([])
    expect(fake.calls.map((c) => c.method)).toEqual(['getMetadata'])
  })

  it('si el libro cambia en Dropbox, se descarga de nuevo', async () => {
    const lib = service()
    await lib.open(FARO)
    fake.putFile(FARO, 'versión nueva')
    fake.calls.length = 0
    const r = await lib.open(FARO)
    expect(new TextDecoder().decode(r.data)).toBe('versión nueva')
    expect(downloads()).toEqual([FARO])
  })

  it('sin conexión devuelve la copia local; si no la hay, error claro', async () => {
    const lib = service()
    await lib.open(FARO)
    fake.offline = true
    const offline = await lib.open(FARO)
    expect(offline.filename).toBe('El faro del norte - Lucía Martín.epub')
    await expect(lib.open('/Apps/Books/Poemas del alba.fb2')).rejects.toThrow(/Sin conexión/)
  })

  it('libro que ya no existe', async () => {
    await expect(service().open('/Apps/Books/No existe.epub')).rejects.toThrow(/ya no está/)
  })
})

describe('LibraryService.getPosition', () => {
  it('lee y parsea el .po con su rev y server_modified', async () => {
    const r = await service().getPosition('El faro del norte - Lucía Martín.epub')
    const meta = await fake.getMetadata(FARO_PO)
    expect(r).toMatchObject({
      position: { deviceId: '1700000000001', chapter: 3, subChapter: 0, offset: 1520, percent: 47.6 },
      rev: meta?.tag === 'file' ? meta.rev : '',
      serverModified: meta?.tag === 'file' ? meta.serverModified : '',
    })
    expect(log.entries.some((l) => l.op === 'po:read' && l.ok)).toBe(true)
  })

  it('null si no hay .po', async () => {
    expect(await service().getPosition('Poemas del alba.fb2')).toBeNull()
  })

  it('sin conexión devuelve la última posición leída, o null', async () => {
    const lib = service()
    const online = await lib.getPosition('El faro del norte - Lucía Martín.epub')
    fake.offline = true
    expect(await lib.getPosition('El faro del norte - Lucía Martín.epub')).toEqual(online)
    expect(await lib.getPosition('Diario de un viajero - José Núñez.epub')).toBeNull()
  })
})

describe('Permitir escritura', () => {
  it('desactivado: upload y copy se bloquean sin llegar a Dropbox', async () => {
    const guarded = new WriteGuardedClient(fake, async () => false, log)
    const po = await fake.download(FARO_PO)
    await expect(guarded.upload(FARO_PO, new Uint8Array([1]), { rev: po!.rev })).rejects.toBeInstanceOf(WriteDisabledError)
    await expect(guarded.copy('/Apps/Books/.Moon+', '/Backup')).rejects.toBeInstanceOf(WriteDisabledError)
    expect(fake.calls.filter((c) => c.method === 'upload' || c.method === 'copy')).toEqual([])
    expect(new TextDecoder().decode(fake.readFileBytes(FARO_PO))).toBe('1700000000001*3@0#1520:47.6%')
  })

  it('activado: sube con rev y registra la operación', async () => {
    const guarded = new WriteGuardedClient(fake, async () => true, log)
    const po = await fake.download(FARO_PO)
    const meta = await guarded.upload(FARO_PO, new TextEncoder().encode('1700000000001*4@0#0:50.0%'), { rev: po!.rev })
    expect(meta.rev).not.toBe(po!.rev)
    expect(log.entries.find((l) => l.op === 'upload')?.ok).toBe(true)
  })
})

describe('mapLimit', () => {
  it('respeta el límite de concurrencia y el orden', async () => {
    let active = 0
    let peak = 0
    const r = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      active++
      peak = Math.max(peak, active)
      await new Promise((res) => setTimeout(res, 5))
      active--
      return n * 2
    })
    expect(r).toEqual([2, 4, 6, 8, 10, 12, 14])
    expect(peak).toBe(3)
  })
})

/** `.an` inventado con `n` subrayados. */
function anBytes(title: string, texts: string[]) {
  const lines = ['1', 'indent:false', 'trim:false']
  texts.forEach((text, i) => {
    lines.push('#', String(10 + i), title, '/sdcard/x.epub', '/sdcard/x.epub', '1', '0', String(i * 100), String(text.length), '-28160', String(1_700_000_000_000 + i), '', '', text, '0', '0', '0')
  })
  return zlibSync(strToU8(lines.join('\n') + '\n'))
}
const CACHE = '/Apps/Books/.Moon+/Cache'

describe('LibraryService.listAllAnnotations', () => {
  it('devuelve un elemento por .an con subrayados, con el título que guarda Moon+', async () => {
    fake.putFile(`${CACHE}/el faro del norte - lucía martín.epub.an`, anBytes('El faro del norte', ['uno', 'dos']))
    fake.putFile(`${CACHE}/vacío.epub.an`, anBytes('Vacío', []))
    const list = await service().listAllAnnotations()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      source: 'dropbox',
      bookKey: 'el faro del norte - lucía martín.epub',
      bookTitle: 'El faro del norte',
    })
    expect(list[0]!.annotations.map((a) => a.text)).toEqual(['uno', 'dos'])
  })

  it('solo vuelve a descargar los .an que han cambiado (rev)', async () => {
    const path = `${CACHE}/el faro del norte - lucía martín.epub.an`
    fake.putFile(path, anBytes('El faro', ['uno']))
    const s = service()
    await s.listAllAnnotations()
    const before = downloads().filter((p) => p?.endsWith('.an')).length
    await s.listAllAnnotations()
    expect(downloads().filter((p) => p?.endsWith('.an')).length).toBe(before)
    fake.putFile(path, anBytes('El faro', ['uno', 'dos']))
    const list = await s.listAllAnnotations()
    expect(downloads().filter((p) => p?.endsWith('.an')).length).toBe(before + 1)
    expect(list[0]!.annotations).toHaveLength(2)
  })

  it('omite los .an ilegibles sin fallar', async () => {
    fake.putFile(`${CACHE}/roto.epub.an`, 'no es zlib')
    fake.putFile(`${CACHE}/bueno.epub.an`, anBytes('Bueno', ['hola']))
    const list = await service().listAllAnnotations()
    expect(list.map((b) => b.bookKey)).toEqual(['bueno.epub'])
  })
})
describe('LibraryService.browse', () => {
  it('lista la raíz y cualquier carpeta: carpetas primero, libros marcados', async () => {
    fake.putFile('/Libros/Ensayo/Tratado.pdf', 'x')
    fake.putFile('/Libros/Ensayo/notas.txt', 'x')
    fake.putFile('/Libros/Ensayo/Capítulo 10.epub', 'x')
    fake.putFile('/Libros/Ensayo/Capítulo 2.epub', 'x')
    fake.putFile('/Libros/Ensayo/Sub/otro.mobi', 'x')
    const s = service()

    const root = await s.browse('')
    expect(root.path).toBe('')
    expect(root.entries.filter((e) => e.kind === 'folder').map((e) => e.name)).toEqual(['Apps', 'Libros'])

    const ensayo = await s.browse('/Libros/Ensayo/')
    expect(ensayo.path).toBe('/Libros/Ensayo')
    expect(ensayo.entries.map((e) => [e.name, e.kind])).toEqual([
      ['Sub', 'folder'],
      ['Capítulo 2.epub', 'book'], // orden natural: 2 antes que 10
      ['Capítulo 10.epub', 'book'],
      ['notas.txt', 'file'],
      ['Tratado.pdf', 'book'],
    ])
    expect(ensayo.entries.find((e) => e.name === 'Tratado.pdf')).toMatchObject({ path: '/Libros/Ensayo/Tratado.pdf', size: 1 })
  })

  it('"/" equivale a la raíz y una carpeta inexistente da un error claro', async () => {
    expect((await service().browse('/')).path).toBe('')
    await expect(service().browse('/No existe')).rejects.toThrow(/ya no existe/)
  })

  it('un libro de cualquier carpeta se abre igual que los de /Apps/Books', async () => {
    fake.putFile('/Libros/Ensayo/Libro.epub', 'contenido')
    const book = await service().open('/Libros/Ensayo/Libro.epub')
    expect(book).toMatchObject({ filename: 'Libro.epub', dropboxPath: '/Libros/Ensayo/Libro.epub' })
  })
})
const BACKUP = '/Apps/Books/.Moon+/Backup'

describe('LibraryService: subrayados de los backups .mrpro', () => {
  it('añade los libros sin .an a partir del último backup de cada dispositivo', async () => {
    fake.putFile(`${CACHE}/el faro del norte - lucía martín.epub.an`, anBytes('El faro del norte', ['uno']))
    // El faro también está en el backup, pero manda su .an.
    fake.putFile(`${BACKUP}/2026-11-10 AUTO (SM-X110).mrpro`, await mrproBytes([{ id: 1, file: 'Viejo.epub', text: 'antiguo' }]), { serverModified: Date.parse('2026-11-10T00:00:00Z') })
    fake.putFile(
      `${BACKUP}/2026-11-17 AUTO (SM-X110).mrpro`,
      await mrproBytes([
        { id: 1, file: 'El faro del norte - Lucía Martín.epub', text: 'del backup' },
        { id: 2, file: 'Tablet.epub', title: 'Libro de la tablet', text: 'a' },
        { id: 3, file: 'Común.pdf', text: 'compartido', time: 5 },
      ]),
      { serverModified: Date.parse('2026-11-17T00:00:00Z') },
    )
    fake.putFile(
      `${BACKUP}/2026-11-21 AUTO (SM-S921B).mrpro`,
      await mrproBytes([
        { id: 8, file: 'Común.pdf', text: 'compartido', time: 5, offset: 30 },
        { id: 9, file: 'Común.pdf', text: 'solo móvil' },
      ], 5),
      { serverModified: Date.parse('2026-11-21T00:00:00Z') },
    )
    const s = service()
    const list = await s.listAllAnnotations()
    const byKey = Object.fromEntries(list.map((b) => [b.bookKey, b]))
    expect(Object.keys(byKey).sort()).toEqual(['común.pdf', 'el faro del norte - lucía martín.epub', 'tablet.epub'])
    expect(byKey['el faro del norte - lucía martín.epub']!.annotations.map((a) => a.text)).toEqual(['uno'])
    expect(byKey['el faro del norte - lucía martín.epub']!.origin).toBe('cache')
    expect(byKey['tablet.epub']).toMatchObject({ origin: 'backup', bookTitle: 'Libro de la tablet' })
    expect(byKey['común.pdf']!.annotations.map((a) => a.text).sort()).toEqual(['compartido', 'solo móvil'])
    // El backup antiguo de la tablet no se descarga.
    expect(downloads().some((p) => p?.includes('2026-11-10'))).toBe(false)

    // Los backups no se vuelven a descargar si no cambian.
    const before = downloads().filter((p) => p?.endsWith('.mrpro')).length
    await s.listAllAnnotations()
    expect(downloads().filter((p) => p?.endsWith('.mrpro')).length).toBe(before)

    // El lector también los encuentra para un libro sin .an.
    expect(await s.getAnnotations('Tablet.epub')).toMatchObject({ origin: 'backup', annotations: [{ text: 'a' }] })
    expect(await s.getAnnotations('Nada.epub')).toBeNull()
  })

  it('un backup ilegible no impide ver los .an', async () => {
    fake.putFile(`${CACHE}/bueno.epub.an`, anBytes('Bueno', ['hola']))
    fake.putFile(`${BACKUP}/2026-11-21 AUTO (SM-S921B).mrpro`, 'no es un zip')
    const list = await service().listAllAnnotations()
    expect(list.map((b) => b.bookKey)).toEqual(['bueno.epub'])
    expect(log.entries.some((e) => e.op === 'backup:parse' && !e.ok)).toBe(true)
  })
})
