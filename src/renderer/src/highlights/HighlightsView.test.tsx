// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildHighlightBooks, type HighlightBook } from './highlightsModel'
import { HighlightsView, markMatches } from './HighlightsView'

const books: HighlightBook[] = buildHighlightBooks({
  moon: [
    {
      source: 'dropbox',
      serverModified: '2026-11-20T10:00:00Z',
      bookKey: 'rio.epub',
      bookTitle: 'Río abajo',
      annotations: [
        { id: '1', chapter: 0, subChapter: 0, offset: 0, length: 5, color: -28160, createdAt: 1_700_000_000_000, text: 'El río sonaba', note: '' },
        { id: '2', chapter: 1, subChapter: 0, offset: 9, length: 5, color: -256, createdAt: 1_700_000_100_000, text: 'Otra cita', note: 'Sobre el molino' },
      ],
    },
    {
      source: 'dropbox',
      serverModified: '2026-11-20T10:00:00Z',
      bookKey: 'mar.epub',
      bookTitle: 'El mar',
      annotations: [{ id: '3', chapter: 0, subChapter: 0, offset: 0, length: 5, color: -28160, createdAt: 1_600_000_000_000, text: 'La mar en calma', note: '' }],
    },
  ],
  local: new Map(),
  library: [],
})

function setup(list: HighlightBook[] | null = books, extra: Partial<Parameters<typeof HighlightsView>[0]> = {}) {
  const props = {
    books: list,
    refreshing: false,
    error: null,
    signedOut: false,
    onRefresh: vi.fn(),
    onSignIn: vi.fn(),
    onOpenBook: vi.fn(),
    onOpenQuote: vi.fn(),
    ...extra,
  }
  render(<HighlightsView {...props} />)
  return props
}

describe('HighlightsView', () => {
  beforeEach(() => localStorage.clear())
  afterEach(cleanup)

  it('lista los libros (más reciente primero) y muestra las citas del seleccionado', () => {
    setup()
    expect(screen.getAllByTestId('hl-book').map((b) => b.textContent)).toEqual([
      expect.stringContaining('Río abajo'),
      expect.stringContaining('El mar'),
    ])
    expect(screen.getByTestId('hl-detail-title').textContent).toBe('Río abajo')
    expect(screen.getAllByTestId('quote')).toHaveLength(2)
    expect(screen.getByTestId('quote-note').textContent).toContain('Sobre el molino')

    fireEvent.click(screen.getAllByTestId('hl-book')[1]!)
    expect(screen.getByTestId('hl-detail-title').textContent).toBe('El mar')
    expect(screen.getAllByTestId('quote')).toHaveLength(1)
  })

  it('recuerda el libro seleccionado', () => {
    setup()
    fireEvent.click(screen.getAllByTestId('hl-book')[1]!)
    cleanup()
    setup()
    expect(screen.getByTestId('hl-detail-title').textContent).toBe('El mar')
  })

  it('filtra por "Con nota"', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: /Con nota/ }))
    expect(screen.getAllByTestId('quote')).toHaveLength(1)
  })

  it('busca en citas y notas, y resalta las coincidencias', () => {
    setup()
    fireEvent.change(screen.getByTestId('highlights-search'), { target: { value: 'molino' } })
    expect(screen.getAllByTestId('hl-book')).toHaveLength(1)
    expect(screen.getAllByTestId('quote')).toHaveLength(1)
    expect(screen.getByTestId('quote-note').querySelector('mark')?.textContent).toBe('molino')

    fireEvent.change(screen.getByTestId('highlights-search'), { target: { value: 'nada de esto' } })
    expect(screen.getByTestId('highlights-no-results')).toBeTruthy()
  })

  it('"Ir al texto" y "Abrir libro" avisan con el libro y la cita', () => {
    const p = setup()
    fireEvent.click(within(screen.getAllByTestId('quote')[1]!).getByTestId('quote-open'))
    expect(p.onOpenQuote).toHaveBeenCalledWith(expect.objectContaining({ key: 'rio.epub' }), expect.objectContaining({ annotationId: 'moon:2' }))
    fireEvent.click(screen.getByTestId('hl-open-book'))
    expect(p.onOpenBook).toHaveBeenCalledWith(expect.objectContaining({ key: 'rio.epub' }))
  })

  it('estados: cargando y vacío (con "Conectar con Dropbox" si no hay sesión)', () => {
    setup(null)
    expect(screen.getByText('Cargando subrayados…')).toBeTruthy()
    cleanup()
    const p = setup([], { signedOut: true })
    expect(screen.getByTestId('highlights-empty').textContent).toContain('Aún no hay subrayados')
    fireEvent.click(screen.getByRole('button', { name: 'Conectar con Dropbox' }))
    expect(p.onSignIn).toHaveBeenCalled()
  })
})

describe('markMatches', () => {
  it('resalta sin tener en cuenta acentos ni mayúsculas, conservando el texto original', () => {
    render(<p data-testid="m">{markMatches('El Río y el rio', 'rio')}</p>)
    expect([...screen.getByTestId('m').querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['Río', 'rio'])
    expect(screen.getByTestId('m').textContent).toBe('El Río y el rio')
    cleanup()
  })
})
