import { SidePanel } from '../components/SidePanel'
import { LANGUAGES, useI18n, type Lang } from '../i18n/i18n'
import {
  DEFAULT_SETTINGS,
  FONTS,
  LIMITS,
  THEMES,
  type FontChoice,
  type ReaderSettings,
  type Theme,
} from './settings'

interface Props {
  settings: ReaderSettings
  onChange(s: ReaderSettings): void
  onClose(): void
}

/**
 * Ajustes de la app: idioma de la interfaz y ajustes de lectura. Se aplican al momento y se
 * guardan en `localStorage`. Se abre desde la cabecera (⚙) y desde el lector (Aa).
 */
export function SettingsPanel({ settings, onChange, onClose }: Props) {
  const { t, lang, locale, setLang } = useI18n()
  const set = <K extends keyof ReaderSettings>(k: K, v: ReaderSettings[K]) => onChange({ ...settings, [k]: v })
  return (
    <SidePanel title={t.settings.title} side="right" onClose={onClose} testId="panel-ajustes">
      <h3 className="settings__section">{t.settings.general}</h3>
      <label className="field">
        <span>{t.settings.language}</span>
        <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} data-testid="language-select">
          {(Object.keys(LANGUAGES) as Lang[]).map((l) => (
            <option key={l} value={l} lang={l}>
              {LANGUAGES[l]}
            </option>
          ))}
        </select>
        <small className="muted">{t.settings.languageHint}</small>
      </label>

      <h3 className="settings__section">{t.settings.reading}</h3>
      <fieldset className="field">
        <legend>{t.settings.theme}</legend>
        <div className="theme-choices">
          {(Object.keys(THEMES) as Theme[]).map((th) => (
            <button
              key={th}
              className={`theme-choice${settings.theme === th ? ' is-active' : ''}`}
              style={{ background: THEMES[th].bg, color: THEMES[th].fg }}
              aria-pressed={settings.theme === th}
              onClick={() => set('theme', th)}
              data-testid={`theme-${th}`}
            >
              {t.settings.themes[th]}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="field">
        <span>{t.settings.font}</span>
        <select value={settings.font} onChange={(e) => set('font', e.target.value as FontChoice)} data-testid="font-select">
          {(Object.keys(FONTS) as FontChoice[]).map((f) => (
            <option key={f} value={f}>
              {t.settings.fonts[f]}
            </option>
          ))}
        </select>
      </label>

      <Range
        label={t.settings.fontSize}
        value={settings.fontSize}
        display={`${settings.fontSize} px`}
        {...LIMITS.fontSize}
        onChange={(v) => set('fontSize', v)}
        testId="font-size"
      />
      <Range
        label={t.settings.lineHeight}
        value={settings.lineHeight}
        display={settings.lineHeight.toLocaleString(locale, { minimumFractionDigits: 1 })}
        {...LIMITS.lineHeight}
        onChange={(v) => set('lineHeight', Math.round(v * 10) / 10)}
        testId="line-height"
      />
      <Range
        label={t.settings.margins}
        value={settings.margin}
        display={t.common.percent(settings.margin)}
        {...LIMITS.margin}
        onChange={(v) => set('margin', v)}
        testId="margin"
      />

      <label className="field field--check">
        <input type="checkbox" checked={settings.justify} onChange={(e) => set('justify', e.target.checked)} />
        <span>{t.settings.justify}</span>
      </label>
      <label className="field field--check">
        <input type="checkbox" checked={settings.hyphenate} onChange={(e) => set('hyphenate', e.target.checked)} />
        <span>{t.settings.hyphenate}</span>
      </label>

      <fieldset className="field">
        <legend>{t.settings.flow}</legend>
        <div className="segmented">
          <button
            className={settings.flow === 'paginated' ? 'is-active' : ''}
            aria-pressed={settings.flow === 'paginated'}
            onClick={() => set('flow', 'paginated')}
            data-testid="flow-paginated"
          >
            {t.settings.paginated}
          </button>
          <button
            className={settings.flow === 'scrolled' ? 'is-active' : ''}
            aria-pressed={settings.flow === 'scrolled'}
            onClick={() => set('flow', 'scrolled')}
            data-testid="flow-scrolled"
          >
            {t.settings.scrolled}
          </button>
        </div>
      </fieldset>

      <fieldset className="field" disabled={settings.flow === 'scrolled'}>
        <legend>{t.settings.columns}</legend>
        <div className="segmented">
          {([1, 2] as const).map((n) => (
            <button
              key={n}
              className={settings.columns === n ? 'is-active' : ''}
              aria-pressed={settings.columns === n}
              onClick={() => set('columns', n)}
              data-testid={`columns-${n}`}
            >
              {n === 1 ? t.settings.one : t.settings.two}
            </button>
          ))}
        </div>
      </fieldset>

      <button className="btn" onClick={() => onChange(DEFAULT_SETTINGS)}>
        {t.settings.resetReading}
      </button>
    </SidePanel>
  )
}

function Range(props: {
  label: string
  value: number
  display: string
  min: number
  max: number
  step: number
  onChange(v: number): void
  testId: string
}) {
  return (
    <label className="field">
      <span className="field__row">
        <span>{props.label}</span>
        <span className="muted">{props.display}</span>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        data-testid={props.testId}
      />
    </label>
  )
}
