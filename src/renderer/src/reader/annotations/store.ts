import { keysWithPrefix, readJSON, writeJSON } from '../../lib/storage'

/**
 * Anotaciones del lector (subrayados, notas y marcadores).
 *
 * Por ahora solo se guardan en local. La capa de sincronización con Moon+ se enchufará más
 * adelante implementando `AnnotationStore` (o envolviendo a `LocalAnnotationStore`): por eso
 * cada anotación lleva, además del CFI de foliate-js, la posición en el formato de Moon+
 * (`sectionIndex` + `charOffset` + `length`, ver `reader/locator.ts`) y el texto exacto.
 */
export type AnnotationKind = 'highlight' | 'bookmark'

export interface Annotation {
  id: string
  kind: AnnotationKind
  /** CFI de foliate-js: un rango para subrayados, una posición para marcadores. */
  cfi: string
  /** Índice en el spine (el "capítulo" de Moon+). */
  sectionIndex: number
  /** Offset en caracteres desde el inicio del `<body>` de la sección (estrategia de conteo actual). */
  charOffset: number
  /** Longitud del texto subrayado en caracteres (0 en marcadores). */
  length: number
  /** Texto subrayado, o un extracto del principio de la página en marcadores. */
  text: string
  /** Color ARGB con signo (formato de Moon+). */
  color: number
  /** Texto de la nota ('' si no tiene). */
  note: string
  /** Título del capítulo donde está, para el panel. */
  chapter?: string
  createdAt: number
  updatedAt: number
  /** `moon`: subrayado leído del `.an` de Moon+ (solo lectura, no se guarda en este almacén). */
  source?: 'moon'
}

export type NewAnnotation = Omit<Annotation, 'id' | 'createdAt' | 'updatedAt'> &
  Partial<Pick<Annotation, 'id' | 'createdAt' | 'updatedAt'>>

export type AnnotationPatch = Partial<Pick<Annotation, 'color' | 'note' | 'text' | 'chapter'>>

export interface AnnotationStore {
  list(bookKey: string): Promise<Annotation[]>
  add(bookKey: string, annotation: NewAnnotation): Promise<Annotation>
  update(bookKey: string, id: string, patch: AnnotationPatch): Promise<Annotation | null>
  remove(bookKey: string, id: string): Promise<boolean>
  /** Avisa cuando cambian las anotaciones de un libro. Devuelve la función para darse de baja. */
  subscribe(bookKey: string, listener: (list: Annotation[]) => void): () => void
  /** Todas las anotaciones de todos los libros (para la vista "Subrayados"), por clave de libro. */
  listAll(): Promise<Map<string, Annotation[]>>
}

/**
 * Clave de un libro para las anotaciones: el nombre de fichero en minúsculas, igual que Moon+
 * nombra sus `.po`/`.an` (`cartas ii.epub.an`).
 */
export const bookKeyOf = (filename: string): string => filename.toLowerCase()

/** Orden de lectura: por sección y offset; a igualdad, por fecha de creación. */
export function compareAnnotations(a: Annotation, b: Annotation): number {
  return a.sectionIndex - b.sectionIndex || a.charOffset - b.charOffset || a.createdAt - b.createdAt
}

/** Prefijo de las claves de `localStorage` (`annotations:<libro>`). */
const PREFIX = 'annotations:'

let counter = 0
const newId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Almacén en memoria; con `persist` guarda cada libro en `localStorage`. */
export class LocalAnnotationStore implements AnnotationStore {
  #cache = new Map<string, Annotation[]>()
  #listeners = new Map<string, Set<(list: Annotation[]) => void>>()
  readonly #persist: boolean
  readonly #now: () => number

  constructor(opts: { persist?: boolean; now?: () => number } = {}) {
    this.#persist = opts.persist ?? true
    this.#now = opts.now ?? Date.now
  }

  #key(bookKey: string) {
    return PREFIX + bookKey
  }

  #get(bookKey: string): Annotation[] {
    let list = this.#cache.get(bookKey)
    if (!list) {
      const raw = this.#persist ? readJSON<unknown>(this.#key(bookKey), []) : []
      list = Array.isArray(raw) ? (raw.filter(isAnnotation) as Annotation[]) : []
      this.#cache.set(bookKey, list)
    }
    return list
  }

  #set(bookKey: string, list: Annotation[]) {
    list.sort(compareAnnotations)
    this.#cache.set(bookKey, list)
    if (this.#persist) writeJSON(this.#key(bookKey), list)
    const snapshot = list.slice()
    for (const l of this.#listeners.get(bookKey) ?? []) l(snapshot)
  }

  async list(bookKey: string): Promise<Annotation[]> {
    return this.#get(bookKey).slice()
  }

  async add(bookKey: string, a: NewAnnotation): Promise<Annotation> {
    const now = this.#now()
    const annotation: Annotation = {
      ...a,
      id: a.id ?? newId(),
      createdAt: a.createdAt ?? now,
      updatedAt: a.updatedAt ?? now,
    }
    this.#set(bookKey, [...this.#get(bookKey).filter((x) => x.id !== annotation.id), annotation])
    return annotation
  }

  async update(bookKey: string, id: string, patch: AnnotationPatch): Promise<Annotation | null> {
    const list = this.#get(bookKey)
    const old = list.find((x) => x.id === id)
    if (!old) return null
    const updated: Annotation = { ...old, ...patch, updatedAt: this.#now() }
    this.#set(
      bookKey,
      list.map((x) => (x.id === id ? updated : x)),
    )
    return updated
  }

  async remove(bookKey: string, id: string): Promise<boolean> {
    const list = this.#get(bookKey)
    if (!list.some((x) => x.id === id)) return false
    this.#set(
      bookKey,
      list.filter((x) => x.id !== id),
    )
    return true
  }

  async listAll(): Promise<Map<string, Annotation[]>> {
    const keys = new Set(this.#cache.keys())
    if (this.#persist) for (const k of keysWithPrefix(PREFIX)) keys.add(k.slice(PREFIX.length))
    const out = new Map<string, Annotation[]>()
    for (const k of keys) {
      const list = this.#get(k)
      if (list.length) out.set(k, list.slice())
    }
    return out
  }

  subscribe(bookKey: string, listener: (list: Annotation[]) => void): () => void {
    let set = this.#listeners.get(bookKey)
    if (!set) this.#listeners.set(bookKey, (set = new Set()))
    set.add(listener)
    return () => set.delete(listener)
  }
}

function isAnnotation(x: unknown): boolean {
  if (!x || typeof x !== 'object') return false
  const a = x as Record<string, unknown>
  return (
    typeof a.id === 'string' &&
    (a.kind === 'highlight' || a.kind === 'bookmark') &&
    typeof a.cfi === 'string' &&
    typeof a.sectionIndex === 'number' &&
    typeof a.charOffset === 'number'
  )
}

/** Instancia compartida por la app. */
export const annotationStore: AnnotationStore = new LocalAnnotationStore()
