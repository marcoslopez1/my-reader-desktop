import { appendFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Una línea del registro de sincronización (JSON por línea). Nunca lleva tokens ni claves. */
export interface SyncLogEntry {
  op: string
  path?: string
  ok: boolean
  ms?: number
  detail?: string
  error?: string
}

export interface SyncLog {
  write(entry: SyncLogEntry): void
  /** Mide una operación y la registra (ok o error). */
  track<T>(op: string, path: string | undefined, fn: () => Promise<T>, detail?: (r: T) => string): Promise<T>
}

/** Quita cualquier cosa con pinta de token por si un mensaje de error lo arrastrara. */
export function redact(text: string): string {
  return text
    .replace(/Bearer\s+[\w.\-~+/=]+/gi, 'Bearer [oculto]')
    .replace(/(access_token|refresh_token|code_verifier|client_id|code)=([^&\s"]+)/gi, '$1=[oculto]')
    .replace(/sl\.[\w\-]{20,}/g, '[token oculto]')
}

/** Registro en `userData/logs/sync.log`. Las escrituras son en segundo plano y en orden. */
export class FileSyncLog implements SyncLog {
  private chain: Promise<void> = Promise.resolve()
  private dirReady = false

  constructor(
    private readonly filePath: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  write(entry: SyncLogEntry): void {
    const line =
      JSON.stringify({
        ts: this.now().toISOString(),
        ...entry,
        ...(entry.error ? { error: redact(entry.error) } : {}),
        ...(entry.detail ? { detail: redact(entry.detail) } : {}),
      }) + '\n'
    this.chain = this.chain
      .then(async () => {
        if (!this.dirReady) {
          await mkdir(dirname(this.filePath), { recursive: true })
          this.dirReady = true
        }
        await appendFile(this.filePath, line, 'utf8')
      })
      .catch(() => undefined)
  }

  track<T>(op: string, path: string | undefined, fn: () => Promise<T>, detail?: (r: T) => string): Promise<T> {
    return trackWith(this, op, path, fn, detail)
  }

  /** Espera a que se hayan escrito las líneas pendientes (tests). */
  flush(): Promise<void> {
    return this.chain
  }
}

/** Registro en memoria (tests) o nulo. */
export class MemorySyncLog implements SyncLog {
  readonly entries: SyncLogEntry[] = []
  write(entry: SyncLogEntry): void {
    this.entries.push(entry)
  }
  track<T>(op: string, path: string | undefined, fn: () => Promise<T>, detail?: (r: T) => string): Promise<T> {
    return trackWith(this, op, path, fn, detail)
  }
}

async function trackWith<T>(
  log: SyncLog,
  op: string,
  path: string | undefined,
  fn: () => Promise<T>,
  detail?: (r: T) => string,
): Promise<T> {
  const start = Date.now()
  try {
    const r = await fn()
    log.write({ op, ...(path ? { path } : {}), ok: true, ms: Date.now() - start, ...(detail ? { detail: detail(r) } : {}) })
    return r
  } catch (err) {
    log.write({
      op,
      ...(path ? { path } : {}),
      ok: false,
      ms: Date.now() - start,
      error: `${(err as Error)?.name ?? 'Error'}: ${(err as Error)?.message ?? String(err)}`,
    })
    throw err
  }
}
