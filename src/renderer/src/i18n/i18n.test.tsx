// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SettingsPanel } from '../settings/SettingsPanel'
import { DEFAULT_SETTINGS } from '../settings/settings'
import { detectLanguage, I18nProvider, loadLanguage } from './i18n'
import { en, es } from './messages'

/** Claves (rutas) de un objeto de textos, para comparar es/en. */
function paths(o: object, prefix = ''): string[] {
  return Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === 'object' ? paths(v as object, `${prefix}${k}.`) : [`${prefix}${k}:${typeof v}`],
  )
}

describe('textos', () => {
  it('inglés tiene exactamente las mismas claves que español', () => {
    expect(paths(en).sort()).toEqual(paths(es).sort())
  })

  it('ningún texto vacío', () => {
    for (const m of [es, en]) for (const p of paths(m)) expect(p.endsWith(':string') ? p : 'ok').not.toMatch(/^$/)
  })
})

describe('idioma', () => {
  beforeEach(() => localStorage.clear())
  afterEach(cleanup)

  it('detecta el del sistema: inglés si empieza por en, si no español', () => {
    expect(detectLanguage('en-GB')).toBe('en')
    expect(detectLanguage('es-ES')).toBe('es')
    expect(detectLanguage('fr-FR')).toBe('es')
    expect(detectLanguage('')).toBe('es')
  })

  it('el selector de Ajustes cambia la interfaz al momento y se recuerda', () => {
    render(
      <I18nProvider initial="es">
        <SettingsPanel settings={DEFAULT_SETTINGS} onChange={() => {}} onClose={() => {}} />
      </I18nProvider>,
    )
    expect(screen.getByText('Idioma de la interfaz')).toBeTruthy()
    fireEvent.change(screen.getByTestId('language-select'), { target: { value: 'en' } })
    expect(screen.getByText('Interface language')).toBeTruthy()
    expect(screen.getByText('Reading mode')).toBeTruthy()
    expect(document.documentElement.lang).toBe('en')
    expect(loadLanguage()).toBe('en')
  })
})
