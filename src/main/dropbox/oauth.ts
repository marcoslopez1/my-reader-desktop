import { createHash, randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { OAUTH_PORT, OAUTH_REDIRECT_PATH } from '../config'
import type { StoredTokens, TokenStore } from '../storage/tokens'
import type { AccessTokenProvider } from './client'
import { DropboxAuthError, DropboxError, DropboxNetworkError } from './errors'

/**
 * OAuth 2 con PKCE (S256) contra Dropbox, con redirect a un servidor HTTP temporal en
 * `http://127.0.0.1:53682/callback`. No se usa el App secret.
 */

const AUTHORIZE_URL = 'https://www.dropbox.com/oauth2/authorize'
const TOKEN_URL = 'https://api.dropboxapi.com/oauth2/token'
const REVOKE_URL = 'https://api.dropboxapi.com/2/auth/token/revoke'

// ─── PKCE ─────────────────────────────────────────────────────────────────────

const base64url = (buf: Buffer) => buf.toString('base64url')

/** Verificador PKCE: 64 bytes aleatorios en base64url (86 caracteres, dentro de 43–128). */
export function generateCodeVerifier(): string {
  return base64url(randomBytes(64))
}

/** `code_challenge` S256 = BASE64URL(SHA256(ASCII(code_verifier))) (RFC 7636 §4.2). */
export function codeChallengeS256(verifier: string): string {
  return base64url(createHash('sha256').update(verifier, 'ascii').digest())
}

export function generateState(): string {
  return base64url(randomBytes(24))
}

export interface AuthorizeUrlParams {
  appKey: string
  redirectUri: string
  codeChallenge: string
  state: string
}

export function buildAuthorizeUrl(p: AuthorizeUrlParams): string {
  const url = new URL(AUTHORIZE_URL)
  url.searchParams.set('client_id', p.appKey)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('code_challenge', p.codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('token_access_type', 'offline')
  url.searchParams.set('redirect_uri', p.redirectUri)
  url.searchParams.set('state', p.state)
  return url.toString()
}

// ─── Endpoints de tokens ──────────────────────────────────────────────────────

interface TokenResponse {
  access_token: string
  expires_in: number
  refresh_token?: string
  account_id?: string
}

async function postForm(fetchImpl: typeof fetch, url: string, form: Record<string, string>): Promise<Response> {
  try {
    return await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    })
  } catch (err) {
    throw new DropboxNetworkError(err)
  }
}

async function readOAuthError(res: Response): Promise<string> {
  const text = await res.text().catch(() => '')
  try {
    const j = JSON.parse(text) as { error?: string; error_description?: string }
    return [j.error, j.error_description].filter(Boolean).join(': ') || `HTTP ${res.status}`
  } catch {
    return `HTTP ${res.status}`
  }
}

export interface ExchangeParams {
  appKey: string
  code: string
  codeVerifier: string
  redirectUri: string
  fetch?: typeof fetch
  now?: () => number
}

export async function exchangeCodeForTokens(p: ExchangeParams): Promise<StoredTokens> {
  const now = p.now ?? Date.now
  const res = await postForm(p.fetch ?? globalThis.fetch, TOKEN_URL, {
    code: p.code,
    grant_type: 'authorization_code',
    code_verifier: p.codeVerifier,
    client_id: p.appKey,
    redirect_uri: p.redirectUri,
  })
  if (!res.ok) throw new DropboxAuthError(`Dropbox rechazó el código de autorización (${await readOAuthError(res)})`)
  const j = (await res.json()) as TokenResponse
  if (!j.access_token || !j.refresh_token) {
    throw new DropboxAuthError('Dropbox no devolvió un refresh token (¿falta token_access_type=offline?)')
  }
  return {
    accessToken: j.access_token,
    refreshToken: j.refresh_token,
    expiresAt: now() + j.expires_in * 1000,
    ...(j.account_id ? { accountId: j.account_id } : {}),
  }
}

export interface RefreshParams {
  appKey: string
  refreshToken: string
  fetch?: typeof fetch
  now?: () => number
}

export async function refreshAccessToken(p: RefreshParams): Promise<{ accessToken: string; expiresAt: number }> {
  const now = p.now ?? Date.now
  const res = await postForm(p.fetch ?? globalThis.fetch, TOKEN_URL, {
    grant_type: 'refresh_token',
    refresh_token: p.refreshToken,
    client_id: p.appKey,
  })
  if (res.status === 400 || res.status === 401) {
    throw new DropboxAuthError(`La sesión de Dropbox caducó o se revocó (${await readOAuthError(res)})`)
  }
  if (!res.ok) throw new DropboxError(`Error al renovar el token de Dropbox (${await readOAuthError(res)})`)
  const j = (await res.json()) as TokenResponse
  return { accessToken: j.access_token, expiresAt: now() + j.expires_in * 1000 }
}

/** Revoca el token de acceso (y con él su refresh token). */
export async function revokeToken(accessToken: string, fetchImpl: typeof fetch = globalThis.fetch): Promise<void> {
  let res: Response
  try {
    res = await fetchImpl(REVOKE_URL, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` } })
  } catch (err) {
    throw new DropboxNetworkError(err)
  }
  await res.arrayBuffer().catch(() => undefined)
  // 401: el token ya no era válido; a efectos de cerrar sesión, da igual.
  if (!res.ok && res.status !== 401) throw new DropboxError(`No se pudo revocar el token (HTTP ${res.status})`)
}

// ─── Flujo con servidor loopback ──────────────────────────────────────────────

export interface LoopbackAuthOptions {
  appKey: string
  /** Abre la URL en el navegador del sistema (`shell.openExternal`). */
  openExternal: (url: string) => Promise<void>
  fetch?: typeof fetch
  now?: () => number
  /** Por defecto 53682. Usa 0 en tests para un puerto libre. */
  port?: number
  /** Por defecto 5 minutos. */
  timeoutMs?: number
  signal?: AbortSignal
}

const PAGE_STYLE =
  'body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#222}h1{font-size:1.4rem}'

function page(title: string, text: string): string {
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>My Reader</title><style>${PAGE_STYLE}</style></head><body><h1>${esc(title)}</h1><p>${esc(text)}</p></body></html>`
}

function respond(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' })
  res.end(html)
}

/**
 * Abre el navegador con la página de autorización de Dropbox y espera el redirect en el
 * servidor loopback. Valida `state`, cambia el código por tokens y cierra el servidor.
 */
export function authorizeWithLoopback(opts: LoopbackAuthOptions): Promise<StoredTokens> {
  const verifier = generateCodeVerifier()
  const state = generateState()
  const timeoutMs = opts.timeoutMs ?? 5 * 60_000

  return new Promise<StoredTokens>((resolve, reject) => {
    let settled = false
    let redirectUri = ''
    let timer: NodeJS.Timeout | undefined

    const server = createServer((req, res) => void handle(req, res))

    const finish = (err: Error | null, tokens?: StoredTokens) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      server.close()
      server.closeAllConnections?.()
      if (err) reject(err)
      else resolve(tokens!)
    }
    const onAbort = () => finish(new DropboxAuthError('Inicio de sesión cancelado'))

    async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== OAUTH_REDIRECT_PATH || settled) {
        respond(res, 404, page('No encontrado', 'Esta página no existe.'))
        return
      }
      const q = url.searchParams
      if (q.get('state') !== state) {
        respond(res, 400, page('Respuesta no válida', 'La respuesta de Dropbox no corresponde a este inicio de sesión. Vuelve a intentarlo desde la app.'))
        finish(new DropboxAuthError('La respuesta de Dropbox no es válida (state no coincide)'))
        return
      }
      const error = q.get('error')
      if (error) {
        respond(res, 200, page('Inicio de sesión cancelado', 'No se ha conectado Dropbox. Puedes cerrar esta pestaña y volver a la app.'))
        finish(new DropboxAuthError(`Dropbox no autorizó la app (${error})`))
        return
      }
      const code = q.get('code')
      if (!code) {
        respond(res, 400, page('Respuesta no válida', 'Falta el código de autorización.'))
        finish(new DropboxAuthError('La respuesta de Dropbox no trae código de autorización'))
        return
      }
      try {
        const tokens = await exchangeCodeForTokens({
          appKey: opts.appKey,
          code,
          codeVerifier: verifier,
          redirectUri,
          ...(opts.fetch ? { fetch: opts.fetch } : {}),
          ...(opts.now ? { now: opts.now } : {}),
        })
        respond(res, 200, page('Ya puedes volver a la app', 'Dropbox está conectado con My Reader. Puedes cerrar esta pestaña.'))
        finish(null, tokens)
      } catch (err) {
        respond(res, 500, page('No se pudo iniciar sesión', 'Vuelve a la app e inténtalo de nuevo.'))
        finish(err as Error)
      }
    }

    server.on('error', (err: NodeJS.ErrnoException) => {
      finish(
        err.code === 'EADDRINUSE'
          ? new DropboxAuthError(`El puerto ${opts.port ?? OAUTH_PORT} está ocupado: cierra otros inicios de sesión y vuelve a intentarlo`)
          : err,
      )
    })

    if (opts.signal?.aborted) return onAbort()
    opts.signal?.addEventListener('abort', onAbort)

    server.listen(opts.port ?? OAUTH_PORT, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      redirectUri = `http://127.0.0.1:${port}${OAUTH_REDIRECT_PATH}`
      timer = setTimeout(
        () => finish(new DropboxAuthError('Tiempo de espera agotado esperando la autorización de Dropbox')),
        timeoutMs,
      )
      const authUrl = buildAuthorizeUrl({
        appKey: opts.appKey,
        redirectUri,
        codeChallenge: codeChallengeS256(verifier),
        state,
      })
      opts.openExternal(authUrl).catch((err: unknown) => finish(err instanceof Error ? err : new Error(String(err))))
    })
  })
}

// ─── Sesión: tokens con renovación automática ─────────────────────────────────

export interface DropboxSessionOptions {
  appKey: string | undefined
  store: TokenStore
  fetch?: typeof fetch
  now?: () => number
  /** Renueva si quedan menos de esto para caducar (por defecto 5 min). */
  refreshMarginMs?: number
}

/** Mantiene los tokens en memoria y en el `TokenStore`, renovando antes de que caduquen. */
export class DropboxSession implements AccessTokenProvider {
  private tokens: StoredTokens | null = null
  private loaded = false
  private refreshing: Promise<string> | null = null
  private readonly now: () => number
  private readonly margin: number

  constructor(private readonly opts: DropboxSessionOptions) {
    this.now = opts.now ?? Date.now
    this.margin = opts.refreshMarginMs ?? 5 * 60_000
  }

  async getTokens(): Promise<StoredTokens | null> {
    if (!this.loaded) {
      this.tokens = await this.opts.store.load()
      this.loaded = true
    }
    return this.tokens
  }

  async setTokens(tokens: StoredTokens): Promise<void> {
    this.tokens = tokens
    this.loaded = true
    await this.opts.store.save(tokens)
  }

  async clear(): Promise<void> {
    this.tokens = null
    this.loaded = true
    await this.opts.store.clear()
  }

  async getAccessToken(): Promise<string> {
    const t = await this.getTokens()
    if (!t) throw new DropboxAuthError('No has iniciado sesión en Dropbox')
    if (t.expiresAt - this.now() > this.margin) return t.accessToken
    return this.refreshAccessToken()
  }

  /** Renueva el token (una sola petición aunque se llame en paralelo). */
  refreshAccessToken(): Promise<string> {
    this.refreshing ??= this.doRefresh().finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }

  private async doRefresh(): Promise<string> {
    const t = await this.getTokens()
    if (!t) throw new DropboxAuthError('No has iniciado sesión en Dropbox')
    if (!this.opts.appKey) throw new DropboxAuthError('Falta DROPBOX_APP_KEY en la configuración')
    try {
      const r = await refreshAccessToken({
        appKey: this.opts.appKey,
        refreshToken: t.refreshToken,
        ...(this.opts.fetch ? { fetch: this.opts.fetch } : {}),
        now: this.now,
      })
      await this.setTokens({ ...t, accessToken: r.accessToken, expiresAt: r.expiresAt })
      return r.accessToken
    } catch (err) {
      // Refresh token revocado: la sesión ya no sirve.
      if (err instanceof DropboxAuthError) await this.clear()
      throw err
    }
  }
}
