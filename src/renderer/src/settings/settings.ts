import { readJSON, writeJSON } from '../lib/storage'

export type Theme = 'dia' | 'noche' | 'sepia'
export type FontChoice = 'serif' | 'sans' | 'sistema' | 'palatino' | 'libro'
export type Flow = 'paginated' | 'scrolled'

export interface ReaderSettings {
  theme: Theme
  font: FontChoice
  /** Tamaño de letra en px. */
  fontSize: number
  /** Interlineado (múltiplo de la altura de línea). */
  lineHeight: number
  /** Márgenes laterales en % del ancho (se pasa a `gap` del paginador). */
  margin: number
  justify: boolean
  hyphenate: boolean
  flow: Flow
  /** 1 o 2 columnas en modo paginado. */
  columns: 1 | 2
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  theme: 'dia',
  font: 'serif',
  fontSize: 18,
  lineHeight: 1.5,
  margin: 6,
  justify: true,
  hyphenate: true,
  flow: 'paginated',
  columns: 1,
}

export const LIMITS = {
  fontSize: { min: 12, max: 36, step: 1 },
  lineHeight: { min: 1, max: 2.4, step: 0.1 },
  margin: { min: 0, max: 20, step: 1 },
} as const

export const THEMES: Record<Theme, { label: string; bg: string; fg: string; link: string }> = {
  dia: { label: 'Día', bg: '#ffffff', fg: '#1f1f1f', link: '#1a5fb4' },
  noche: { label: 'Noche', bg: '#16181c', fg: '#d6d6d6', link: '#8ab4f8' },
  sepia: { label: 'Sepia', bg: '#f4ecd8', fg: '#5b4636', link: '#8a4b16' },
}

export const FONTS: Record<FontChoice, { label: string; css: string }> = {
  serif: { label: 'Serif', css: 'Georgia, "Times New Roman", serif' },
  sans: { label: 'Sans serif', css: '"Segoe UI", Arial, Helvetica, sans-serif' },
  sistema: { label: 'Del sistema', css: 'system-ui, sans-serif' },
  palatino: { label: 'Palatino', css: '"Palatino Linotype", Palatino, "Book Antiqua", serif' },
  libro: { label: 'La del libro', css: '' },
}

const STORAGE_KEY = 'reader-settings'

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** Completa y valida unos ajustes leídos del almacenamiento (pueden venir de otra versión). */
export function sanitizeSettings(raw: unknown): ReaderSettings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof ReaderSettings, unknown>>
  const d = DEFAULT_SETTINGS
  return {
    theme: typeof s.theme === 'string' && s.theme in THEMES ? (s.theme as Theme) : d.theme,
    font: typeof s.font === 'string' && s.font in FONTS ? (s.font as FontChoice) : d.font,
    fontSize: isNum(s.fontSize) ? clamp(Math.round(s.fontSize), LIMITS.fontSize.min, LIMITS.fontSize.max) : d.fontSize,
    lineHeight: isNum(s.lineHeight)
      ? clamp(Math.round(s.lineHeight * 10) / 10, LIMITS.lineHeight.min, LIMITS.lineHeight.max)
      : d.lineHeight,
    margin: isNum(s.margin) ? clamp(Math.round(s.margin), LIMITS.margin.min, LIMITS.margin.max) : d.margin,
    justify: typeof s.justify === 'boolean' ? s.justify : d.justify,
    hyphenate: typeof s.hyphenate === 'boolean' ? s.hyphenate : d.hyphenate,
    flow: s.flow === 'scrolled' || s.flow === 'paginated' ? s.flow : d.flow,
    columns: s.columns === 2 ? 2 : s.columns === 1 ? 1 : d.columns,
  }
}

export function loadSettings(): ReaderSettings {
  return sanitizeSettings(readJSON<unknown>(STORAGE_KEY, null))
}

export function saveSettings(settings: ReaderSettings): void {
  writeJSON(STORAGE_KEY, settings)
}

/** CSS que se inyecta en cada sección del libro (`renderer.setStyles`). */
export function buildBookCSS(s: ReaderSettings): string {
  const t = THEMES[s.theme]
  const font = FONTS[s.font].css
  return `
    @namespace epub "http://www.idpf.org/2007/ops";
    html {
      color-scheme: ${s.theme === 'noche' ? 'dark' : 'light'};
      background: ${t.bg} !important;
      color: ${t.fg} !important;
      font-size: ${s.fontSize}px !important;
    }
    body { background: transparent !important; color: inherit !important; }
    ${font ? `body, p, li, blockquote, dd, div, span { font-family: ${font} !important; }` : ''}
    a:link, a:visited { color: ${t.link} !important; }
    p, li, blockquote, dd {
      line-height: ${s.lineHeight} !important;
      text-align: ${s.justify ? 'justify' : 'start'};
      -webkit-hyphens: ${s.hyphenate ? 'auto' : 'manual'};
      hyphens: ${s.hyphenate ? 'auto' : 'manual'};
      widows: 2;
    }
    [align="left"] { text-align: left; }
    [align="right"] { text-align: right; }
    [align="center"] { text-align: center; }
    pre { white-space: pre-wrap !important; }
    img, svg { max-width: 100%; }
    ${s.theme === 'noche' ? 'img { filter: brightness(.85); }' : ''}
    aside[epub|type~="footnote"], aside[epub|type~="endnote"],
    aside[epub|type~="note"], aside[epub|type~="rearnote"] { display: none; }
    ::selection { background: rgba(255, 145, 0, .35); }
  `
}
