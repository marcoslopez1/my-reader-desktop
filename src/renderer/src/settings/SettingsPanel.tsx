import { SidePanel } from '../components/SidePanel'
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

/** Ajustes de lectura: se aplican al momento y se guardan en `localStorage`. */
export function SettingsPanel({ settings, onChange, onClose }: Props) {
  const set = <K extends keyof ReaderSettings>(k: K, v: ReaderSettings[K]) => onChange({ ...settings, [k]: v })
  return (
    <SidePanel title="Ajustes de lectura" side="right" onClose={onClose} testId="panel-ajustes">
      <fieldset className="field">
        <legend>Tema</legend>
        <div className="theme-choices">
          {(Object.keys(THEMES) as Theme[]).map((t) => (
            <button
              key={t}
              className={`theme-choice${settings.theme === t ? ' is-active' : ''}`}
              style={{ background: THEMES[t].bg, color: THEMES[t].fg }}
              aria-pressed={settings.theme === t}
              onClick={() => set('theme', t)}
              data-testid={`theme-${t}`}
            >
              {THEMES[t].label}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="field">
        <span>Fuente</span>
        <select value={settings.font} onChange={(e) => set('font', e.target.value as FontChoice)} data-testid="font-select">
          {(Object.keys(FONTS) as FontChoice[]).map((f) => (
            <option key={f} value={f}>
              {FONTS[f].label}
            </option>
          ))}
        </select>
      </label>

      <Range
        label="Tamaño"
        value={settings.fontSize}
        display={`${settings.fontSize} px`}
        {...LIMITS.fontSize}
        onChange={(v) => set('fontSize', v)}
        testId="font-size"
      />
      <Range
        label="Interlineado"
        value={settings.lineHeight}
        display={settings.lineHeight.toLocaleString('es', { minimumFractionDigits: 1 })}
        {...LIMITS.lineHeight}
        onChange={(v) => set('lineHeight', Math.round(v * 10) / 10)}
        testId="line-height"
      />
      <Range
        label="Márgenes"
        value={settings.margin}
        display={`${settings.margin} %`}
        {...LIMITS.margin}
        onChange={(v) => set('margin', v)}
        testId="margin"
      />

      <label className="field field--check">
        <input type="checkbox" checked={settings.justify} onChange={(e) => set('justify', e.target.checked)} />
        <span>Texto justificado</span>
      </label>
      <label className="field field--check">
        <input type="checkbox" checked={settings.hyphenate} onChange={(e) => set('hyphenate', e.target.checked)} />
        <span>Guiones (partir palabras)</span>
      </label>

      <fieldset className="field">
        <legend>Modo de lectura</legend>
        <div className="segmented">
          <button
            className={settings.flow === 'paginated' ? 'is-active' : ''}
            aria-pressed={settings.flow === 'paginated'}
            onClick={() => set('flow', 'paginated')}
            data-testid="flow-paginated"
          >
            Páginas
          </button>
          <button
            className={settings.flow === 'scrolled' ? 'is-active' : ''}
            aria-pressed={settings.flow === 'scrolled'}
            onClick={() => set('flow', 'scrolled')}
            data-testid="flow-scrolled"
          >
            Desplazamiento
          </button>
        </div>
      </fieldset>

      <fieldset className="field" disabled={settings.flow === 'scrolled'}>
        <legend>Columnas</legend>
        <div className="segmented">
          {([1, 2] as const).map((n) => (
            <button
              key={n}
              className={settings.columns === n ? 'is-active' : ''}
              aria-pressed={settings.columns === n}
              onClick={() => set('columns', n)}
              data-testid={`columns-${n}`}
            >
              {n === 1 ? 'Una' : 'Dos'}
            </button>
          ))}
        </div>
      </fieldset>

      <button className="btn" onClick={() => onChange(DEFAULT_SETTINGS)}>
        Restablecer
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
