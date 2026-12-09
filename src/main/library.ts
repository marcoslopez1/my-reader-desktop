import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { cacheFileName, parseBooksSync, parsePo } from '@core/moonplus'
import type { BooksSyncEntry, MoonPosition } from '@core/moonplus/types'
import type { BookAnnotations, FolderEntry, FolderListing, LibraryBook, OpenedBook, RemoteAnnotations, RemotePosition } from '../shared/api'
import { BOOK_EXTENSIONS, BOOKS_FOLDER, BOOKS_SYNC_PATH, MOON_BACKUP_FOLDER, MOON_CACHE_FOLDER, MOON_FOLDER } from './config'
import type { DropboxClient, DropboxEntry, DropboxFileMetadata } from './dropbox/client'
import { dropboxContentHash } from './dropbox/contentHash'
import { DropboxError, DropboxNetworkError } from './dropbox/errors'
import type { SyncLog } from './log'
import { moonAnnotationsFromAn, parseMoonAn } from './moonAnnotations'
import { bookKeyFromPath, extractMrbooksDb, latestBackupPerDevice, mergeBackupBooks, readBackupNotes } from './moonBackup'
import type { BookCache } from './storage/bookCache'

export interface LibraryServiceOptions {
  client: DropboxClient
  bookCache: BookCache
  log: SyncLog
  /** Descargas de `.po` en paralelo (por defecto 6). */
  concurrency?: number
  /** Fichero donde se guarda la última biblioteca para mostrarla sin conexión. */
  listCachePath?: string
}

/** Ejecuta `fn` sobre `items` con como mucho `limit` promesas a la vez. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i]!)
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker))
  return out
}

export function isBookFile(name: string): boolean {
  if (name.startsWith('.')) return false
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return false
  return BOOK_EXTENSIONS.includes(name.slice(dot + 1).toLowerCase())
}

/** Interpreta `favorite` de books.sync. En los datos reales vale "" si no es favorito; el valor exacto de "sí" no está confirmado. */
export function isFavorite(value: string | undefined): boolean {
  if (!value) return false
  const v = value.trim().toLowerCase()
  return v !== '' && v !== 'false' && v !== '0'
}

export function splitCategories(category: string | undefined): string[] {
  return (category ?? '')
    .split('\n')
    .map((c) => c.trim())
    .filter(Boolean)
}

const decoder = new TextDecoder('utf-8')
const toArrayBuffer = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer

interface CachedPosition {
  rev: string
  remote: RemotePosition
}

/**
 * Biblioteca de `/Apps/Books` con metadatos de Moon+ (`books.sync`) y progreso (`.po`),
 * descarga de libros con caché local y lectura de la posición remota. Solo lectura.
 */
export class LibraryService {
  private readonly client: DropboxClient
  private readonly cache: BookCache
  private readonly log: SyncLog
  private readonly concurrency: number
  /** books.sync ya descargado, por rev. */
  private booksSync: { rev: string; byFilename: Map<string, BooksSyncEntry> } | null = null
  /** `.an` ya leídos para la vista "Subrayados", por ruta en minúsculas y rev. */
  private readonly allAnnotations = new Map<string, { rev: string; value: BookAnnotations | null }>()
  /** Backups `.mrpro` ya leídos (libros con subrayados), por ruta en minúsculas y rev. */
  private readonly backups = new Map<string, { rev: string; books: BookAnnotations[] }>()
  /** Subrayados de los últimos backups de todos los dispositivos, ya juntados (`null` si aún no se han leído). */
  private backupBooks: Map<string, BookAnnotations> | null = null
  /** `.po` ya leídos, por ruta en minúsculas (se reutilizan si el rev no cambia). */
  private readonly positions = new Map<string, CachedPosition>()

  constructor(private readonly opts: LibraryServiceOptions) {
    this.client = opts.client
    this.cache = opts.bookCache
    this.log = opts.log
    this.concurrency = opts.concurrency ?? 6
  }

  /** Lista la biblioteca. Sin conexión devuelve la última lista guardada (o lanza si no hay). */
  async list(): Promise<LibraryBook[]> {
    try {
      const books = await this.log.track('library:list', BOOKS_FOLDER, () => this.listOnline(), (r) => `${r.length} libros`)
      await this.saveListCache(books)
      return books
    } catch (err) {
      if (err instanceof DropboxNetworkError) {
        const cached = await this.loadListCache()
        if (cached) {
          this.log.write({ op: 'library:list', ok: true, detail: 'sin conexión: lista guardada' })
          return cached
        }
      }
      throw err
    }
  }

  private async listOnline(): Promise<LibraryBook[]> {
    const [bookEntries, moonEntries, cacheEntries] = await Promise.all([
      this.client.listFolder(BOOKS_FOLDER),
      this.client.listFolder(MOON_FOLDER),
      this.client.listFolder(MOON_CACHE_FOLDER),
    ])
    if (!bookEntries) throw new DropboxError(`No existe la carpeta ${BOOKS_FOLDER} en Dropbox`)

    const files = bookEntries.filter((e): e is DropboxFileMetadata => e.tag === 'file' && isBookFile(e.name))
    files.sort((a, b) => a.name.localeCompare(b.name, 'es'))

    const syncMeta = findFile(moonEntries, 'books.sync')
    const byFilename = await this.loadBooksSync(syncMeta)

    const poByName = new Map<string, DropboxFileMetadata>()
    for (const e of cacheEntries ?? []) if (e.tag === 'file' && e.name.endsWith('.po')) poByName.set(e.name.toLowerCase(), e)

    const progress = await mapLimit(files, this.concurrency, async (f) => {
      const po = poByName.get(cacheFileName(f.name, 'po').toLowerCase())
      if (!po) return undefined
      const pos = await this.readPositionCached(po)
      return pos?.position.percent
    })

    return files.map((f, i): LibraryBook => {
      const meta = byFilename.get(f.name.toLowerCase())
      const book: LibraryBook = {
        path: f.pathDisplay,
        filename: f.name,
        size: f.size,
        contentHash: f.contentHash,
        serverModified: f.serverModified,
      }
      if (meta) {
        if (meta.bookName) book.title = meta.bookName
        if (meta.author) book.author = meta.author
        const cats = splitCategories(meta.category)
        if (cats.length) book.categories = cats
        book.favorite = isFavorite(meta.favorite)
      }
      const p = progress[i]
      if (p !== undefined && Number.isFinite(p)) book.progress = p
      return book
    })
  }

  private async loadBooksSync(meta: DropboxFileMetadata | undefined): Promise<Map<string, BooksSyncEntry>> {
    if (!meta) return new Map()
    if (this.booksSync?.rev === meta.rev) return this.booksSync.byFilename
    const dl = await this.client.download(BOOKS_SYNC_PATH)
    if (!dl) return new Map()
    const byFilename = new Map<string, BooksSyncEntry>()
    try {
      for (const e of parseBooksSync(dl.bytes)) if (e.filename) byFilename.set(e.filename.toLowerCase(), e)
    } catch (err) {
      this.log.write({ op: 'books.sync:parse', path: BOOKS_SYNC_PATH, ok: false, error: String((err as Error).message) })
      return new Map()
    }
    this.booksSync = { rev: dl.rev, byFilename }
    return byFilename
  }

  /** Lee un `.po` reutilizando el resultado si el rev no ha cambiado. */
  private async readPositionCached(meta: DropboxFileMetadata): Promise<RemotePosition | null> {
    const key = meta.pathLower
    const hit = this.positions.get(key)
    if (hit && hit.rev === meta.rev) return hit.remote
    return this.downloadPosition(meta.pathDisplay)
  }

  private async downloadPosition(path: string): Promise<RemotePosition | null> {
    const dl = await this.client.download(path)
    if (!dl) {
      this.positions.delete(path.toLowerCase())
      return null
    }
    let position: MoonPosition
    try {
      position = parsePo(decoder.decode(dl.bytes))
    } catch (err) {
      this.log.write({ op: 'po:parse', path, ok: false, error: String((err as Error).message) })
      return null
    }
    const remote: RemotePosition = { position, serverModified: dl.serverModified, rev: dl.rev }
    this.positions.set(dl.metadata.pathLower || path.toLowerCase(), { rev: dl.rev, remote })
    return remote
  }

  /** Lee la posición de Moon+ de un libro. `null` si no hay `.po`. Sin conexión: la última leída. */
  async getPosition(bookFilename: string): Promise<RemotePosition | null> {
    const path = `${MOON_CACHE_FOLDER}/${cacheFileName(bookFilename, 'po')}`
    try {
      return await this.log.track('po:read', path, () => this.downloadPosition(path), (r) =>
        r ? `rev ${r.rev}, ${r.position.percent}%` : 'no existe',
      )
    } catch (err) {
      if (err instanceof DropboxNetworkError) {
        const hit = this.positions.get(path.toLowerCase())
        if (hit) return hit.remote
        return null
      }
      throw err
    }
  }

  /** Subrayados de Moon+ (`.an`) de un libro. `null` si no hay `.an` o no se puede leer. */
  async getAnnotations(bookFilename: string): Promise<RemoteAnnotations | null> {
    const path = `${MOON_CACHE_FOLDER}/${cacheFileName(bookFilename, 'an')}`
    try {
      return await this.log.track('an:read', path, async () => {
        const dl = await this.client.download(path)
        if (!dl) return this.backupAnnotationsFor(bookFilename)
        const annotations = moonAnnotationsFromAn(dl.bytes)
        return { source: 'dropbox' as const, origin: 'cache' as const, serverModified: dl.serverModified, annotations }
      }, (r) => (r ? `${r.annotations.length} subrayados${r.origin === 'backup' ? ' (backup)' : ''}` : 'no existe'))
    } catch (err) {
      if (err instanceof DropboxNetworkError) return this.backupBooks ? this.backupAnnotationsFor(bookFilename) : null
      this.log.write({ op: 'an:parse', path, ok: false, error: String((err as Error).message) })
      return null
    }
  }

  /** Subrayados de un libro sacados de los backups (para libros sin `.an`). */
  private async backupAnnotationsFor(bookFilename: string): Promise<RemoteAnnotations | null> {
    const books = this.backupBooks ?? (await this.loadBackupBooks().catch(() => null))
    const b = books?.get(bookKeyFromPath(bookFilename))
    if (!b || !b.annotations.length) return null
    return { source: 'dropbox', origin: 'backup', serverModified: b.serverModified, annotations: b.annotations }
  }

  /**
   * Lee el último backup `.mrpro` de cada dispositivo (solo los que han cambiado, por rev) y junta
   * sus subrayados por libro. Los backups ilegibles se omiten. Lanza `DropboxNetworkError` sin conexión.
   */
  private async loadBackupBooks(): Promise<Map<string, BookAnnotations>> {
    return this.log.track('backup:read', MOON_BACKUP_FOLDER, async () => {
      const entries = await this.client.listFolder(MOON_BACKUP_FOLDER)
      const files = latestBackupPerDevice((entries ?? []).filter((e): e is DropboxFileMetadata => e.tag === 'file'))
      const seen = new Set<string>()
      const perDevice = await mapLimit(files, 2, async (f) => {
        seen.add(f.pathLower)
        const hit = this.backups.get(f.pathLower)
        if (hit && hit.rev === f.rev) return hit.books
        let books: BookAnnotations[] = []
        try {
          const dl = await this.client.download(f.pathDisplay)
          if (dl) books = await readBackupNotes(extractMrbooksDb(dl.bytes), dl.serverModified)
        } catch (err) {
          if (err instanceof DropboxNetworkError) throw err
          this.log.write({ op: 'backup:parse', path: f.pathDisplay, ok: false, error: String((err as Error).message) })
        }
        this.backups.set(f.pathLower, { rev: f.rev, books })
        return books
      })
      for (const key of [...this.backups.keys()]) if (!seen.has(key)) this.backups.delete(key)
      const merged = new Map(mergeBackupBooks(perDevice).map((b) => [b.bookKey, b]))
      this.backupBooks = merged
      return merged
    }, (r) => `${r.size} libros con subrayados en los backups`)
  }

  /**
   * Subrayados de Moon+ de todos los libros, para la vista "Subrayados": los `.an` de `Cache/` (uno
   * por libro) y, para los libros que no tienen `.an`, los de los backups `.mrpro` (Moon+ solo
   * escribe el `.an` de los libros que sincroniza; el resto solo está en su base de datos).
   * Solo se descarga lo que ha cambiado (por rev). Sin conexión, lo último leído. Los ficheros
   * ilegibles se omiten.
   */
  async listAllAnnotations(): Promise<BookAnnotations[]> {
    const fromCache = await this.listCacheAnnotations()
    // Libros con un `.an` legible (aunque esté vacío): ese `.an` manda sobre los backups.
    const withAn = new Set([...this.allAnnotations.values()].flatMap((x) => (x.value ? [x.value.bookKey] : [])))
    let backup: Map<string, BookAnnotations> | null
    try {
      backup = await this.loadBackupBooks()
    } catch (err) {
      // Sin conexión, lo último leído; si un backup falla, al menos se muestran los `.an`.
      if (!(err instanceof DropboxNetworkError)) this.log.write({ op: 'backup:read', ok: false, error: String((err as Error).message) })
      backup = this.backupBooks
    }
    const extra = [...(backup?.values() ?? [])].filter((b) => !withAn.has(b.bookKey) && b.annotations.length > 0)
    return [...fromCache, ...extra]
  }

  /** Todos los `.an` de `Cache/` con subrayados. */
  private async listCacheAnnotations(): Promise<BookAnnotations[]> {
    try {
      return await this.log.track('an:listAll', MOON_CACHE_FOLDER, async () => {
        const entries = await this.client.listFolder(MOON_CACHE_FOLDER)
        const files = (entries ?? []).filter((e): e is DropboxFileMetadata => e.tag === 'file' && e.name.toLowerCase().endsWith('.an'))
        const seen = new Set<string>()
        const out = await mapLimit(files, this.concurrency, async (f) => {
          seen.add(f.pathLower)
          const hit = this.allAnnotations.get(f.pathLower)
          if (hit && hit.rev === f.rev) return hit.value
          let value: BookAnnotations | null = null
          try {
            const dl = await this.client.download(f.pathDisplay)
            if (dl) {
              const { bookTitle, annotations } = parseMoonAn(dl.bytes)
              value = {
                source: 'dropbox',
                origin: 'cache',
                serverModified: dl.serverModified,
                annotations,
                bookKey: f.name.slice(0, -'.an'.length).toLowerCase(),
                bookTitle,
              }
            }
          } catch (err) {
            if (err instanceof DropboxNetworkError) throw err
            this.log.write({ op: 'an:parse', path: f.pathDisplay, ok: false, error: String((err as Error).message) })
          }
          this.allAnnotations.set(f.pathLower, { rev: f.rev, value })
          return value
        })
        for (const key of [...this.allAnnotations.keys()]) if (!seen.has(key)) this.allAnnotations.delete(key)
        return out.filter((x): x is BookAnnotations => !!x && x.annotations.length > 0)
      }, (r) => `${r.length} libros con subrayados`)
    } catch (err) {
      if (err instanceof DropboxNetworkError)
        return [...this.allAnnotations.values()].map((x) => x.value).filter((x): x is BookAnnotations => !!x && x.annotations.length > 0)
      throw err
    }
  }

  /**
   * Contenido de cualquier carpeta de Dropbox (pestaña "Explorar"): carpetas primero y después
   * ficheros, por nombre. Los libros se marcan como `book`. Lanza si la carpeta no existe.
   * Con `recursive`, también todo lo que hay en sus subcarpetas (para filtrar en todas ellas).
   */
  async browse(path: string, recursive = false): Promise<FolderListing> {
    const folder = path === '/' ? '' : path.replace(/\/+$/, '')
    const op = recursive ? 'dropbox:browseAll' : 'dropbox:browse'
    return this.log.track(op, folder || '/', async () => {
      const entries = await this.client.listFolder(folder, { recursive })
      if (!entries) throw new DropboxError(`La carpeta ya no existe en Dropbox: ${folder || '/'}`)
      const self = folder.toLowerCase()
      const out: FolderEntry[] = []
      for (const e of entries) {
        if (e.pathLower === self) continue // en recursivo, Dropbox incluye la propia carpeta
        if (e.tag === 'folder') out.push({ name: e.name, path: e.pathDisplay, kind: 'folder' })
        else if (e.tag === 'file') {
          const ext = e.name.includes('.') ? e.name.slice(e.name.lastIndexOf('.') + 1).toLowerCase() : ''
          out.push({
            name: e.name,
            path: e.pathDisplay,
            kind: BOOK_EXTENSIONS.includes(ext) ? 'book' : 'file',
            size: e.size,
            serverModified: e.serverModified,
          })
        }
      }
      const rank = { folder: 0, book: 1, file: 1 } as const
      out.sort((a, b) => rank[a.kind] - rank[b.kind] || a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' }))
      return { path: folder, entries: out }
    }, (r) => `${r.entries.length} entradas`)
  }

  /** Descarga un libro, o lo lee de la caché si ya está (mismo content_hash). Sin conexión, la copia local. */
  async open(path: string): Promise<OpenedBook> {
    try {
      return await this.log.track('book:open', path, () => this.openOnline(path), (r) => r.filename)
    } catch (err) {
      if (err instanceof DropboxNetworkError) {
        const cached = await this.cache.getByPath(path)
        if (cached) {
          this.log.write({ op: 'book:open', path, ok: true, detail: 'sin conexión: copia local' })
          return { data: toArrayBuffer(cached.bytes), filename: cached.filename, dropboxPath: path }
        }
        throw new DropboxError('Sin conexión y el libro no está descargado en este equipo', { cause: err })
      }
      throw err
    }
  }

  private async openOnline(path: string): Promise<OpenedBook> {
    const meta = await this.client.getMetadata(path)
    if (!meta || meta.tag !== 'file') throw new DropboxError(`El libro ya no está en Dropbox: ${path}`)
    const cached = await this.cache.get(meta.contentHash, meta.name)
    if (cached) {
      await this.cache.remember(path, { contentHash: meta.contentHash, filename: meta.name })
      this.log.write({ op: 'book:cache', path, ok: true, detail: 'acierto' })
      return { data: toArrayBuffer(cached), filename: meta.name, dropboxPath: meta.pathDisplay }
    }
    const dl = await this.client.download(path)
    if (!dl) throw new DropboxError(`El libro ya no está en Dropbox: ${path}`)
    const hash = dropboxContentHash(dl.bytes)
    if (dl.contentHash && hash !== dl.contentHash) {
      throw new DropboxError('La descarga del libro está incompleta o dañada (content_hash no coincide)')
    }
    await this.cache.put(path, hash, dl.metadata.name, dl.bytes)
    return { data: toArrayBuffer(dl.bytes), filename: dl.metadata.name, dropboxPath: dl.metadata.pathDisplay }
  }

  private async saveListCache(books: LibraryBook[]): Promise<void> {
    if (!this.opts.listCachePath) return
    try {
      await mkdir(dirname(this.opts.listCachePath), { recursive: true })
      await writeFile(this.opts.listCachePath, JSON.stringify(books), 'utf8')
    } catch {
      // no es crítico
    }
  }

  private async loadListCache(): Promise<LibraryBook[] | null> {
    if (!this.opts.listCachePath) return null
    try {
      return JSON.parse(await readFile(this.opts.listCachePath, 'utf8')) as LibraryBook[]
    } catch {
      return null
    }
  }
}

function findFile(entries: DropboxEntry[] | null, name: string): DropboxFileMetadata | undefined {
  return entries?.find((e): e is DropboxFileMetadata => e.tag === 'file' && e.name.toLowerCase() === name)
}
