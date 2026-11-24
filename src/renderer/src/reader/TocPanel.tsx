import { useState } from 'react'
import type { TocItem } from 'foliate-js/view.js'
import { SidePanel } from '../components/SidePanel'

interface Props {
  toc: TocItem[]
  currentHref: string | null
  onSelect(href: string): void
  onClose(): void
}

export function TocPanel({ toc, currentHref, onSelect, onClose }: Props) {
  return (
    <SidePanel title="Índice" onClose={onClose} testId="panel-indice">
      {toc.length === 0 ? (
        <p className="empty">Este libro no tiene índice.</p>
      ) : (
        <TocList items={toc} level={0} currentHref={currentHref} onSelect={onSelect} />
      )}
    </SidePanel>
  )
}

function TocList({
  items,
  level,
  currentHref,
  onSelect,
}: {
  items: TocItem[]
  level: number
  currentHref: string | null
  onSelect(href: string): void
}) {
  return (
    <ul className="toc" role={level === 0 ? 'tree' : 'group'}>
      {items.map((item, i) => (
        <TocNode key={`${item.href}-${i}`} item={item} level={level} currentHref={currentHref} onSelect={onSelect} />
      ))}
    </ul>
  )
}

function TocNode({
  item,
  level,
  currentHref,
  onSelect,
}: {
  item: TocItem
  level: number
  currentHref: string | null
  onSelect(href: string): void
}) {
  const [open, setOpen] = useState(true)
  const children = item.subitems ?? []
  const current = currentHref != null && item.href === currentHref
  return (
    <li role="treeitem" aria-expanded={children.length ? open : undefined} aria-current={current ? 'location' : undefined}>
      <div className="toc__row" style={{ paddingInlineStart: `${level * 14}px` }}>
        {children.length > 0 ? (
          <button
            className="toc__toggle"
            onClick={() => setOpen(!open)}
            aria-label={open ? 'Contraer' : 'Expandir'}
          >
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span className="toc__toggle" />
        )}
        <button
          className={`toc__link${current ? ' is-current' : ''}`}
          onClick={() => item.href && onSelect(item.href)}
          data-testid="toc-item"
        >
          {item.label || 'Sin título'}
        </button>
      </div>
      {children.length > 0 && open && (
        <TocList items={children} level={level + 1} currentHref={currentHref} onSelect={onSelect} />
      )}
    </li>
  )
}
