import { useI18n } from '../../i18n/i18n'
import { argbToCss, MOON_COLORS } from './colors'

interface Props {
  /** Posición (coordenadas de la ventana) del texto seleccionado. */
  rect: { left: number; top: number; bottom: number; width: number }
  /** Color actual si se está editando un subrayado existente. */
  currentColor?: number
  hasNote?: boolean
  existing: boolean
  onColor(argb: number): void
  onNote(): void
  onCopy(): void
  onDelete?(): void
  /** Subrayado de Moon+: solo se puede ver la nota y copiar. */
  readOnly?: boolean
  /** Nota a mostrar en modo solo lectura. */
  note?: string
}

/** Menú flotante al seleccionar texto o al pulsar un subrayado. */
export function SelectionPopup({ rect, currentColor, hasNote, existing, onColor, onNote, onCopy, onDelete, readOnly, note }: Props) {
  const { t } = useI18n()
  const width = readOnly ? 340 : 300
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left + rect.width / 2 - width / 2))
  const above = rect.top > 70
  const top = above ? rect.top - 52 : rect.bottom + 8
  return (
    <div
      className="selection-popup"
      style={{ left, top, width }}
      role="toolbar"
      aria-label={readOnly ? t.popup.moon : existing ? t.popup.edit : t.popup.create}
      data-testid="selection-popup"
      onMouseDown={(e) => e.preventDefault()}
    >
      {readOnly && (
        <span className="selection-popup__moon" data-testid="popup-moon">
          <strong>Moon+</strong>
          {note ? <span className="selection-popup__note">{note}</span> : <span className="muted">{t.popup.noNote}</span>}
        </span>
      )}
      {!readOnly && MOON_COLORS.map((c) => (
        <button
          key={c.argb}
          className={`color-dot${currentColor === c.argb ? ' is-active' : ''}`}
          style={{ background: argbToCss(c.argb) }}
          title={t.colors[c.id]}
          aria-label={t.popup.highlightIn(t.colors[c.id])}
          data-testid={`color-${c.id}`}
          onClick={() => onColor(c.argb)}
        />
      ))}
      <span className="selection-popup__sep" />
      {!readOnly && (
        <button className="popup-btn" onClick={onNote} data-testid="popup-note">
          {hasNote ? t.popup.noteEdit : t.common.note}
        </button>
      )}
      <button className="popup-btn" onClick={onCopy} title={t.popup.copyHint}>
        {t.common.copy}
      </button>
      {existing && onDelete && !readOnly && (
        <button className="popup-btn danger" onClick={onDelete} data-testid="popup-delete" title={t.popup.deleteHint}>
          {t.common.delete}
        </button>
      )}
    </div>
  )
}
