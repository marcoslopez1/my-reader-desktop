import type { SyncLog } from '../log'
import type { DropboxClient, DropboxEntry, DropboxFileMetadata, UploadOptions } from './client'
import { WriteDisabledError } from './errors'

/**
 * Envuelve un `DropboxClient` para que `upload` y `copy` solo funcionen con
 * "Permitir escritura" activado. La app usa siempre el cliente envuelto.
 */
export class WriteGuardedClient implements DropboxClient {
  constructor(
    private readonly inner: DropboxClient,
    private readonly allowWrite: () => Promise<boolean>,
    private readonly log?: SyncLog,
  ) {}

  listFolder(path: string, options?: { recursive?: boolean }) {
    return this.inner.listFolder(path, options)
  }
  getMetadata(path: string) {
    return this.inner.getMetadata(path)
  }
  download(path: string) {
    return this.inner.download(path)
  }
  getCurrentAccount() {
    return this.inner.getCurrentAccount()
  }

  async upload(path: string, bytes: Uint8Array, options: UploadOptions): Promise<DropboxFileMetadata> {
    await this.check('upload', path)
    const run = () => this.inner.upload(path, bytes, options)
    return this.log ? this.log.track('upload', path, run, (m) => `rev ${options.rev} → ${m.rev}`) : run()
  }

  async copy(fromPath: string, toPath: string): Promise<DropboxEntry> {
    await this.check('copy', fromPath)
    const run = () => this.inner.copy(fromPath, toPath)
    return this.log ? this.log.track('copy', fromPath, run, () => `→ ${toPath}`) : run()
  }

  private async check(op: string, path: string): Promise<void> {
    if (await this.allowWrite()) return
    this.log?.write({ op, path, ok: false, error: 'escritura desactivada en Ajustes' })
    throw new WriteDisabledError(path)
  }
}
