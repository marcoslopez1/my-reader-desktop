// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppHeader, type MainTab } from './AppHeader'

function setup(auth: 'signed-out' | 'signed-in', tab: MainTab = 'biblioteca') {
  const props = {
    tab,
    onTab: vi.fn(),
    auth: auth === 'signed-out' ? ({ status: 'signed-out' } as const) : ({ status: 'signed-in', accountName: 'Ana' } as const),
    onOpenLocal: vi.fn(),
    onSignIn: vi.fn(),
    onSignOut: vi.fn(),
  }
  render(<AppHeader {...props} />)
  return props
}

describe('AppHeader', () => {
  afterEach(cleanup)

  it('pestañas accesibles: la activa marcada y al pulsar cambia', () => {
    const p = setup('signed-out', 'subrayados')
    expect(screen.getByTestId('tab-subrayados').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('tab-biblioteca').getAttribute('aria-selected')).toBe('false')
    fireEvent.click(screen.getByTestId('tab-biblioteca'))
    expect(p.onTab).toHaveBeenCalledWith('biblioteca')
  })

  it('sin sesión: "Conectar con Dropbox" y "Abrir fichero local…"', () => {
    const p = setup('signed-out')
    fireEvent.click(screen.getByTestId('btn-open-local'))
    fireEvent.click(screen.getByTestId('btn-dropbox'))
    expect(p.onOpenLocal).toHaveBeenCalled()
    expect(p.onSignIn).toHaveBeenCalled()
  })

  it('con sesión: muestra la cuenta y permite cerrarla', () => {
    const p = setup('signed-in')
    expect(screen.queryByTestId('btn-dropbox')).toBeNull()
    expect(screen.getByText(/Ana/)).toBeTruthy()
    fireEvent.click(screen.getByText('Cerrar sesión'))
    expect(p.onSignOut).toHaveBeenCalled()
  })
})
