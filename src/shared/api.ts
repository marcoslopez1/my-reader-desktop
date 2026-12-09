/**
 * Contrato entre el renderer y el proceso principal (expuesto en `window.api` por el preload).
 * Es el único punto de acoplamiento entre `src/renderer` y `src/main`: cambiarlo con cuidado.
 */

/** Un libro de la biblioteca de Dropbox (`/Apps/Books`). */
export interface LibraryBook {
  /** Ruta en Dropbox, p. ej. `/Apps/Books/Cartas II.epub`. */
  path: string
  /** Nombre de fichero, p. ej. `Cartas II.epub`. */
  filename: string
  size: number
  /** `content_hash` de Dropbox: clave de la caché local. */
  contentHash: string
  serverModified: string
  /** Metadatos de `books.sync`, si Moon+ los tiene. */
  title?: string
  author?: string
  categories?: string[]
  favorite?: boolean
  /** Progreso según el `.po` (0–100), si existe. */
  progress?: number
}

import type { MoonPosition } from '../core/moonplus/types'
export type { MoonPosition }

export interface RemotePosition {
  /** De dónde sale: el `.po` de Dropbox o uno en disco junto al libro abierto en local. */
  source?: 'dropbox' | 'local'
  position: MoonPosition
  /** `server_modified` del `.po` en Dropbox (ISO 8601). */
  serverModified: string
  rev: string
}

/** Un subrayado (o marcador) de Moon+ leído del `.an`, ya decodificado. Solo lectura. */
export interface MoonAnnotation {
  id: string
  chapter: number
  subChapter: number
  offset: number
  length: number
  /** Color ARGB con signo, como lo guarda Moon+. */
  color: number
  createdAt: number
  /** Texto subrayado (los `<BR>` ya convertidos en saltos de línea). */
  text: string
  note: string
}

export interface RemoteAnnotations {
  source: 'dropbox' | 'local'
  /**
   * De qué fichero de Moon+ salen: el `.an` del libro (`cache`, por defecto) o, si el libro no
   * tiene `.an`, la base de datos de los backups `.mrpro` (`backup`).
   */
  origin?: 'cache' | 'backup'
  /** Cuándo lo escribió Moon+ (`server_modified` o fecha de modificación del fichero). */
  serverModified: string
  annotations: MoonAnnotation[]
}

/** Subrayados de Moon+ de un libro de la biblioteca (para la vista "Subrayados"). */
export interface BookAnnotations extends RemoteAnnotations {
  /** Nombre del libro tal como lo usa Moon+ (en minúsculas, sin `.an`), p. ej. `el faro.epub`. */
  bookKey: string
  /** Título que guarda Moon+ en el `.an` (a veces es el nombre de fichero). */
  bookTitle: string
}

/** Una entrada de una carpeta de Dropbox (pestaña "Explorar"). */
export interface FolderEntry {
  name: string
  /** Ruta completa en Dropbox, p. ej. `/Libros/Ensayo/Libro.epub`. */
  path: string
  /** `book`: un fichero que la app sabe abrir; `file`: cualquier otro fichero. */
  kind: 'folder' | 'book' | 'file'
  size?: number
  serverModified?: string
}

export interface FolderListing {
  /** Ruta de la carpeta (`''` = raíz de Dropbox). */
  path: string
  entries: FolderEntry[]
}

export interface OpenedBook {
  /** Fichero listo para foliate-js. */
  data: ArrayBuffer
  filename: string
  /** Ruta en Dropbox, o `null` si se abrió desde disco. */
  dropboxPath: string | null
  /** Ruta en disco si se abrió con "Abrir fichero local…" (para buscar su `.po`), o `null`. */
  localPath?: string | null
}

export type AuthState =
  | { status: 'signed-out' }
  | { status: 'signed-in'; accountName: string }

export interface Api {
  auth: {
    getState(): Promise<AuthState>
    signIn(): Promise<AuthState>
    signOut(): Promise<void>
  }
  library: {
    list(): Promise<LibraryBook[]>
    /** Descarga (o lee de la caché) un libro de Dropbox. */
    open(path: string): Promise<OpenedBook>
    /** Diálogo de abrir fichero local; `null` si se cancela. */
    openLocal(): Promise<OpenedBook | null>
    /** Abre de nuevo un libro local por su ruta (p. ej. para saltar a un subrayado). */
    openPath(path: string): Promise<OpenedBook>
  }
  dropbox: {
    /** Contenido de una carpeta de Dropbox (`''` = raíz): carpetas primero, luego por nombre. */
    /** Con `recursive`, también todo lo que hay dentro de sus subcarpetas. */
    listFolder(path: string, options?: { recursive?: boolean }): Promise<FolderListing>
  }
  annotations: {
    /**
     * Subrayados de Moon+ en Dropbox, uno por libro: los `.an` de `Cache/` y, para los libros sin
     * `.an`, los del último backup `.mrpro` de cada dispositivo. `[]` sin sesión.
     */
    listAll(): Promise<BookAnnotations[]>
  }
  sync: {
    /** Lee el `.po` del libro en Dropbox; `null` si no existe. */
    getPosition(bookFilename: string): Promise<RemotePosition | null>
    /** Busca el `.po` de Moon+ junto a un libro abierto desde disco; `null` si no hay. */
    getLocalPosition(bookPath: string): Promise<RemotePosition | null>
    /**
     * Lee el `.an` (subrayados de Moon+) del libro en Dropbox; si no existe, sus subrayados de los
     * backups `.mrpro`; `null` si no hay ninguno.
     */
    getAnnotations(bookFilename: string): Promise<RemoteAnnotations | null>
    /** Busca el `.an` de Moon+ junto a un libro abierto desde disco; `null` si no hay. */
    getLocalAnnotations(bookPath: string): Promise<RemoteAnnotations | null>
  }
}

declare global {
  interface Window {
    api: Api
  }
}
