import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/i18n'

interface Props {
  fraction: number
  chapter: string
  sectionFractions: number[]
  onJump(fraction: number): void
}

/** Porcentaje con un decimal, en el formato del idioma (`47,6 %` / `47.6%`). */
const pct = (f: number, locale: string) =>
  `${(Math.round(f * 1000) / 10).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}${locale === 'es' ? ' %' : '%'}`

/** Barra inferior: capítulo, porcentaje y deslizador para saltar. */
export function ProgressBar({ fraction, chapter, sectionFractions, onJump }: Props) {
  const { t, locale } = useI18n()
  const [draft, setDraft] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const sliderRef = useRef<HTMLInputElement>(null)
  const jumpRef = useRef(onJump)
  jumpRef.current = onJump

  // El salto se hace en el evento nativo `change` (al soltar), no en cada `input`.
  useEffect(() => {
    const el = sliderRef.current
    if (!el) return
    const onChange = () => {
      const v = Number(el.value) / 1000
      setDraft(null)
      jumpRef.current(v)
    }
    el.addEventListener('change', onChange)
    return () => el.removeEventListener('change', onChange)
  }, [])

  const shown = draft ?? fraction
  return (
    <footer className="progress-bar">
      <span className="progress-bar__chapter" data-testid="chapter-title" title={chapter}>
        {chapter}
      </span>
      <input
        ref={sliderRef}
        type="range"
        min={0}
        max={1000}
        step={1}
        value={Math.round(shown * 1000)}
        onChange={(e) => setDraft(Number(e.target.value) / 1000)}
        aria-label={t.reader.progress}
        aria-valuetext={pct(shown, locale)}
        list="section-ticks"
        data-testid="progress-slider"
      />
      <datalist id="section-ticks">
        {sectionFractions.map((f, i) => (
          <option key={i} value={Math.round(f * 1000)} />
        ))}
      </datalist>
      {editing ? (
        <form
          className="progress-bar__goto"
          onSubmit={(e) => {
            e.preventDefault()
            const v = Number(new FormData(e.currentTarget).get('pct'))
            if (Number.isFinite(v)) onJump(Math.min(100, Math.max(0, v)) / 100)
            setEditing(false)
          }}
        >
          <input
            name="pct"
            type="number"
            min={0}
            max={100}
            step={0.1}
            defaultValue={Math.round(fraction * 1000) / 10}
            aria-label={t.reader.goToPercent}
            autoFocus
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
          />
          %
        </form>
      ) : (
        <button
          className="progress-bar__pct"
          onClick={() => setEditing(true)}
          title={t.reader.goToPercentHint}
          data-testid="progress-percent"
        >
          {pct(shown, locale)}
        </button>
      )}
    </footer>
  )
}
