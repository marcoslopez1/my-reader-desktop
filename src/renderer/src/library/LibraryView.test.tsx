// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LibraryItem } from './libraryModel'
import { LibraryView } from './LibraryView'

const item = (over: Partial<LibraryItem> & { key: string; title: string }): LibraryItem => ({
  filename: `${over.key}.epub`,
  author: '',
  categories: [],
  favorite: false,
  progress: null,
  lastOpened: null,
  added: null,
  dropboxPath: null,
  ...over,
})

function setup(items: LibraryItem[], auth: 'signed-out' | 'signed-in' = 'signed-out') {
  const props = {
    items,
    auth: auth === 'signed-out' ? ({ status: 'signed-out' } as const) : ({ status: 'signed-in', accountName: 'Ana' } as const),
    loading: false,
    error: null,
    onDismissError: vi.fn(),
    onOpenLocal: vi.fn(),
    onOpen: vi.fn(),
    onToggleFavorite: vi.fn(),
    onForget: vi.fn(),
    onSignIn: vi.fn(),
    onSignOut: vi.fn(),
  }
  render(<LibraryView {...props} />)
  return props
}

describe('LibraryView', () => {
  beforeEach(() => localStorage.clear())
  afterEach(cleanup)

  it('estado vacío y botones', () => {
    const p = setup([])
    expect(screen.getByTestId('library-empty').textContent).toContain('Todavía no hay libros')
    fireEvent.click(screen.getByTestId('empty-open-local'))
    fireEvent.click(screen.getByTestId('empty-dropbox'))
    expect(p.onOpenLocal).toHaveBeenCalled()
    expect(p.onSignIn).toHaveBeenCalled()
  })

  it('con sesión iniciada el estado vacío no ofrece "Conectar con Dropbox"', () => {
    setup([], 'signed-in')
    expect(screen.queryByTestId('empty-dropbox')).toBeNull()
  })

  it('busca, muestra "Seguir leyendo" y abre', () => {
    const items = [
      item({ key: 'a', title: 'Canción', lastOpened: 5, progress: 10 }),
      item({ key: 'b', title: 'Otro libro', author: 'Pérez' }),
    ]
    const p = setup(items)
    expect(screen.getByTestId('continue-reading').textContent).toContain('Canción')
    expect(screen.getAllByTestId('book-card')).toHaveLength(3) // 1 en "Seguir leyendo" + 2

    fireEvent.change(screen.getByTestId('library-search'), { target: { value: 'perez' } })
    expect(screen.queryByTestId('continue-reading')).toBeNull()
    const cards = screen.getAllByTestId('book-card')
    expect(cards).toHaveLength(1)
    fireEvent.click(cards[0]!.querySelector('button')!)
    expect(p.onOpen).toHaveBeenCalledWith(items[1])

    fireEvent.change(screen.getByTestId('library-search'), { target: { value: 'zzz' } })
    expect(screen.getByTestId('library-no-results')).toBeTruthy()
  })

  it('recuerda el orden elegido', () => {
    setup([item({ key: 'a', title: 'A' })])
    fireEvent.change(screen.getByTestId('library-sort'), { target: { value: 'titulo' } })
    cleanup()
    setup([item({ key: 'a', title: 'A' })])
    expect((screen.getByTestId('library-sort') as HTMLSelectElement).value).toBe('titulo')
  })
})
