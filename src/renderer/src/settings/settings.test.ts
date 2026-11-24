// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { buildBookCSS, DEFAULT_SETTINGS, loadSettings, sanitizeSettings, saveSettings } from './settings'

describe('ajustes de lectura', () => {
  beforeEach(() => localStorage.clear())

  it('sin nada guardado devuelve los predeterminados', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('guarda y vuelve a cargar', () => {
    const s = { ...DEFAULT_SETTINGS, theme: 'sepia' as const, fontSize: 22, lineHeight: 1.8, flow: 'scrolled' as const, columns: 2 as const }
    saveSettings(s)
    expect(loadSettings()).toEqual(s)
  })

  it('JSON corrupto → predeterminados', () => {
    localStorage.setItem('myreader:reader-settings', '{no es json')
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('sanea valores fuera de rango o desconocidos', () => {
    const s = sanitizeSettings({ theme: 'rosa', font: 'comic', fontSize: 500, lineHeight: 0.2, margin: -3, justify: 'sí', columns: 3, flow: 'x' })
    expect(s.theme).toBe('dia')
    expect(s.font).toBe('serif')
    expect(s.fontSize).toBe(36)
    expect(s.lineHeight).toBe(1)
    expect(s.margin).toBe(0)
    expect(s.justify).toBe(DEFAULT_SETTINGS.justify)
    expect(s.columns).toBe(1)
    expect(s.flow).toBe('paginated')
  })

  it('conserva campos válidos de versiones anteriores y completa los nuevos', () => {
    expect(sanitizeSettings({ theme: 'noche' })).toEqual({ ...DEFAULT_SETTINGS, theme: 'noche' })
  })

  it('el CSS refleja los ajustes', () => {
    const css = buildBookCSS({ ...DEFAULT_SETTINGS, theme: 'noche', fontSize: 20, lineHeight: 1.7, justify: false, hyphenate: false, font: 'sans' })
    expect(css).toContain('#16181c')
    expect(css).toContain('font-size: 20px')
    expect(css).toContain('line-height: 1.7')
    expect(css).toContain('text-align: start')
    expect(css).toContain('hyphens: manual')
    expect(css).toContain('Segoe UI')
    expect(buildBookCSS({ ...DEFAULT_SETTINGS, font: 'libro' })).not.toContain('font-family')
  })
})
