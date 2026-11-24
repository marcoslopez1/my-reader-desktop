import { useEffect, useRef, useState } from 'react'

interface Props {
  quote: string
  initialNote: string
  onSave(note: string): void
  onCancel(): void
}

/** Diálogo modal para escribir o editar la nota de un subrayado. */
export function NoteDialog({ quote, initialNote, onSave, onCancel }: Props) {
  const [note, setNote] = useState(initialNote)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Nota"
        onMouseDown={(e) => e.stopPropagation()}
        data-testid="note-dialog"
      >
        <h2>Nota</h2>
        <blockquote className="modal__quote">{quote}</blockquote>
        <textarea
          ref={ref}
          value={note}
          rows={6}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Escribe tu nota…"
          aria-label="Texto de la nota"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onSave(note)
            if (e.key === 'Escape') onCancel()
          }}
          data-testid="note-text"
        />
        <div className="modal__actions">
          <button className="btn" onClick={onCancel}>
            Cancelar
          </button>
          <button className="btn btn--primary" onClick={() => onSave(note)} data-testid="note-save">
            Guardar
          </button>
        </div>
      </div>
    </div>
  )
}
