import { useState } from 'react'
import { SidePanel } from '../../components/SidePanel'
import { useI18n } from '../../i18n/i18n'
import { argbToCss } from './colors'
import type { Annotation } from './store'

type Filter = 'todas' | 'subrayados' | 'notas' | 'marcadores'

const FILTERS: Record<Filter, { test(a: Annotation): boolean }> = {
  todas: { test: () => true },
  subrayados: { test: (a) => a.kind === 'highlight' },
  notas: { test: (a) => a.kind === 'highlight' && a.note.trim() !== '' },
  marcadores: { test: (a) => a.kind === 'bookmark' },
}

interface Props {
  annotations: Annotation[]
  onSelect(a: Annotation): void
  onEditNote(a: Annotation): void
  onDelete(a: Annotation): void
  onClose(): void
}

export function AnnotationsPanel({ annotations, onSelect, onEditNote, onDelete, onClose }: Props) {
  const { t, locale } = useI18n()
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const [filter, setFilter] = useState<Filter>('todas')
  const list = annotations
    .filter(FILTERS[filter].test)
    .sort((a, b) => a.sectionIndex - b.sectionIndex || a.charOffset - b.charOffset)
  return (
    <SidePanel title={t.annotations.title} side="right" onClose={onClose} testId="panel-anotaciones">
      <div className="segmented" role="tablist">
        {(Object.keys(FILTERS) as Filter[]).map((f) => (
          <button
            key={f}
            role="tab"
            aria-selected={filter === f}
            className={filter === f ? 'is-active' : ''}
            onClick={() => setFilter(f)}
          >
            {t.annotations.filters[f]} ({annotations.filter(FILTERS[f].test).length})
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="empty">
          {annotations.length === 0
            ? t.annotations.empty
            : t.annotations.noneOfKind}
        </p>
      ) : (
        <ul className="annotation-list">
          {list.map((a) => (
            <li key={a.id} className="annotation-item" data-testid="annotation-item" data-kind={a.kind} data-source={a.source ?? 'local'}>
              <button className="annotation-item__main" onClick={() => onSelect(a)}>
                <span className="annotation-item__meta">
                  {a.kind === 'bookmark' ? (
                    <span aria-label={t.common.bookmark}>🔖</span>
                  ) : (
                    <span className="swatch" style={{ background: argbToCss(a.color) }} aria-hidden />
                  )}
                  <span>{a.chapter || t.annotations.section(a.sectionIndex + 1)}</span>
                  {a.source === 'moon' && (
                    <span className="badge" title={t.annotations.moonBadge}>
                      Moon+
                    </span>
                  )}
                  <span className="muted">· {dateFmt.format(a.createdAt)}</span>
                </span>
                <span className="annotation-item__text">{a.text || t.annotations.noText}</span>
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
                    {a.note ? t.annotations.editNote : t.annotations.addNote}
                  </button>
                )}
                <button className="link-btn danger" onClick={() => onDelete(a)}>
                  {t.common.delete}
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
