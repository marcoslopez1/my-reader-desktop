import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  DownloadResult,
  DropboxAccount,
  DropboxClient,
  DropboxEntry,
  DropboxFileMetadata,
  DropboxFolderMetadata,
  UploadOptions,
} from './client'
import { normalizePath } from './client'
import { dropboxContentHash } from './contentHash'
import { DropboxApiError, DropboxConflictError, DropboxNetworkError } from './errors'

interface FakeFile {
  id: string
  pathDisplay: string
  bytes: Uint8Array
  rev: string
  serverModified: string
  contentHash: string
}

export interface FakeCall {
  method: 'listFolder' | 'getMetadata' | 'download' | 'upload' | 'copy' | 'getCurrentAccount'
  path?: string
}

export interface FakeDropboxOptions {
  /** Reloj inyectable (por defecto `Date.now`). */
  now?: () => number
  accountName?: string
}

const lower = (p: string) => normalizePath(p).toLowerCase()
const parentOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')))
const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const isoSeconds = (ms: number) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z')

/**
 * Dropbox en memoria para tests: revs, `server_modified`, `content_hash` real y conflictos
 * cuando el `rev` no coincide. Nunca escribe en disco (sembrarlo desde una carpeta solo la lee).
 */
export class FakeDropboxClient implements DropboxClient {
  private readonly files = new Map<string, FakeFile>()
  /** Carpetas: path_lower → path_display. La raíz es ''. */
  private readonly folders = new Map<string, string>([['', '']])
  private revCounter = 0x1000
  private idCounter = 1
  private readonly now: () => number
  private readonly accountName: string

  /** Registro de llamadas, para comprobar en los tests qué se descargó. */
  readonly calls: FakeCall[] = []
  /** Si es `true`, todas las operaciones fallan como sin conexión. */
  offline = false

  constructor(options: FakeDropboxOptions = {}) {
    this.now = options.now ?? Date.now
    this.accountName = options.accountName ?? 'Prueba'
  }

  /** Crea un fake con el contenido de `dir` (que representa la raíz de Dropbox). */
  static async fromDirectory(dir: string, options?: FakeDropboxOptions): Promise<FakeDropboxClient> {
    const fake = new FakeDropboxClient(options)
    await fake.seedFromDirectory(dir)
    return fake
  }

  async seedFromDirectory(dir: string, dropboxPath = ''): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const full = join(dir, entry.name)
      const target = `${dropboxPath}/${entry.name}`
      if (entry.isDirectory()) {
        this.ensureFolder(target)
        await this.seedFromDirectory(full, target)
      } else if (entry.isFile()) {
        // `server_modified` = fecha de modificación del fichero, como en Dropbox (la de la subida).
        const { mtimeMs } = await stat(full)
        this.putFile(target, new Uint8Array(await readFile(full)), { serverModified: mtimeMs })
      }
    }
  }

  /** Crea o reemplaza un fichero sin comprobar rev (para preparar escenarios de test). */
  putFile(path: string, bytes: Uint8Array | string, opts: { serverModified?: number } = {}): DropboxFileMetadata {
    const display = normalizePath(path)
    const key = display.toLowerCase()
    this.ensureFolder(parentOf(display))
    const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes
    const prev = this.files.get(key)
    const file: FakeFile = {
      id: prev?.id ?? `id:fake${this.idCounter++}`,
      pathDisplay: prev?.pathDisplay ?? display,
      bytes: data.slice(),
      rev: this.nextRev(),
      serverModified: isoSeconds(opts.serverModified ?? this.now()),
      contentHash: dropboxContentHash(data),
    }
    this.files.set(key, file)
    return this.meta(key, file)
  }

  /** Borra un fichero (para escenarios de test). */
  deleteFile(path: string): void {
    this.files.delete(lower(path))
  }

  /** Contenido actual de un fichero, o `undefined`. */
  readFileBytes(path: string): Uint8Array | undefined {
    return this.files.get(lower(path))?.bytes.slice()
  }

  // ── DropboxClient ──

  async listFolder(path: string, options: { recursive?: boolean } = {}): Promise<DropboxEntry[] | null> {
    this.record('listFolder', path)
    const key = lower(path)
    if (!this.folders.has(key)) return null
    // Como Dropbox: en recursivo, todo lo que cuelga de la carpeta, y la propia carpeta (salvo la raíz).
    const inside = (k: string) => (options.recursive ? key === '' || k.startsWith(key + '/') : parentOf(k) === key)
    const out: DropboxEntry[] = []
    if (options.recursive && key !== '') out.push(this.folderMeta(key, this.folders.get(key)!))
    for (const [k, display] of this.folders) {
      if (k !== '' && k !== key && inside(k)) out.push(this.folderMeta(k, display))
    }
    for (const [k, f] of this.files) {
      if (inside(k)) out.push(this.meta(k, f))
    }
    return out
  }

  async getMetadata(path: string): Promise<DropboxEntry | null> {
    this.record('getMetadata', path)
    const key = lower(path)
    const file = this.files.get(key)
    if (file) return this.meta(key, file)
    const folder = this.folders.get(key)
    if (folder !== undefined && key !== '') return this.folderMeta(key, folder)
    return null
  }

  async download(path: string): Promise<DownloadResult | null> {
    this.record('download', path)
    const key = lower(path)
    const file = this.files.get(key)
    if (!file) return null
    const metadata = this.meta(key, file)
    return {
      bytes: file.bytes.slice(),
      rev: file.rev,
      serverModified: file.serverModified,
      contentHash: file.contentHash,
      metadata,
    }
  }

  async upload(path: string, bytes: Uint8Array, options: UploadOptions): Promise<DropboxFileMetadata> {
    this.record('upload', path)
    if (!options?.rev) throw new Error('upload necesita el rev esperado: nunca se sobrescribe a ciegas')
    const key = lower(path)
    const current = this.files.get(key)
    if (!current || current.rev !== options.rev) {
      throw new DropboxConflictError(path, options.rev, 'path/conflict/file/')
    }
    const hash = dropboxContentHash(bytes)
    // Como Dropbox: subir el mismo contenido no crea un rev nuevo.
    if (hash === current.contentHash) return this.meta(key, current)
    const updated: FakeFile = {
      ...current,
      bytes: bytes.slice(),
      rev: this.nextRev(),
      serverModified: isoSeconds(this.now()),
      contentHash: hash,
    }
    this.files.set(key, updated)
    return this.meta(key, updated)
  }

  async copy(fromPath: string, toPath: string): Promise<DropboxEntry> {
    this.record('copy', fromPath)
    const from = lower(fromPath)
    const to = lower(toPath)
    if (this.files.has(to) || this.folders.has(to)) {
      throw new DropboxApiError(409, '/files/copy_v2', 'to/conflict/file/')
    }
    const file = this.files.get(from)
    if (file) return this.putFile(toPath, file.bytes)
    if (!this.folders.has(from) || from === '') {
      throw new DropboxApiError(409, '/files/copy_v2', 'from_lookup/not_found/')
    }
    const toDisplay = normalizePath(toPath)
    this.ensureFolder(toDisplay)
    for (const [k, d] of [...this.folders]) {
      if (k.startsWith(from + '/')) this.ensureFolder(toDisplay + d.slice(from.length))
    }
    for (const [k, f] of [...this.files]) {
      if (k.startsWith(from + '/')) this.putFile(toDisplay + f.pathDisplay.slice(from.length), f.bytes)
    }
    return this.folderMeta(to, toDisplay)
  }

  async getCurrentAccount(): Promise<DropboxAccount> {
    this.record('getCurrentAccount')
    return { accountId: 'dbid:fake-account', displayName: this.accountName }
  }

  // ── Internos ──

  private record(method: FakeCall['method'], path?: string): void {
    if (this.offline) throw new DropboxNetworkError(new Error('FakeDropbox sin conexión'))
    this.calls.push(path === undefined ? { method } : { method, path })
  }

  private nextRev(): string {
    return (this.revCounter++).toString(16).padStart(9, '0')
  }

  private ensureFolder(path: string): void {
    const display = normalizePath(path)
    if (display === '') return
    const key = display.toLowerCase()
    if (!this.folders.has(key)) {
      this.ensureFolder(parentOf(display))
      this.folders.set(key, display)
    }
  }

  private meta(key: string, f: FakeFile): DropboxFileMetadata {
    return {
      tag: 'file',
      id: f.id,
      name: nameOf(f.pathDisplay),
      pathLower: key,
      pathDisplay: f.pathDisplay,
      rev: f.rev,
      size: f.bytes.length,
      serverModified: f.serverModified,
      clientModified: f.serverModified,
      contentHash: f.contentHash,
    }
  }

  private folderMeta(key: string, display: string): DropboxFolderMetadata {
    return { tag: 'folder', id: `id:folder:${key}`, name: nameOf(display), pathLower: key, pathDisplay: display }
  }
}
