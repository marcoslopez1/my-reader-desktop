import { readFile } from 'node:fs/promises'
import { basename, extname, isAbsolute } from 'node:path'
import { app, dialog, ipcMain, safeStorage, shell } from 'electron'
import type { AuthState, BookAnnotations, FolderListing, LibraryBook, OpenedBook, RemoteAnnotations, RemotePosition } from '../shared/api'
import { BOOK_EXTENSIONS } from './config'
import { findLocalAnnotations, findLocalPosition } from './localPosition'
import { createServices, type Services } from './services'

/** Solo rutas absolutas de libros: desde el renderer solo se leen libros y sus `.po`/`.an`. */
const isBookPath = (p: unknown): p is string =>
  typeof p === 'string' && isAbsolute(p) && BOOK_EXTENSIONS.includes(extname(p).slice(1).toLowerCase())

async function readBook(filePath: string): Promise<OpenedBook> {
  const buf = await readFile(filePath)
  const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
  return { data, filename: basename(filePath), dropboxPath: null, localPath: filePath }
}

async function openLocal(): Promise<OpenedBook | null> {
  // En los tests e2e se abre un fichero fijo sin diálogo.
  const forced = process.env.MYREADER_E2E_OPEN_FILE
  let filePath: string | undefined = forced
  if (!filePath) {
    const result = await dialog.showOpenDialog({
      title: 'Abrir libro',
      properties: ['openFile'],
      filters: [{ name: 'Libros', extensions: BOOK_EXTENSIONS }],
    })
    if (result.canceled) return null
    filePath = result.filePaths[0]
  }
  if (!filePath) return null
  return readBook(filePath)
}

/** Registra los manejadores IPC del contrato `window.api` (src/shared/api.ts). */
export function registerIpc(): void {
  // Los servicios se crean una vez (perezosamente, la primera llamada siembra el FakeDropbox si toca).
  let services: Promise<Services> | null = null
  const get = () =>
    (services ??= createServices({
      userDataDir: app.getPath('userData'),
      secretBox: safeStorage,
      openExternal: (url) => shell.openExternal(url),
    }))

  ipcMain.handle('auth:getState', async (): Promise<AuthState> => (await get()).auth.getState())
  ipcMain.handle('auth:signIn', async (): Promise<AuthState> => (await get()).auth.signIn())
  ipcMain.handle('auth:signOut', async (): Promise<void> => (await get()).auth.signOut())

  ipcMain.handle('library:list', async (): Promise<LibraryBook[]> => {
    const s = await get()
    if (!(await s.auth.isSignedIn())) return []
    return s.library.list()
  })
  ipcMain.handle('library:open', async (_e, path: unknown): Promise<OpenedBook> => {
    if (typeof path !== 'string' || !path) throw new Error('Ruta de libro no válida')
    return (await get()).library.open(path)
  })
  ipcMain.handle('library:openLocal', () => openLocal())
  ipcMain.handle('library:openPath', async (_e, path: unknown): Promise<OpenedBook> => {
    if (!isBookPath(path)) throw new Error('Ruta de libro no válida')
    return readBook(path)
  })
  ipcMain.handle('dropbox:listFolder', async (_e, path: unknown, options: unknown): Promise<FolderListing> => {
    if (typeof path !== 'string' || (path !== '' && !path.startsWith('/'))) throw new Error('Ruta de carpeta no válida')
    const recursive = typeof options === 'object' && options !== null && (options as { recursive?: unknown }).recursive === true
    const s = await get()
    if (!(await s.auth.isSignedIn())) throw new Error('Conecta tu cuenta de Dropbox para explorar sus carpetas')
    return s.library.browse(path, recursive)
  })
  ipcMain.handle('annotations:listAll', async (): Promise<BookAnnotations[]> => {
    const s = await get()
    if (!(await s.auth.isSignedIn())) return []
    return s.library.listAllAnnotations()
  })

  ipcMain.handle('sync:getPosition', async (_e, bookFilename: unknown): Promise<RemotePosition | null> => {
    if (typeof bookFilename !== 'string' || !bookFilename || /[\\/]/.test(bookFilename)) {
      throw new Error('Nombre de libro no válido')
    }
    const s = await get()
    if (!(await s.auth.isSignedIn())) return null
    const pos = await s.library.getPosition(bookFilename)
    return pos && { ...pos, source: 'dropbox' }
  })

  const isFilename = (n: unknown): n is string => typeof n === 'string' && !!n && !/[\\/]/.test(n)

  ipcMain.handle('sync:getLocalPosition', async (_e, bookPath: unknown): Promise<RemotePosition | null> =>
    isBookPath(bookPath) ? findLocalPosition(bookPath) : null,
  )
  ipcMain.handle('sync:getLocalAnnotations', async (_e, bookPath: unknown): Promise<RemoteAnnotations | null> =>
    isBookPath(bookPath) ? findLocalAnnotations(bookPath) : null,
  )
  ipcMain.handle('sync:getAnnotations', async (_e, bookFilename: unknown): Promise<RemoteAnnotations | null> => {
    if (!isFilename(bookFilename)) throw new Error('Nombre de libro no válido')
    const s = await get()
    if (!(await s.auth.isSignedIn())) return null
    return s.library.getAnnotations(bookFilename)
  })
}
