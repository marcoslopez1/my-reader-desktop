import { describe, expect, it, vi } from 'vitest'
import { TokenStore, type SecretBox, type StoredTokens } from '../storage/tokens'
import { DropboxAuthError } from './errors'
import {
  authorizeWithLoopback,
  buildAuthorizeUrl,
  codeChallengeS256,
  DropboxSession,
  exchangeCodeForTokens,
  generateCodeVerifier,
} from './oauth'

const APP_KEY = 'clave-de-prueba'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** TokenStore en memoria (SecretBox sin cifrado disponible → solo memoria). */
function memoryStore(): TokenStore {
  const box: SecretBox = {
    isEncryptionAvailable: () => false,
    encryptString: () => Buffer.alloc(0),
    decryptString: () => '',
  }
  return new TokenStore('no-se-usa', box)
}

describe('PKCE', () => {
  it('cumple el vector de prueba de RFC 7636 (apéndice B)', () => {
    expect(codeChallengeS256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    )
  })

  it('genera verificadores válidos y distintos', () => {
    const a = generateCodeVerifier()
    const b = generateCodeVerifier()
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[A-Za-z0-9\-._~]{43,128}$/)
  })
})

describe('URL de autorización', () => {
  it('lleva todos los parámetros de PKCE y offline', () => {
    const url = new URL(
      buildAuthorizeUrl({
        appKey: APP_KEY,
        redirectUri: 'http://127.0.0.1:53682/callback',
        codeChallenge: 'reto',
        state: 'estado',
      }),
    )
    expect(url.origin + url.pathname).toBe('https://www.dropbox.com/oauth2/authorize')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: APP_KEY,
      response_type: 'code',
      code_challenge: 'reto',
      code_challenge_method: 'S256',
      token_access_type: 'offline',
      redirect_uri: 'http://127.0.0.1:53682/callback',
      state: 'estado',
    })
    expect(url.searchParams.has('client_secret')).toBe(false)
  })
})

describe('intercambio de código', () => {
  it('envía code_verifier y redirect_uri, sin secreto', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      jsonResponse({ access_token: 'acc', refresh_token: 'ref', expires_in: 14400, account_id: 'dbid:1' }),
    )
    const t = await exchangeCodeForTokens({
      appKey: APP_KEY,
      code: 'el-codigo',
      codeVerifier: 'verificador',
      redirectUri: 'http://127.0.0.1:53682/callback',
      fetch: fetchMock as unknown as typeof fetch,
      now: () => 1_000,
    })
    expect(t).toEqual({ accessToken: 'acc', refreshToken: 'ref', expiresAt: 1_000 + 14_400_000, accountId: 'dbid:1' })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('https://api.dropboxapi.com/oauth2/token')
    const form = new URLSearchParams(String(init!.body))
    expect(Object.fromEntries(form)).toEqual({
      code: 'el-codigo',
      grant_type: 'authorization_code',
      code_verifier: 'verificador',
      client_id: APP_KEY,
      redirect_uri: 'http://127.0.0.1:53682/callback',
    })
  })
})

describe('servidor loopback', () => {
  /** Lanza el flujo en un puerto libre y devuelve la URL que se habría abierto en el navegador. */
  function start(fetchMock: typeof fetch, timeoutMs = 5_000) {
    let resolveUrl!: (u: URL) => void
    const opened = new Promise<URL>((r) => (resolveUrl = r))
    const result = authorizeWithLoopback({
      appKey: APP_KEY,
      port: 0,
      timeoutMs,
      fetch: fetchMock,
      openExternal: async (u) => resolveUrl(new URL(u)),
    })
    return { opened, result }
  }

  it('valida state, cambia el código por tokens y muestra la página en español', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ access_token: 'acc', refresh_token: 'ref', expires_in: 100 }))
    const { opened, result } = start(fetchMock as unknown as typeof fetch)
    const authUrl = await opened
    const redirect = authUrl.searchParams.get('redirect_uri')!
    expect(redirect).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/)
    const res = await fetch(`${redirect}?code=abc&state=${authUrl.searchParams.get('state')}`)
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Ya puedes volver a la app')
    const tokens = await result
    expect(tokens.accessToken).toBe('acc')
    expect(tokens.refreshToken).toBe('ref')
    // El code_verifier enviado corresponde al code_challenge de la URL.
    const form = new URLSearchParams(String(((fetchMock.mock.calls[0] as unknown[])[1] as RequestInit).body))
    expect(codeChallengeS256(form.get('code_verifier')!)).toBe(authUrl.searchParams.get('code_challenge'))
    expect(form.get('redirect_uri')).toBe(redirect)
  })

  it('rechaza si el state no coincide y no pide tokens', async () => {
    const fetchMock = vi.fn()
    const { opened, result } = start(fetchMock as unknown as typeof fetch)
    const guarded = result.catch((e: unknown) => e)
    const authUrl = await opened
    const res = await fetch(`${authUrl.searchParams.get('redirect_uri')}?code=abc&state=otro`)
    expect(res.status).toBe(400)
    const err = await guarded
    expect(err).toBeInstanceOf(DropboxAuthError)
    expect(String((err as Error).message)).toMatch(/state/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rechaza si el usuario deniega el acceso', async () => {
    const { opened, result } = start(vi.fn() as unknown as typeof fetch)
    const guarded = result.catch((e: unknown) => e)
    const u = await opened
    await fetch(`${u.searchParams.get('redirect_uri')}?error=access_denied&state=${u.searchParams.get('state')}`)
    expect(await guarded).toBeInstanceOf(DropboxAuthError)
  })

  it('agota el tiempo de espera y cierra el servidor', async () => {
    const { opened, result } = start(vi.fn() as unknown as typeof fetch, 50)
    const guarded = result.catch((e: unknown) => e)
    const u = await opened
    const err = await guarded
    expect(String((err as Error).message)).toMatch(/Tiempo de espera/)
    await expect(fetch(u.searchParams.get('redirect_uri')!)).rejects.toThrow()
  })
})

describe('DropboxSession', () => {
  const base: StoredTokens = { accessToken: 'viejo', refreshToken: 'ref', expiresAt: 0, accountName: 'Ana' }

  it('renueva el token antes de que caduque y lo guarda', async () => {
    let now = 1_000_000
    const store = memoryStore()
    await store.save({ ...base, expiresAt: now + 60_000 }) // caduca en 1 min (< margen de 5 min)
    const fetchMock = vi.fn(async () => jsonResponse({ access_token: 'nuevo', expires_in: 14400 }))
    const session = new DropboxSession({ appKey: APP_KEY, store, fetch: fetchMock as unknown as typeof fetch, now: () => now })
    expect(await session.getAccessToken()).toBe('nuevo')
    const form = new URLSearchParams(String(((fetchMock.mock.calls[0] as unknown[])[1] as RequestInit).body))
    expect(Object.fromEntries(form)).toEqual({ grant_type: 'refresh_token', refresh_token: 'ref', client_id: APP_KEY })
    expect((await store.load())?.accessToken).toBe('nuevo')
    expect((await store.load())?.accountName).toBe('Ana')
    // Ya no hace falta renovar.
    now += 1000
    expect(await session.getAccessToken()).toBe('nuevo')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('no renueva si el token sigue vigente', async () => {
    const store = memoryStore()
    await store.save({ ...base, expiresAt: 10 * 3_600_000 })
    const fetchMock = vi.fn()
    const session = new DropboxSession({ appKey: APP_KEY, store, fetch: fetchMock as unknown as typeof fetch, now: () => 0 })
    expect(await session.getAccessToken()).toBe('viejo')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('una sola renovación aunque se pida en paralelo', async () => {
    const store = memoryStore()
    await store.save(base)
    const fetchMock = vi.fn(async () => jsonResponse({ access_token: 'nuevo', expires_in: 14400 }))
    const session = new DropboxSession({ appKey: APP_KEY, store, fetch: fetchMock as unknown as typeof fetch, now: () => 0 })
    const r = await Promise.all([session.refreshAccessToken(), session.refreshAccessToken(), session.getAccessToken()])
    expect(r).toEqual(['nuevo', 'nuevo', 'nuevo'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('si el refresh token está revocado, cierra la sesión', async () => {
    const store = memoryStore()
    await store.save(base)
    const fetchMock = vi.fn(async () => jsonResponse({ error: 'invalid_grant' }, 400))
    const session = new DropboxSession({ appKey: APP_KEY, store, fetch: fetchMock as unknown as typeof fetch, now: () => 0 })
    await expect(session.getAccessToken()).rejects.toBeInstanceOf(DropboxAuthError)
    expect(await session.getTokens()).toBeNull()
    expect(await store.load()).toBeNull()
  })
})
