import { describe, expect, it, vi } from 'vitest'
import { type AccessTokenProvider, encodeApiArg, HttpDropboxClient } from './client'
import { DropboxAuthError, DropboxConflictError, DropboxNetworkError, DropboxRateLimitError } from './errors'

interface Recorded {
  url: string
  headers: Record<string, string>
  body: string
}

type Handler = (req: Recorded, n: number) => Response | Promise<Response>

/** fetch simulado: nunca sale a la red. Registra cada petición. */
function mockFetch(handler: Handler) {
  const calls: Recorded[] = []
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>))
    const body = init?.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : String(init?.body ?? '')
    const rec = { url: String(url), headers, body }
    calls.push(rec)
    return handler(rec, calls.length)
  })
  return { fetch: fn as unknown as typeof fetch, calls }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

function tokens(): AccessTokenProvider & { refreshes: number } {
  const t = {
    refreshes: 0,
    current: 'token-1',
    async getAccessToken() {
      return t.current
    },
    async refreshAccessToken() {
      t.refreshes++
      t.current = `token-${t.refreshes + 1}`
      return t.current
    },
  }
  return t
}

const rawFile = (name: string, extra: Record<string, unknown> = {}) => ({
  '.tag': 'file',
  id: `id:${name}`,
  name,
  path_lower: `/apps/books/${name.toLowerCase()}`,
  path_display: `/Apps/Books/${name}`,
  rev: '015f00000001',
  size: 10,
  server_modified: '2026-11-22T10:00:00Z',
  client_modified: '2026-11-22T10:00:00Z',
  content_hash: 'a'.repeat(64),
  ...extra,
})

describe('Dropbox-API-Arg', () => {
  it('escapa los caracteres no ASCII como \\uXXXX', () => {
    const arg = encodeApiArg({ path: '/Apps/Books/.Moon+/Cache/cuentos de maría y josé.epub.po' })
    expect(arg).toBe('{"path":"/Apps/Books/.Moon+/Cache/cuentos de mar\\u00eda y jos\\u00e9.epub.po"}')
    expect(/^[\x20-\x7e]*$/.test(arg)).toBe(true)
    expect(JSON.parse(arg).path).toContain('maría')
  })

  it('escapa emojis como par sustituto y DEL', () => {
    expect(encodeApiArg({ p: '😀\u007f' })).toBe('{"p":"\\ud83d\\ude00\\u007f"}')
  })

  it('la descarga envía la cabecera escapada', async () => {
    const m = mockFetch(() =>
      new Response('hola', { headers: { 'Dropbox-API-Result': encodeApiArg(rawFile('maría.epub')) } }),
    )
    const c = new HttpDropboxClient({ tokens: tokens(), fetch: m.fetch })
    const r = await c.download('/Apps/Books/maría.epub')
    expect(m.calls[0]!.url).toBe('https://content.dropboxapi.com/2/files/download')
    expect(m.calls[0]!.headers['Dropbox-API-Arg']).toBe('{"path":"/Apps/Books/mar\\u00eda.epub"}')
    expect(m.calls[0]!.headers.Authorization).toBe('Bearer token-1')
    expect(new TextDecoder().decode(r!.bytes)).toBe('hola')
    expect(r!.metadata.name).toBe('maría.epub')
    expect(r!.rev).toBe('015f00000001')
  })
})

describe('HttpDropboxClient', () => {
  it('pagina list_folder con list_folder/continue', async () => {
    const m = mockFetch((req) => {
      if (req.url.endsWith('/files/list_folder')) {
        expect(JSON.parse(req.body)).toEqual({ path: '/Apps/Books', recursive: false, include_deleted: false })
        return json({ entries: [rawFile('a.epub')], cursor: 'c1', has_more: true })
      }
      const { cursor } = JSON.parse(req.body) as { cursor: string }
      if (cursor === 'c1') return json({ entries: [rawFile('b.epub'), { '.tag': 'folder', name: 'X', id: 'id:x', path_lower: '/apps/books/x', path_display: '/Apps/Books/X' }], cursor: 'c2', has_more: true })
      return json({ entries: [rawFile('c.epub')], cursor: 'c3', has_more: false })
    })
    const c = new HttpDropboxClient({ tokens: tokens(), fetch: m.fetch })
    const entries = await c.listFolder('/Apps/Books')
    expect(entries!.map((e) => `${e.tag}:${e.name}`)).toEqual(['file:a.epub', 'file:b.epub', 'folder:X', 'file:c.epub'])
    expect(m.calls.map((r) => r.url.replace('https://api.dropboxapi.com/2', ''))).toEqual([
      '/files/list_folder',
      '/files/list_folder/continue',
      '/files/list_folder/continue',
    ])
  })

  it('listado recursivo', async () => {
    const m = mockFetch(() => json({ entries: [], cursor: 'c', has_more: false }))
    await new HttpDropboxClient({ tokens: tokens(), fetch: m.fetch }).listFolder('/Libros', { recursive: true })
    expect(JSON.parse(m.calls[0]!.body).recursive).toBe(true)
  })

  it('la raíz se envía como cadena vacía', async () => {
    const m = mockFetch(() => json({ entries: [], cursor: 'c', has_more: false }))
    await new HttpDropboxClient({ tokens: tokens(), fetch: m.fetch }).listFolder('/')
    expect(JSON.parse(m.calls[0]!.body).path).toBe('')
  })

  it('path/not_found → null', async () => {
    const notFound = () => json({ error_summary: 'path/not_found/..', error: { '.tag': 'path', path: { '.tag': 'not_found' } } }, 409)
    const c = new HttpDropboxClient({ tokens: tokens(), fetch: mockFetch(notFound).fetch })
    expect(await c.download('/no.po')).toBeNull()
    expect(await c.getMetadata('/no.po')).toBeNull()
    expect(await c.listFolder('/no')).toBeNull()
  })

  it('ante 401 renueva el token y reintenta una vez', async () => {
    const t = tokens()
    const m = mockFetch((req) =>
      req.headers.Authorization === 'Bearer token-1'
        ? json({ error_summary: 'expired_access_token/', error: { '.tag': 'expired_access_token' } }, 401)
        : json({ account_id: 'dbid:1', name: { display_name: 'Ana' } }),
    )
    const c = new HttpDropboxClient({ tokens: t, fetch: m.fetch })
    expect(await c.getCurrentAccount()).toEqual({ accountId: 'dbid:1', displayName: 'Ana' })
    expect(t.refreshes).toBe(1)
    expect(m.calls.map((r) => r.headers.Authorization)).toEqual(['Bearer token-1', 'Bearer token-2'])
  })

  it('si sigue dando 401 tras renovar, DropboxAuthError (sin bucle)', async () => {
    const t = tokens()
    const m = mockFetch(() => json({ error_summary: 'invalid_access_token/' }, 401))
    const c = new HttpDropboxClient({ tokens: t, fetch: m.fetch })
    await expect(c.getCurrentAccount()).rejects.toBeInstanceOf(DropboxAuthError)
    expect(m.calls).toHaveLength(2)
    expect(t.refreshes).toBe(1)
  })

  it('ante 429 espera Retry-After y reintenta', async () => {
    const sleep = vi.fn(async (_ms: number) => undefined)
    const m = mockFetch((_r, n) =>
      n === 1
        ? json({ error_summary: 'too_many_requests/' }, 429, { 'Retry-After': '3' })
        : n === 2
          ? new Response('', { status: 503 })
          : json({ account_id: 'dbid:1', name: { display_name: 'Ana' } }),
    )
    const c = new HttpDropboxClient({ tokens: tokens(), fetch: m.fetch, sleep })
    await c.getCurrentAccount()
    expect(sleep.mock.calls.map((a) => a[0])).toEqual([3000, 2000]) // Retry-After y luego backoff 2^1 s
    expect(m.calls).toHaveLength(3)
  })

  it('usa retry_after del cuerpo y se rinde tras agotar reintentos', async () => {
    const sleep = vi.fn(async (_ms: number) => undefined)
    const m = mockFetch(() => json({ error_summary: 'too_many_write_operations/', error: { retry_after: 2 } }, 429))
    const c = new HttpDropboxClient({ tokens: tokens(), fetch: m.fetch, sleep, maxRetries: 2 })
    await expect(c.getCurrentAccount()).rejects.toBeInstanceOf(DropboxRateLimitError)
    expect(sleep.mock.calls.map((a) => a[0])).toEqual([2000, 2000])
    expect(m.calls).toHaveLength(3)
  })

  it('fallo de red → DropboxNetworkError', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    await expect(new HttpDropboxClient({ tokens: tokens(), fetch: f }).listFolder('/x')).rejects.toBeInstanceOf(
      DropboxNetworkError,
    )
  })

  it('upload usa modo update con rev, sin autorename y strict_conflict', async () => {
    const m = mockFetch(() => json(rawFile('a.epub.po', { rev: '015f00000002' })))
    const c = new HttpDropboxClient({ tokens: tokens(), fetch: m.fetch })
    const meta = await c.upload('/Apps/Books/.Moon+/Cache/josé.epub.po', new TextEncoder().encode('x'), { rev: '015f00000001' })
    expect(meta.rev).toBe('015f00000002')
    const req = m.calls[0]!
    expect(req.url).toBe('https://content.dropboxapi.com/2/files/upload')
    expect(req.headers['Content-Type']).toBe('application/octet-stream')
    expect(JSON.parse(req.headers['Dropbox-API-Arg']!)).toEqual({
      path: '/Apps/Books/.Moon+/Cache/josé.epub.po',
      mode: { '.tag': 'update', update: '015f00000001' },
      autorename: false,
      strict_conflict: true,
      mute: true,
    })
    expect(req.headers['Dropbox-API-Arg']).toContain('jos\\u00e9')
  })

  it('upload sin rev se niega (nunca sobrescribe)', async () => {
    const m = mockFetch(() => json({}))
    const c = new HttpDropboxClient({ tokens: tokens(), fetch: m.fetch })
    await expect(c.upload('/x', new Uint8Array(), { rev: '' })).rejects.toThrow(/rev/)
    expect(m.calls).toHaveLength(0)
  })

  it('upload con rev desfasado → DropboxConflictError', async () => {
    const m = mockFetch(() =>
      json({ error_summary: 'path/conflict/file/...', error: { '.tag': 'path', reason: { '.tag': 'conflict' } } }, 409),
    )
    const c = new HttpDropboxClient({ tokens: tokens(), fetch: m.fetch })
    await expect(c.upload('/x.po', new Uint8Array([1]), { rev: '1' })).rejects.toBeInstanceOf(DropboxConflictError)
  })
})
