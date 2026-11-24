/**
 * Idioma de la interfaz: español o inglés. Se guarda en `localStorage`; la primera vez se toma
 * el idioma del sistema (español si empieza por `es`, si no inglés).
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { readJSON, writeJSON } from '../lib/storage'
import { en, es, type Messages } from './messages'

export type Lang = 'es' | 'en'

/** Idiomas disponibles, con su nombre en su propio idioma (así se reconocen siempre). */
export const LANGUAGES: Record<Lang, string> = { es: 'Español', en: 'English' }

const MESSAGES: Record<Lang, Messages> = { es, en }
const STORAGE_KEY = 'ui-language'

export function detectLanguage(nav: string | undefined = typeof navigator === 'undefined' ? undefined : navigator.language): Lang {
  return nav?.toLowerCase().startsWith('en') ? 'en' : 'es'
}

export function loadLanguage(): Lang {
  const saved = readJSON<unknown>(STORAGE_KEY, null)
  return saved === 'es' || saved === 'en' ? saved : detectLanguage()
}

export interface I18n {
  lang: Lang
  /** Locale para `Intl` (fechas, números). */
  locale: string
  t: Messages
  setLang(lang: Lang): void
}

const I18nContext = createContext<I18n>({ lang: 'es', locale: 'es', t: es, setLang: () => {} })

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Lang }) {
  const [lang, setLangState] = useState<Lang>(() => initial ?? loadLanguage())
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  const value = useMemo<I18n>(
    () => ({
      lang,
      locale: lang,
      t: MESSAGES[lang],
      setLang: (l) => {
        setLangState(l)
        writeJSON(STORAGE_KEY, l)
      },
    }),
    [lang],
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

/** Textos e idioma actuales. Sin `I18nProvider` (p. ej. en tests) usa español. */
export function useI18n(): I18n {
  return useContext(I18nContext)
}
