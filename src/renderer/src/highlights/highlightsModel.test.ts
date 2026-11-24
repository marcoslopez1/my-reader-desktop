import type { MoonAnnotation } from '../../../shared/api'
import type { LibraryItem } from '../library/libraryModel'
import type { Annotation } from '../reader/annotations/store'
import {
  bookToMarkdown,
  buildHighlightBooks,
  QUOTE_FILTERS,
  searchBooks,
  sortBooks,
  sortQuotes,
  type MoonBookSource,
} from './highlightsModel'

const moonA = (id: string, chapter: number, offset: number, text: string, extra: Partial<MoonAnnotation> = {}): MoonAnnotation => ({
  id,
  chapter,
  subChapter: 0,
  offset,
  length: text.length,
  color: -28160,
  createdAt: 1_700_000_000_000 + Number(id),
  text,
  note: '',
  ...extra,
})

const src = (bookKey: string, annotations: MoonAnnotation[], serverModified = '2026-11-20T10:00:00Z', bookTitle = ''): MoonBookSource => ({
  source: 'dropbox',
  serverModified,
  annotations,
  bookKey,
  bookTitle,
})

const item = (key: string, extra: Partial<LibraryItem> = {}): LibraryItem => ({
  key,
  filename: key,
  title: key.replace(/\.[^.]+$/, ''),
  author: '',
  categories: [],
  favorite: false,
  progress: null,
  lastOpened: null,
  added: null,
  dropboxPath: null,
  ...extra,
})

const local = (id: string, kind: 'highlight' | 'bookmark', section: number, offset: number, text: string, note = ''): Annotation => ({
  id,
  kind,
  cfi: `epubcfi(/6/${section})`,
  sectionIndex: section,
  charOffset: offset,
  length: text.length,
  text,
  color: -256,
  note,
  createdAt: 1_800_000_000_000 + offset,
  updatedAt: 0,
})

describe('buildHighlightBooks', () => {
  it('agrupa por libro Moon+ y este PC, con título y datos de la biblioteca', () => {
    const books = buildHighlightBooks({
      moon: [src('el faro.epub', [moonA('2', 3, 50, 'segundo'), moonA('1', 1, 10, 'primero', { note: 'ojo' })], undefined, 'el faro.epub')],
      local: new Map([['el faro.epub', [local('L1', 'bookmark', 2, 0, '')]]]),
      library: [item('el faro.epub', { filename: 'El Faro.epub', title: 'El faro del norte', author: 'Lucía', dropboxPath: '/Apps/Books/El Faro.epub' })],
    })
    expect(books).toHaveLength(1)
    const b = books[0]!
    expect(b).toMatchObject({ title: 'El faro del norte', author: 'Lucía', filename: 'El Faro.epub', dropboxPath: '/Apps/Books/El Faro.epub' })
    expect(b.counts).toEqual({ highlights: 2, notes: 1, bookmarks: 1 })
    // Orden del libro: Moon+ por capítulo/offset y después los de este PC.
    expect(b.quotes.map((q) => q.annotationId)).toEqual(['moon:1', 'moon:2', 'L1'])
  })

  it('usa el título de Moon+ si el libro no está en la biblioteca (y no es el nombre de fichero)', () => {
    const [b] = buildHighlightBooks({ moon: [src('cartas.epub', [moonA('1', 0, 0, 'x')], undefined, 'Cartas completas')], local: new Map(), library: [] })
    expect(b!.title).toBe('Cartas completas')
    const [c] = buildHighlightBooks({ moon: [src('otro libro.mobi', [moonA('1', 0, 0, 'x')], undefined, 'otro libro.mobi')], local: new Map(), library: [] })
    expect(c!.title).toBe('otro libro')
  })

  it('si Dropbox y disco tienen el .an del mismo libro, gana el más reciente', () => {
    const [b] = buildHighlightBooks({
      moon: [
        src('a.epub', [moonA('1', 0, 0, 'viejo')], '2026-01-01T00:00:00Z'),
        { ...src('a.epub', [moonA('1', 0, 0, 'nuevo'), moonA('2', 0, 9, 'más')], '2026-06-01T00:00:00Z'), source: 'local' },
      ],
      local: new Map(),
      library: [],
    })
    expect(b!.quotes.map((q) => q.text)).toEqual(['nuevo', 'más'])
  })

  it('omite libros sin anotaciones y ordena por la anotación más reciente', () => {
    const books = buildHighlightBooks({
      moon: [src('viejo.epub', [moonA('1', 0, 0, 'a')]), src('vacio.epub', [])],
      local: new Map([['nuevo.epub', [local('x', 'highlight', 0, 0, 'b')]]]),
      library: [],
    })
    expect(books.map((b) => b.key)).toEqual(['nuevo.epub', 'viejo.epub'])
  })
})

describe('búsqueda, filtros y orden', () => {
  const books = buildHighlightBooks({
    moon: [
      src('rio.epub', [moonA('1', 0, 0, 'El río sonaba'), moonA('2', 0, 5, 'Otra cosa', { note: 'Sobre el MOLINO' })], undefined, 'Río abajo'),
      src('mar.epub', [moonA('3', 0, 0, 'La mar en calma')], undefined, 'El mar'),
    ],
    local: new Map(),
    library: [],
  })

  it('busca sin acentos ni mayúsculas en texto y nota; deja solo las citas que coinciden', () => {
    expect(searchBooks(books, 'rio').map((b) => b.key)).toEqual(['rio.epub']) // título → libro entero
    expect(searchBooks(books, 'rio')[0]!.quotes).toHaveLength(2)
    const r = searchBooks(books, 'molino')
    expect(r.map((b) => b.key)).toEqual(['rio.epub'])
    expect(r[0]!.quotes.map((q) => q.annotationId)).toEqual(['moon:2'])
    expect(searchBooks(books, 'calma').map((b) => b.key)).toEqual(['mar.epub'])
    expect(searchBooks(books, '   ')).toBe(books)
  })

  it('filtros de citas', () => {
    const quotes = books.find((b) => b.key === 'rio.epub')!.quotes
    expect(quotes.filter(QUOTE_FILTERS.notas.test)).toHaveLength(1)
    expect(quotes.filter(QUOTE_FILTERS.marcadores.test)).toHaveLength(0)
  })

  it('orden de libros y de citas', () => {
    expect(sortBooks(books, 'titulo').map((b) => b.title)).toEqual(['El mar', 'Río abajo'])
    expect(sortBooks(books, 'cantidad')[0]!.key).toBe('rio.epub')
    const q = books.find((b) => b.key === 'rio.epub')!.quotes
    expect(sortQuotes(q, 'recientes').map((x) => x.annotationId)).toEqual(['moon:2', 'moon:1'])
  })
})

describe('bookToMarkdown', () => {
  it('cita cada subrayado con su nota y fecha', () => {
    const [b] = buildHighlightBooks({
      moon: [src('a.epub', [moonA('1', 0, 0, 'línea uno\nlínea dos', { note: 'mi nota' })], undefined, 'Un libro')],
      local: new Map(),
      library: [],
    })
    const md = bookToMarkdown(b!)
    expect(md).toContain('# Un libro')
    expect(md).toContain('> línea uno\n> línea dos')
    expect(md).toContain('**Nota:** mi nota')
    expect(md).toContain('· Moon+')
  })
})
