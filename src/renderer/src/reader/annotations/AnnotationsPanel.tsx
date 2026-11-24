import { useState } from 'react'
import { SidePanel } from '../../components/SidePanel'
import { argbToCss } from './colors'
import type { Annotation } from './store'

type Filter = 'todas' | 'subrayados' | 'notas' | 'marcadores'

const FILTERS: Record<Filter, { label: string; test(a: Annotation): boolean }> = {
  todas: { label: 'Todas', test: () => true },
  subrayados: { label: 'Subrayados', test: (a) => a.kind === 'highlight' },
  notas: { label: 'Notas', test: (a) => a.kind === 'highlight' && a.note.trim() !== '' },
  marcadores: { label: 'Marcadores', test: (a) => a.kind === 'bookmark' },
}

const dateFmt = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' })

interface Props {
  annotations: Annotation[]
  onSelect(a: Annotation): void
  onEditNote(a: Annotation): void
  onDelete(a: Annotation): void
  onClose(): void
}

export function AnnotationsPanel({ annotations, onSelect, onEditNote, onDelete, onClose }: Props) {
  const [filter, setFilter] = useState<Filter>('todas')
  const list = annotations
    .filter(FILTERS[filter].test)
    .sort((a, b) => a.sectionIndex - b.sectionIndex || a.charOffset - b.charOffset)
  return (
    <SidePanel title="Anotaciones" side="right" onClose={onClose} testId="panel-anotaciones">
      <div className="segmented" role="tablist">
        {(Object.keys(FILTERS) as Filter[]).map((f) => (
          <button
            key={f}
            role="tab"
            aria-selected={filter === f}
            className={filter === f ? 'is-active' : ''}
            onClick={() => setFilter(f)}
          >
            {FILTERS[f].label} ({annotations.filter(FILTERS[f].test).length})
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="empty">
          {annotations.length === 0
            ? 'Aún no hay anotaciones. Selecciona texto para subrayar o usa el marcador de la barra superior.'
            : 'No hay anotaciones de este tipo.'}
        </p>
      ) : (
        <ul className="annotation-list">
          {list.map((a) => (
            <li key={a.id} className="annotation-item" data-testid="annotation-item" data-kind={a.kind} data-source={a.source ?? 'local'}>
              <button className="annotation-item__main" onClick={() => onSelect(a)}>
                <span className="annotation-item__meta">
                  {a.kind === 'bookmark' ? (
                    <span aria-label="Marcador">🔖</span>
                  ) : (
                    <span className="swatch" style={{ background: argbToCss(a.color) }} aria-hidden />
                  )}
                  <span>{a.chapter || `Sección ${a.sectionIndex + 1}`}</span>
                  {a.source === 'moon' && (
                    <span className="badge" title="Subrayado hecho en Moon+ (solo lectura)">
                      Moon+
                    </span>
                  )}
                  <span className="muted">· {dateFmt.format(a.createdAt)}</span>
                </span>
                <span className="annotation-item__text">{a.text || '(sin texto)'}</span>
                {a.note && (
                  <span className="annotation-item__note" data-testid="annotation-note">
                    {a.note}
                  </span>
                )}
              </button>
              {a.source !== 'moon' && (
              <span className="annotation-item__actions">
                {a.kind === 'highlight' && (
                  <button className="link-btn" onClick={() => onEditNote(a)}>
                    {a.note ? 'Editar nota' : 'Añadir nota'}
                  </button>
                )}
                <button className="link-btn danger" onClick={() => onDelete(a)}>
                  Borrar
                </button>
              </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </SidePanel>
  )
}
