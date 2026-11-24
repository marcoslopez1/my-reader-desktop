import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

interface IndexEntry {
  contentHash: string
  filename: string
}

/**
 * Caché local de libros en `userData/books`, con el `content_hash` de Dropbox como clave
 * (`<hash><ext>`). Un índice `index.json` relaciona ruta de Dropbox → hash para poder abrir
 * sin conexión el último libro descargado de esa ruta.
 */
export class BookCache {
  private index: Record<string, IndexEntry> | null = null

  constructor(private readonly dir: string) {}

  private fileFor(contentHash: string, filename: string): string {
    if (!/^[0-9a-f]{64}$/.test(contentHash)) throw new Error(`content_hash no válido: ${contentHash}`)
    const ext = extname(filename).toLowerCase().replace(/[^.a-z0-9]/g, '')
    return join(this.dir, contentHash + ext)
  }

  async get(contentHash: string, filename: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.fileFor(contentHash, filename)))
    } catch {
      return null
    }
  }

  async put(dropboxPath: string, contentHash: string, filename: string, bytes: Uint8Array): Promise<void> {
    await mkdir(this.dir, { recursive: true })
    const target = this.fileFor(contentHash, filename)
    const tmp = `${target}.tmp`
    await writeFile(tmp, bytes)
    await rename(tmp, target)
    await this.remember(dropboxPath, { contentHash, filename })
  }

  /** Recuerda que `dropboxPath` corresponde a este hash (sin volver a escribir el libro). */
  async remember(dropboxPath: string, entry: IndexEntry): Promise<void> {
    const index = await this.loadIndex()
    const key = dropboxPath.toLowerCase()
    const prev = index[key]
    if (prev && prev.contentHash === entry.contentHash && prev.filename === entry.filename) return
    index[key] = entry
    await mkdir(this.dir, { recursive: true })
    await writeFile(join(this.dir, 'index.json'), JSON.stringify(index, null, 1), 'utf8')
  }

  /** Último libro descargado de esa ruta (para abrir sin conexión). */
  async getByPath(dropboxPath: string): Promise<{ bytes: Uint8Array; filename: string } | null> {
    const entry = (await this.loadIndex())[dropboxPath.toLowerCase()]
    if (!entry) return null
    const bytes = await this.get(entry.contentHash, entry.filename)
    return bytes ? { bytes, filename: entry.filename } : null
  }

  private async loadIndex(): Promise<Record<string, IndexEntry>> {
    if (this.index) return this.index
    try {
      this.index = JSON.parse(await readFile(join(this.dir, 'index.json'), 'utf8')) as Record<string, IndexEntry>
    } catch {
      this.index = {}
    }
    return this.index
  }
}
