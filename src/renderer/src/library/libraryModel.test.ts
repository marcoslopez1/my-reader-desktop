// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import type { LibraryBook } from '../../../shared/api'
import {
  categoriesOf,
  continueReading,
  DEFAULT_QUERY,
  filterAndSort,
  fold,
  mergeLibrary,
  titleFromFilename,
} from './libraryModel'
import { loadRecent, MAX_RECENT, patchRecent, saveRecent, upsertRecent, type RecentBook } from './recentBooks'

const remote = (over: Partial<LibraryBook> & { filename: string }): LibraryBook => ({
  path: `/Apps/Books/${over.filename}`,
  size: 1,
  contentHash: 'h',
  serverModified: '2024-01-01T00:00:00Z',
  ...over,
})

const recent = (over: Partial<RecentBook> & { key: string }): RecentBook => ({
  filename: over.key,
  title: '',
  author: '',
  dropboxPath: null,
  lastOpened: 0,
  progress: 0,
  ...over,
})

const REMOTE: LibraryBook[] = [
  remote({ filename: 'Canción de hielo.epub', title: 'Canción de hielo', author: 'Zapata', categories: ['Fantasía'], progress: 40 }),
  remote({ filename: 'Árbol.epub', author: 'Álvarez', categories: ['Ensayo', 'Fantasía'], favorite: true, serverModified: '2024-03-01T00:00:00Z' }),
  remote({ filename: 'beta.mobi', title: 'Beta', progress: 100 }),
]
const RECENT: RecentBook[] = [
  recent({ key: 'árbol.epub', filename: 'Árbol.epub', title: 'El árbol', lastOpened: 300, progress: 12, cover: 'data:x' }),
  recent({ key: 'local.epub', filename: 'Local.epub', title: 'Libro local', author: 'Bermúdez', lastOpened: 500, progress: 55 }),
  recent({ key: 'beta.mobi', filename: 'beta.mobi', lastOpened: 100, progress: 100 }),
]

describe('mergeLibrary', () => {
  const items = mergeLibrary(REMOTE, RECENT)
  it('une por nombre de fichero sin distinguir mayúsculas', () => {
    expect(items).toHaveLength(4)
    const arbol = items.find((i) => i.key === 'árbol.epub')!
    expect(arbol).toMatchObject({ title: 'El árbol', lastOpened: 300, progress: 12, favorite: true, cover: 'data:x' })
    expect(arbol.dropboxPath).toBe('/Apps/Books/Árbol.epub')
  })
  it('el progreso de Moon+ gana si existe', () => {
    expect(items.find((i) => i.key === 'beta.mobi')!.progress).toBe(100)
  })
  it('incluye los libros solo locales', () => {
    expect(items.find((i) => i.key === 'local.epub')).toMatchObject({ dropboxPath: null, author: 'Bermúdez' })
  })
  it('título desde el nombre de fichero', () => {
    expect(titleFromFilename('Mi libro.v2.epub')).toBe('Mi libro.v2')
  })
})

describe('filterAndSort', () => {
  const items = mergeLibrary(REMOTE, RECENT)
  const titles = (q: Partial<typeof DEFAULT_QUERY>) => filterAndSort(items, { ...DEFAULT_QUERY, ...q }).map((i) => i.title)

  it('recientes: últimos abiertos primero, luego por fecha de Dropbox', () => {
    expect(titles({ sort: 'recientes' })).toEqual(['Libro local', 'El árbol', 'Beta', 'Canción de hielo'])
  })
  it('título (orden español, sin tildes)', () => {
    expect(titles({ sort: 'titulo' })).toEqual(['Beta', 'Canción de hielo', 'El árbol', 'Libro local'])
  })
  it('autor, sin autor al final', () => {
    expect(titles({ sort: 'autor' })).toEqual(['El árbol', 'Libro local', 'Canción de hielo', 'Beta'])
  })
  it('progreso descendente', () => {
    expect(titles({ sort: 'progreso' })).toEqual(['Beta', 'Libro local', 'Canción de hielo', 'El árbol'])
  })
  it('busca sin tildes ni mayúsculas en título, autor y fichero', () => {
    expect(titles({ text: 'CANCION' })).toEqual(['Canción de hielo'])
    expect(titles({ text: 'alvarez' })).toEqual(['El árbol'])
    expect(titles({ text: 'mobi' })).toEqual(['Beta'])
    expect(titles({ text: 'nada de nada' })).toEqual([])
  })
  it('filtra por categoría y favoritos', () => {
    expect(titles({ category: 'Fantasía', sort: 'titulo' })).toEqual(['Canción de hielo', 'El árbol'])
    expect(titles({ favoritesOnly: true })).toEqual(['El árbol'])
  })
  it('categorías ordenadas y sin repetir', () => {
    expect(categoriesOf(items)).toEqual(['Ensayo', 'Fantasía'])
  })
  it('seguir leyendo: abiertos, más recientes primero, incluidos los terminados', () => {
    // "Beta" está al 100 % y sigue apareciendo.
    expect(continueReading(items).map((i) => i.title)).toEqual(['Libro local', 'El árbol', 'Beta'])
  })
  it('seguir leyendo: sin tope de 6, todos los abiertos', () => {
    const many = mergeLibrary(
      [],
      Array.from({ length: 20 }, (_, n) => recent({ key: `l${n}.epub`, title: `L${n}`, lastOpened: n })),
    )
    expect(continueReading(many)).toHaveLength(20)
    expect(continueReading(many, 3).map((i) => i.title)).toEqual(['L19', 'L18', 'L17'])
  })
  it('fold', () => {
    expect(fold('Ñandú ÁRBOL')).toBe('nandu arbol')
  })
})

describe('recientes', () => {
  beforeEach(() => localStorage.clear())

  it('upsert pone el libro el primero y conserva datos', () => {
    let list = upsertRecent([], { key: 'a', filename: 'A.epub', lastOpened: 1 })
    list = upsertRecent(list, { key: 'b', filename: 'B.epub', lastOpened: 2 })
    list = patchRecent(list, 'a', { cfi: 'epubcfi(/6/2)', progress: 33 })
    list = upsertRecent(list, { key: 'a', lastOpened: 3 })
    expect(list.map((r) => r.key)).toEqual(['a', 'b'])
    expect(list[0]).toMatchObject({ filename: 'A.epub', cfi: 'epubcfi(/6/2)', progress: 33, lastOpened: 3 })
  })

  it('limita el número de recientes', () => {
    let list: RecentBook[] = []
    for (let i = 0; i < MAX_RECENT + 5; i++) list = upsertRecent(list, { key: `k${i}` })
    expect(list).toHaveLength(MAX_RECENT)
    expect(list[0]!.key).toBe(`k${MAX_RECENT + 4}`)
  })

  it('persiste en localStorage', () => {
    const list = upsertRecent([], { key: 'a', filename: 'A.epub' })
    saveRecent(list)
    expect(loadRecent()).toEqual(list)
    localStorage.setItem('myreader:recent-books', '"no es lista"')
    expect(loadRecent()).toEqual([])
  })
})
