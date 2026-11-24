import type { ReactNode } from 'react'
import { useI18n } from '../i18n/i18n'

interface Props {
  title: string
  side?: 'left' | 'right'
  onClose(): void
  children: ReactNode
  testId?: string
}

/** Panel lateral superpuesto (índice, búsqueda, ajustes, anotaciones). */
export function SidePanel({ title, side = 'left', onClose, children, testId }: Props) {
  const { t } = useI18n()
  return (
    <aside className={`side-panel side-panel--${side}`} aria-label={title} data-testid={testId}>
      <header className="side-panel__header">
        <h2>{title}</h2>
        <button className="icon-btn" onClick={onClose} aria-label={t.common.closePanel} title={t.common.closeHint}>
          ✕
        </button>
      </header>
      <div className="side-panel__body">{children}</div>
    </aside>
  )
}
