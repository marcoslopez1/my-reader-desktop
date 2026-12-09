// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FolderEntry, FolderListing } from '../../../shared/api'
import type { LibraryItem } from '../library/libraryModel'
import { crumbs, ExploreView } from './ExploreView'

const folder = (path: string): FolderEntry => ({ name: path.split('/').pop()!, path, kind: 'folder' })
const file = (path: string, kind: 'book' | 'file' = 'book'): FolderEntry => ({
  name: path.split('/').pop()!,
  path,
  kind,
  size: 2_500_000,
  serverModified: '2026-11-20T10:00:00Z',
})

const TREE: Record<string, FolderEntry[]> = {
  '': [folder('/Apps'), folder('/Libros')],
  '/Apps': [folder('/Apps/Books')],
  '/Apps/Books': [folder('/Apps/Books/.Moon+'), file('/Apps/Books/El faro.epub')],
  '/Libros': [folder('/Libros/Ensayo'), file('/Libros/leeme.txt', 'file'), file('/Libros/Río abajo.mobi')],
  '/Libros/Ensayo': [],
}

/** Todo lo que cuelga de `path`, como el listado recursivo de Dropbox (sin la propia carpeta). */
const deepOf = (path: string): FolderEntry[] => (TREE[path] ?? []).flatMap((e) => (e.kind === 'folder' ? [e, ...deepOf(e.path)] : [e]))

function setup(extra: Partial<Parameters<typeof ExploreView>[0]> = {}) {
  const listFolder = vi.fn(async (path: string, options?: { recursive?: boolean }): Promise<FolderListing> => {
    if (!(path in TREE)) throw new Error('La carpeta ya no existe en Dropbox')
    return { path, entries: options?.recursive ? deepOf(path) : TREE[path]! }
  })
  const items: LibraryItem[] = [
    { key: 'río abajo.mobi', filename: 'Río abajo.mobi', title: 'Río abajo', author: '', categories: [], favorite: false, progress: 42, lastOpened: 1, added: null, dropboxPath: '/Libros/Río abajo.mobi' },
  ]
  const props = { active: true, signedOut: false, items, onOpen: vi.fn(), onSignIn: vi.fn(), listFolder, ...extra }
  render(<ExploreView {...props} />)
  return props
}

const rows = () => screen.getAllByTestId('file-row').map((r) => r.textContent ?? '')

describe('crumbs', () => {
  it('raíz y rutas anidadas', () => {
    expect(crumbs('')).toEqual([{ name: 'Dropbox', path: '' }])
    expect(crumbs('/Apps/Books')).toEqual([
      { name: 'Dropbox', path: '' },
      { name: 'Apps', path: '/Apps' },
      { name: 'Books', path: '/Apps/Books' },
    ])
  })
})

describe('ExploreView', () => {
  beforeEach(() => localStorage.clear())
  afterEach(cleanup)

  it('empieza en la biblioteca de Moon+ y oculta las carpetas que empiezan por punto', async () => {
    setup()
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(rows()[0]).toContain('El faro.epub')
    fireEvent.click(screen.getByLabelText(/Ocultos/))
    await waitFor(() => expect(rows()).toHaveLength(2))
  })

  it('navega por migas, carpetas y "subir"; abre libros; los otros ficheros solo si se piden', async () => {
    const p = setup()
    await waitFor(() => expect(screen.getAllByTestId('crumb')).toHaveLength(2))
    fireEvent.click(screen.getAllByTestId('crumb')[0]!) // Dropbox (raíz)
    await waitFor(() => expect(rows().map((r) => r.replace(/[^\w ]/g, '').trim())).toEqual(['Apps', 'Libros']))

    fireEvent.click(screen.getAllByTestId('file-row')[1]!) // Libros
    await waitFor(() => expect(rows().some((r) => r.includes('Río abajo.mobi'))).toBe(true))
    expect(rows().some((r) => r.includes('leeme.txt'))).toBe(false)
    // Progreso de un libro ya conocido.
    expect(screen.getByLabelText('Progreso 42 %')).toBeTruthy()

    fireEvent.click(screen.getByLabelText(/Otros ficheros/))
    await waitFor(() => expect(rows().some((r) => r.includes('leeme.txt'))).toBe(true))
    expect(screen.getAllByTestId('file-row').find((r) => r.textContent?.includes('leeme.txt'))!.hasAttribute('disabled')).toBe(true)

    fireEvent.click(screen.getAllByTestId('file-row').find((r) => r.textContent?.includes('Río abajo.mobi'))!)
    expect(p.onOpen).toHaveBeenCalledWith(expect.objectContaining({ path: '/Libros/Río abajo.mobi', kind: 'book' }))

    fireEvent.click(screen.getByTestId('explore-up'))
    await waitFor(() => expect(rows().some((r) => r.includes('Apps'))).toBe(true))
  })

  it('filtra la carpeta sin distinguir acentos y recuerda la carpeta', async () => {
    setup()
    await waitFor(() => expect(screen.getAllByTestId('crumb')).toHaveLength(2))
    fireEvent.click(screen.getAllByTestId('crumb')[0]!)
    await waitFor(() => expect(rows()).toHaveLength(2))
    fireEvent.click(screen.getAllByTestId('file-row')[1]!)
    await waitFor(() => expect(rows().some((r) => r.includes('Ensayo'))).toBe(true))
    fireEvent.change(screen.getByTestId('explore-filter'), { target: { value: 'RIO' } })
    expect(rows()).toHaveLength(1)
    cleanup()
    setup()
    await waitFor(() => expect(screen.getByText('Libros', { selector: '[aria-current="page"]' })).toBeTruthy())
  })

  it('con «Subcarpetas», el filtro busca en todas las subcarpetas y dice dónde está cada resultado', async () => {
    localStorage.setItem('myreader:explore-prefs', JSON.stringify({ path: '' }))
    const p = setup()
    await waitFor(() => expect(rows()).toHaveLength(2))
    fireEvent.change(screen.getByTestId('explore-filter'), { target: { value: 'faro' } })
    expect(screen.getByTestId('explore-empty').textContent).toContain('faro')
    expect(p.listFolder).not.toHaveBeenCalledWith('', { recursive: true })

    fireEvent.click(screen.getByLabelText(/Subcarpetas/))
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(p.listFolder).toHaveBeenCalledWith('', { recursive: true })
    expect(rows()[0]).toContain('El faro.epub')
    expect(screen.getByTestId('file-row-where').textContent).toBe('en Apps › Books')
    fireEvent.click(screen.getAllByTestId('file-row')[0]!)
    expect(p.onOpen).toHaveBeenCalledWith(expect.objectContaining({ path: '/Apps/Books/El faro.epub' }))

    // Lo que cuelga de una carpeta oculta, solo con «Ocultos».
    fireEvent.change(screen.getByTestId('explore-filter'), { target: { value: 'moon' } })
    expect(screen.getByTestId('explore-empty').textContent).toContain('subcarpetas')
    fireEvent.click(screen.getByLabelText(/Ocultos/))
    expect(rows()[0]).toContain('.Moon+')

    // Sin texto en el filtro, se ve la carpeta normal.
    fireEvent.change(screen.getByTestId('explore-filter'), { target: { value: '' } })
    expect(rows().map((r) => r.replace(/[^\w ]/g, '').trim())).toEqual(['Apps', 'Libros'])
  })

  it('carpeta vacía y errores con acciones', async () => {
    localStorage.setItem('myreader:explore-prefs', JSON.stringify({ path: '/Libros/Ensayo' }))
    setup()
    await waitFor(() => expect(screen.getByTestId('explore-empty').textContent).toContain('vacía'))
    cleanup()
    localStorage.setItem('myreader:explore-prefs', JSON.stringify({ path: '/Borrada' }))
    setup()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('ya no existe'))
    fireEvent.click(screen.getByText('Ir a la biblioteca de Moon+'))
    await waitFor(() => expect(rows()[0]).toContain('El faro.epub'))
  })

  it('sin sesión: invita a conectar Dropbox y no lee nada', () => {
    const p = setup({ signedOut: true })
    fireEvent.click(screen.getByRole('button', { name: 'Conectar con Dropbox' }))
    expect(p.onSignIn).toHaveBeenCalled()
    expect(p.listFolder).not.toHaveBeenCalled()
  })
})
