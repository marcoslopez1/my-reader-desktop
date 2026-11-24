import type { AuthState } from '../shared/api'
import type { DropboxClient } from './dropbox/client'
import { DropboxAuthError, DropboxError } from './dropbox/errors'
import { authorizeWithLoopback, type DropboxSession, revokeToken } from './dropbox/oauth'
import type { SyncLog } from './log'
import type { TokenStore } from './storage/tokens'

export interface AuthService {
  getState(): Promise<AuthState>
  signIn(): Promise<AuthState>
  signOut(): Promise<void>
  isSignedIn(): Promise<boolean>
}

export interface DropboxAuthServiceOptions {
  appKey: string | undefined
  session: DropboxSession
  store: TokenStore
  /** Cliente que usa `session` como proveedor de tokens (para leer el nombre de la cuenta). */
  client: DropboxClient
  openExternal: (url: string) => Promise<void>
  log: SyncLog
  fetch?: typeof fetch
  /** Puerto del redirect (por defecto el de config). */
  port?: number
  timeoutMs?: number
}

export class DropboxAuthService implements AuthService {
  private pending: AbortController | null = null

  constructor(private readonly o: DropboxAuthServiceOptions) {}

  async isSignedIn(): Promise<boolean> {
    return (await this.o.session.getTokens()) !== null
  }

  async getState(): Promise<AuthState> {
    const t = await this.o.session.getTokens()
    if (!t) return { status: 'signed-out' }
    return { status: 'signed-in', accountName: t.accountName ?? 'Dropbox' }
  }

  async signIn(): Promise<AuthState> {
    if (!this.o.appKey) {
      throw new DropboxError('Falta DROPBOX_APP_KEY: añádela a .env y vuelve a compilar la app')
    }
    // Si había otro inicio de sesión a medias, se cancela (libera el puerto).
    this.pending?.abort()
    const controller = new AbortController()
    this.pending = controller
    try {
      const tokens = await this.o.log.track('auth:signIn', undefined, () =>
        authorizeWithLoopback({
          appKey: this.o.appKey!,
          openExternal: this.o.openExternal,
          signal: controller.signal,
          ...(this.o.fetch ? { fetch: this.o.fetch } : {}),
          ...(this.o.port !== undefined ? { port: this.o.port } : {}),
          ...(this.o.timeoutMs !== undefined ? { timeoutMs: this.o.timeoutMs } : {}),
        }),
      )
      await this.o.session.setTokens(tokens)
      try {
        const account = await this.o.client.getCurrentAccount()
        await this.o.session.setTokens({ ...tokens, accountId: account.accountId, accountName: account.displayName })
      } catch (err) {
        this.o.log.write({ op: 'auth:account', ok: false, error: String((err as Error).message) })
      }
      return this.getState()
    } finally {
      if (this.pending === controller) this.pending = null
    }
  }

  async signOut(): Promise<void> {
    this.pending?.abort()
    let accessToken: string | undefined
    try {
      accessToken = await this.o.session.getAccessToken()
    } catch (err) {
      if (!(err instanceof DropboxAuthError)) accessToken = (await this.o.session.getTokens())?.accessToken
    }
    const error = await this.o.store.signOut((t) => revokeToken(t, this.o.fetch), accessToken)
    await this.o.session.clear()
    this.o.log.write({ op: 'auth:signOut', ok: true, ...(error ? { detail: `revocación fallida: ${error.message}` } : {}) })
  }
}

/** Sesión simulada para `MYREADER_FAKE_DROPBOX` (tests e2e): empieza con sesión iniciada. */
export class FakeAuthService implements AuthService {
  private signedIn = true
  constructor(private readonly accountName = 'Prueba') {}
  async isSignedIn(): Promise<boolean> {
    return this.signedIn
  }
  async getState(): Promise<AuthState> {
    return this.signedIn ? { status: 'signed-in', accountName: this.accountName } : { status: 'signed-out' }
  }
  async signIn(): Promise<AuthState> {
    this.signedIn = true
    return this.getState()
  }
  async signOut(): Promise<void> {
    this.signedIn = false
  }
}
