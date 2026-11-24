import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../../i18n/i18n'

interface Props {
  quote: string
  initialNote: string
  onSave(note: string): void
  onCancel(): void
}

/** Diálogo modal para escribir o editar la nota de un subrayado. */
export function NoteDialog({ quote, initialNote, onSave, onCancel }: Props) {
  const { t } = useI18n()
  const [note, setNote] = useState(initialNote)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={t.common.note}
        onMouseDown={(e) => e.stopPropagation()}
        data-testid="note-dialog"
      >
        <h2>{t.common.note}</h2>
        <blockquote className="modal__quote">{quote}</blockquote>
        <textarea
          ref={ref}
          value={note}
          rows={6}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t.noteDialog.placeholder}
          aria-label={t.noteDialog.label}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onSave(note)
            if (e.key === 'Escape') onCancel()
          }}
          data-testid="note-text"
        />
        <div className="modal__actions">
          <button className="btn" onClick={onCancel}>
            {t.common.cancel}
          </button>
          <button className="btn btn--primary" onClick={() => onSave(note)} data-testid="note-save">
            {t.common.save}
          </button>
        </div>
      </div>
    </div>
  )
}
