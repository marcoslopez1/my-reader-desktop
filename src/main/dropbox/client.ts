import {
  DropboxApiError,
  DropboxAuthError,
  DropboxConflictError,
  DropboxNetworkError,
  DropboxRateLimitError,
} from './errors'

// ─── Tipos ────────────────────────────────────────────────────────────────────

export interface DropboxFileMetadata {
  tag: 'file'
  id: string
  name: string
  pathLower: string
  pathDisplay: string
  rev: string
  size: number
  /** ISO 8601, p. ej. `2026-11-22T10:00:00Z`. */
  serverModified: string
  clientModified: string
  contentHash: string
}

export interface DropboxFolderMetadata {
  tag: 'folder'
  id: string
  name: string
  pathLower: string
  pathDisplay: string
}

export interface DropboxDeletedMetadata {
  tag: 'deleted'
  name: string
  pathLower: string
  pathDisplay: string
}

export type DropboxEntry = DropboxFileMetadata | DropboxFolderMetadata | DropboxDeletedMetadata

export interface DownloadResult {
  bytes: Uint8Array
  rev: string
  serverModified: string
  contentHash: string
  metadata: DropboxFileMetadata
}

export interface DropboxAccount {
  accountId: string
  displayName: string
}

export interface UploadOptions {
  /**
   * `rev` esperado del fichero en Dropbox. Obligatorio: la subida usa siempre
   * `WriteMode.update(rev)` y falla con `DropboxConflictError` si alguien lo cambió.
   */
  rev: string
}

/** Operaciones de Dropbox que usa la app. Lo implementan `HttpDropboxClient` y `FakeDropboxClient`. */
export interface DropboxClient {
  /**
   * Lista una carpeta (con paginación). `null` si no existe. Con `recursive`, también todo lo que
   * hay dentro de sus subcarpetas (Dropbox incluye además la propia carpeta).
   */
  listFolder(path: string, options?: { recursive?: boolean }): Promise<DropboxEntry[] | null>
  /** `null` si no existe. */
  getMetadata(path: string): Promise<DropboxEntry | null>
  /** `null` si no existe. */
  download(path: string): Promise<DownloadResult | null>
  /** Sube en modo update con `rev` (sin autorename, strict_conflict). Nunca sobrescribe a ciegas. */
  upload(path: string, bytes: Uint8Array, options: UploadOptions): Promise<DropboxFileMetadata>
  /** Copia un fichero o carpeta (para copias de seguridad). Falla si el destino existe. */
  copy(fromPath: string, toPath: string): Promise<DropboxEntry>
  getCurrentAccount(): Promise<DropboxAccount>
}

/** De dónde saca el cliente el token de acceso. */
export interface AccessTokenProvider {
  /** Token válido (renovado si está a punto de caducar). */
  getAccessToken(): Promise<string>
  /** Fuerza la renovación tras un 401. */
  refreshAccessToken(): Promise<string>
}

// ─── Utilidades ───────────────────────────────────────────────────────────────

/**
 * Codifica el JSON de la cabecera `Dropbox-API-Arg`. Las cabeceras HTTP solo admiten ASCII,
 * así que Dropbox exige escapar como `\uXXXX` todo carácter >= 0x7F (p. ej. "maría").
 * Los caracteres fuera del BMP salen como dos `\uXXXX` (pares sustitutos), que es lo correcto en JSON.
 */
export function encodeApiArg(arg: unknown): string {
  return JSON.stringify(arg).replace(
    /[\u007f-￿]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  )
}

/** Dropbox representa la raíz como cadena vacía. */
export function normalizePath(path: string): string {
  if (path === '/' || path === '') return ''
  return path.startsWith('/') || path.startsWith('id:') ? path : `/${path}`
}

interface RawMetadata {
  '.tag': string
  id?: string
  name: string
  path_lower?: string
  path_display?: string
  rev?: string
  size?: number
  server_modified?: string
  client_modified?: string
  content_hash?: string
}

export function parseMetadata(raw: RawMetadata): DropboxEntry {
  const common = {
    name: raw.name,
    pathLower: raw.path_lower ?? raw.name.toLowerCase(),
    pathDisplay: raw.path_display ?? raw.name,
  }
  if (raw['.tag'] === 'file') {
    return {
      tag: 'file',
      id: raw.id ?? '',
      ...common,
      rev: raw.rev ?? '',
      size: raw.size ?? 0,
      serverModified: raw.server_modified ?? '',
      clientModified: raw.client_modified ?? '',
      contentHash: raw.content_hash ?? '',
    }
  }
  if (raw['.tag'] === 'folder') return { tag: 'folder', id: raw.id ?? '', ...common }
  return { tag: 'deleted', ...common }
}

const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// ─── Cliente HTTP ─────────────────────────────────────────────────────────────

export interface HttpDropboxClientOptions {
  tokens: AccessTokenProvider
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  /** Reintentos ante 429/503 (por defecto 4). */
  maxRetries?: number
  /** Espera máxima por reintento, en ms (por defecto 60 s). */
  maxRetryDelayMs?: number
  apiBase?: string
  contentBase?: string
}

type Style = 'rpc' | 'download' | 'upload'

interface CallResult {
  response: Response
}

export class HttpDropboxClient implements DropboxClient {
  private readonly fetchImpl: typeof fetch
  private readonly sleep: (ms: number) => Promise<void>
  private readonly maxRetries: number
  private readonly maxRetryDelayMs: number
  private readonly apiBase: string
  private readonly contentBase: string

  constructor(private readonly options: HttpDropboxClientOptions) {
    this.fetchImpl = options.fetch ?? ((...args) => globalThis.fetch(...args))
    this.sleep = options.sleep ?? sleepMs
    this.maxRetries = options.maxRetries ?? 4
    this.maxRetryDelayMs = options.maxRetryDelayMs ?? 60_000
    this.apiBase = options.apiBase ?? 'https://api.dropboxapi.com/2'
    this.contentBase = options.contentBase ?? 'https://content.dropboxapi.com/2'
  }

  async listFolder(path: string, options: { recursive?: boolean } = {}): Promise<DropboxEntry[] | null> {
    let page: { entries: RawMetadata[]; cursor: string; has_more: boolean }
    try {
      page = await this.rpc('/files/list_folder', {
        path: normalizePath(path),
        recursive: options.recursive ?? false,
        include_deleted: false,
      })
    } catch (err) {
      if (isNotFound(err)) return null
      throw err
    }
    const entries = page.entries.map(parseMetadata)
    while (page.has_more) {
      page = await this.rpc('/files/list_folder/continue', { cursor: page.cursor })
      entries.push(...page.entries.map(parseMetadata))
    }
    return entries
  }

  async getMetadata(path: string): Promise<DropboxEntry | null> {
    try {
      const raw = await this.rpc<RawMetadata>('/files/get_metadata', { path: normalizePath(path) })
      return parseMetadata(raw)
    } catch (err) {
      if (isNotFound(err)) return null
      throw err
    }
  }

  async download(path: string): Promise<DownloadResult | null> {
    let response: Response
    try {
      ;({ response } = await this.call('download', '/files/download', { path: normalizePath(path) }))
    } catch (err) {
      if (isNotFound(err)) return null
      throw err
    }
    const header = response.headers.get('dropbox-api-result')
    if (!header) throw new DropboxApiError(response.status, '/files/download', 'sin cabecera Dropbox-API-Result')
    const metadata = parseMetadata({ '.tag': 'file', ...(JSON.parse(header) as Omit<RawMetadata, '.tag'>) })
    if (metadata.tag !== 'file') throw new DropboxApiError(200, '/files/download', 'no es un fichero')
    const bytes = new Uint8Array(await response.arrayBuffer())
    return {
      bytes,
      rev: metadata.rev,
      serverModified: metadata.serverModified,
      contentHash: metadata.contentHash,
      metadata,
    }
  }

  async upload(path: string, bytes: Uint8Array, options: UploadOptions): Promise<DropboxFileMetadata> {
    if (!options?.rev) throw new Error('upload necesita el rev esperado: nunca se sobrescribe a ciegas')
    const arg = {
      path: normalizePath(path),
      mode: { '.tag': 'update', update: options.rev },
      autorename: false,
      strict_conflict: true,
      mute: true,
    }
    try {
      const { response } = await this.call('upload', '/files/upload', arg, bytes)
      const meta = parseMetadata({ '.tag': 'file', ...((await response.json()) as Omit<RawMetadata, '.tag'>) })
      return meta as DropboxFileMetadata
    } catch (err) {
      if (err instanceof DropboxApiError && err.status === 409 && err.summary.startsWith('path/conflict')) {
        throw new DropboxConflictError(path, options.rev, err.summary)
      }
      throw err
    }
  }

  async copy(fromPath: string, toPath: string): Promise<DropboxEntry> {
    const res = await this.rpc<{ metadata: RawMetadata }>('/files/copy_v2', {
      from_path: normalizePath(fromPath),
      to_path: normalizePath(toPath),
      autorename: false,
      allow_ownership_transfer: false,
    })
    return parseMetadata(res.metadata)
  }

  async getCurrentAccount(): Promise<DropboxAccount> {
    const res = await this.rpc<{ account_id: string; name: { display_name: string } }>(
      '/users/get_current_account',
      null,
    )
    return { accountId: res.account_id, displayName: res.name.display_name }
  }

  // ── Transporte ──

  private async rpc<T>(endpoint: string, arg: unknown): Promise<T> {
    const { response } = await this.call('rpc', endpoint, arg)
    return (await response.json()) as T
  }

  /**
   * Hace la petición con: renovación del token y un reintento ante 401, espera con
   * `Retry-After` ante 429/503, y errores tipados.
   */
  private async call(style: Style, endpoint: string, arg: unknown, body?: Uint8Array): Promise<CallResult> {
    let token = await this.options.tokens.getAccessToken()
    let refreshed = false
    let attempt = 0
    for (;;) {
      const response = await this.send(style, endpoint, arg, body, token)
      if (response.ok) return { response }

      if (response.status === 401 && !refreshed) {
        await drain(response)
        refreshed = true
        token = await this.options.tokens.refreshAccessToken()
        continue
      }
      if (response.status === 401) {
        await drain(response)
        throw new DropboxAuthError()
      }
      if (response.status === 429 || response.status === 503) {
        const delay = await retryDelay(response, attempt)
        if (attempt >= this.maxRetries) throw new DropboxRateLimitError(response.status)
        attempt++
        await this.sleep(Math.min(delay, this.maxRetryDelayMs))
        continue
      }
      throw await apiError(response, endpoint)
    }
  }

  private async send(
    style: Style,
    endpoint: string,
    arg: unknown,
    body: Uint8Array | undefined,
    token: string,
  ): Promise<Response> {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
    let url: string
    let payload: BodyInit | undefined
    if (style === 'rpc') {
      url = this.apiBase + endpoint
      headers['Content-Type'] = 'application/json'
      payload = JSON.stringify(arg)
    } else {
      url = this.contentBase + endpoint
      headers['Dropbox-API-Arg'] = encodeApiArg(arg)
      if (style === 'upload') {
        headers['Content-Type'] = 'application/octet-stream'
        payload = body as BodyInit
      }
    }
    try {
      return await this.fetchImpl(url, { method: 'POST', headers, body: payload })
    } catch (err) {
      throw new DropboxNetworkError(err)
    }
  }
}

async function drain(response: Response): Promise<void> {
  try {
    await response.arrayBuffer()
  } catch {
    // da igual
  }
}

async function retryDelay(response: Response, attempt: number): Promise<number> {
  const header = response.headers.get('retry-after')
  let seconds = header ? Number(header) : NaN
  if (!Number.isFinite(seconds)) {
    try {
      const body = (await response.clone().json()) as { error?: { retry_after?: number } }
      seconds = body.error?.retry_after ?? NaN
    } catch {
      // sin cuerpo JSON
    }
  }
  await drain(response)
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000
  return 1000 * 2 ** attempt
}

async function apiError(response: Response, endpoint: string): Promise<DropboxApiError> {
  const text = await response.text().catch(() => '')
  let summary = text.slice(0, 200) || response.statusText
  let body: unknown
  try {
    body = JSON.parse(text)
    const s = (body as { error_summary?: string }).error_summary
    if (s) summary = s
  } catch {
    // no es JSON
  }
  return new DropboxApiError(response.status, endpoint, summary, body)
}

function isNotFound(err: unknown): boolean {
  return (
    err instanceof DropboxApiError &&
    err.status === 409 &&
    /(^|\/)not_found(\/|$)/.test(err.summary) &&
    /^(path|path_lookup)\//.test(err.summary)
  )
}
