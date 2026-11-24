/**
 * Copia en IndexedDB de los libros abiertos desde disco, para poder reabrirlos desde
 * "Seguir leyendo" sin volver a mostrar el diálogo (el renderer no conoce la ruta del fichero).
 * Los libros de Dropbox no se guardan aquí: los cachea el proceso principal.
 */
const DB_NAME = 'myreader-books'
const STORE = 'books'
const MAX_BOOKS = 15

interface CachedBook {
  key: string
  filename: string
  data: ArrayBuffer
  savedAt: number
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode)
        const req = fn(t.objectStore(STORE))
        t.oncomplete = () => {
          db.close()
          resolve(req.result)
        }
        t.onerror = () => {
          db.close()
          reject(t.error)
        }
      }),
  )
}

export async function cacheLocalBook(key: string, filename: string, data: ArrayBuffer): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  try {
    await tx('readwrite', (s) => s.put({ key, filename, data, savedAt: Date.now() } satisfies CachedBook))
    const all = await tx<CachedBook[]>('readonly', (s) => s.getAll() as IDBRequest<CachedBook[]>)
    const old = all.sort((a, b) => b.savedAt - a.savedAt).slice(MAX_BOOKS)
    for (const b of old) await tx('readwrite', (s) => s.delete(b.key))
  } catch (e) {
    console.warn('No se pudo guardar el libro en la caché local', e)
  }
}

export async function getCachedBook(key: string): Promise<{ filename: string; data: ArrayBuffer } | null> {
  if (typeof indexedDB === 'undefined') return null
  try {
    const b = await tx<CachedBook | undefined>('readonly', (s) => s.get(key) as IDBRequest<CachedBook | undefined>)
    return b ? { filename: b.filename, data: b.data } : null
  } catch {
    return null
  }
}

export async function forgetCachedBook(key: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  try {
    await tx('readwrite', (s) => s.delete(key))
  } catch {
    /* nada */
  }
}
