import { join } from 'node:path'
import { type AuthService, DropboxAuthService, FakeAuthService } from './auth'
import { getDropboxAppKey, getFakeDropboxDir } from './config'
import { type DropboxClient, HttpDropboxClient } from './dropbox/client'
import { FakeDropboxClient } from './dropbox/fake'
import { DropboxSession } from './dropbox/oauth'
import { WriteGuardedClient } from './dropbox/writeGuard'
import { LibraryService } from './library'
import { FileSyncLog, type SyncLog } from './log'
import { SettingsStore } from './settings'
import { BookCache } from './storage/bookCache'
import { type SecretBox, TokenStore } from './storage/tokens'

/** Dependencias de Electron, inyectadas para poder probar todo esto con Node puro. */
export interface PlatformDeps {
  userDataDir: string
  secretBox: SecretBox
  openExternal: (url: string) => Promise<void>
  env?: NodeJS.ProcessEnv
  fetch?: typeof fetch
}

export interface Services {
  auth: AuthService
  library: LibraryService
  settings: SettingsStore
  /** Cliente ya envuelto con el control de "Permitir escritura". */
  client: DropboxClient
  log: SyncLog
  mode: 'dropbox' | 'fake'
}

export async function createServices(deps: PlatformDeps): Promise<Services> {
  const env = deps.env ?? process.env
  const dir = deps.userDataDir
  const log = new FileSyncLog(join(dir, 'logs', 'sync.log'))
  const settings = new SettingsStore(join(dir, 'settings.json'))
  const bookCache = new BookCache(join(dir, 'books'))

  const fakeDir = getFakeDropboxDir(env)
  let raw: DropboxClient
  let auth: AuthService
  if (fakeDir) {
    raw = await FakeDropboxClient.fromDirectory(fakeDir)
    auth = new FakeAuthService('Prueba')
    log.write({ op: 'app:start', ok: true, detail: 'modo FakeDropbox' })
  } else {
    const appKey = getDropboxAppKey(env)
    const store = new TokenStore(join(dir, 'dropbox-tokens.bin'), deps.secretBox)
    const session = new DropboxSession({ appKey, store, ...(deps.fetch ? { fetch: deps.fetch } : {}) })
    raw = new HttpDropboxClient({ tokens: session, ...(deps.fetch ? { fetch: deps.fetch } : {}) })
    auth = new DropboxAuthService({
      appKey,
      session,
      store,
      client: raw,
      openExternal: deps.openExternal,
      log,
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
    })
    log.write({ op: 'app:start', ok: true, detail: appKey ? 'Dropbox' : 'Dropbox (falta DROPBOX_APP_KEY)' })
  }

  const client = new WriteGuardedClient(raw, async () => (await settings.get()).allowWrite, log)
  const library = new LibraryService({ client, bookCache, log, listCachePath: join(dir, 'library.json') })
  return { auth, library, settings, client, log, mode: fakeDir ? 'fake' : 'dropbox' }
}
