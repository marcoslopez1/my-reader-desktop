import { useMemo, useState } from 'react'
import type { AuthState } from '../../../shared/api'
import { readJSON, writeJSON } from '../lib/storage'
import {
  categoriesOf,
  continueReading,
  DEFAULT_QUERY,
  filterAndSort,
  SORT_LABELS,
  type LibraryItem,
  type LibraryQuery,
  type SortKey,
} from './libraryModel'

type Layout = 'grid' | 'list'

interface Props {
  items: LibraryItem[]
  auth: AuthState | null
  loading: boolean
  /** Mensaje de error a mostrar (p. ej. al conectar con Dropbox). */
  error: string | null
  onDismissError(): void
  onOpenLocal(): void
  onOpen(item: LibraryItem): void
  onToggleFavorite(item: LibraryItem): void
  onForget(item: LibraryItem): void
  onSignIn(): void
  onSignOut(): void
}

const PREFS_KEY = 'library-prefs'

export function LibraryView(props: Props) {
  const { items, auth } = props
  const [layout, setLayoutState] = useState<Layout>(() => readJSON<{ layout?: Layout }>(PREFS_KEY, {}).layout ?? 'grid')
  const [query, setQueryState] = useState<LibraryQuery>(() => ({
    ...DEFAULT_QUERY,
    sort: readJSON<{ sort?: SortKey }>(PREFS_KEY, {}).sort ?? 'recientes',
  }))
  const setLayout = (l: Layout) => {
    setLayoutState(l)
    writeJSON(PREFS_KEY, { layout: l, sort: query.sort })
  }
  const setQuery = (q: LibraryQuery) => {
    setQueryState(q)
    writeJSON(PREFS_KEY, { layout, sort: q.sort })
  }

  const categories = useMemo(() => categoriesOf(items), [items])
  const visible = useMemo(() => filterAndSort(items, query), [items, query])
  const recent = useMemo(() => continueReading(items), [items])
  const filtering = query.text.trim() !== '' || query.category != null || query.favoritesOnly

  return (
    <div className="library" data-testid="library" role="tabpanel" id="panel-biblioteca" aria-labelledby="tab-biblioteca">
      {props.error && (
        <div className="banner banner--error" role="alert" data-testid="library-error">
          <span>{props.error}</span>
          <button className="icon-btn" onClick={props.onDismissError} aria-label="Cerrar aviso">
            ✕
          </button>
        </div>
      )}

      {recent.length > 0 && !filtering && (
        <section className="library__section" aria-label="Seguir leyendo" data-testid="continue-reading">
          <h2>Seguir leyendo</h2>
          <div className="shelf">
            {recent.map((it) => (
              <BookCard key={it.key} item={it} layout="grid" compact {...cardHandlers(props, it)} />
            ))}
          </div>
        </section>
      )}

      <div className="library__toolbar">
        <input
          type="search"
          className="library__search"
          placeholder="Buscar por título o autor…"
          value={query.text}
          onChange={(e) => setQuery({ ...query, text: e.target.value })}
          aria-label="Buscar en la biblioteca"
          data-testid="library-search"
        />
        <label>
          Ordenar por{' '}
          <select
            value={query.sort}
            onChange={(e) => setQuery({ ...query, sort: e.target.value as SortKey })}
            data-testid="library-sort"
          >
            {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
              <option key={k} value={k}>
                {SORT_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Categoría{' '}
          <select
            value={query.category ?? ''}
            onChange={(e) => setQuery({ ...query, category: e.target.value || null })}
            disabled={categories.length === 0}
            data-testid="library-category"
          >
            <option value="">Todas</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="field--check">
          <input
            type="checkbox"
            checked={query.favoritesOnly}
            onChange={(e) => setQuery({ ...query, favoritesOnly: e.target.checked })}
            data-testid="library-favorites"
          />{' '}
          Solo favoritos
        </label>
        <div className="segmented" role="group" aria-label="Vista">
          <button className={layout === 'grid' ? 'is-active' : ''} aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}>
            Cuadrícula
          </button>
          <button className={layout === 'list' ? 'is-active' : ''} aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>
            Lista
          </button>
        </div>
      </div>

      <section className="library__section" aria-label="Todos los libros">
        {props.loading && items.length === 0 ? (
          <p className="empty">Cargando biblioteca…</p>
        ) : items.length === 0 ? (
          <div className="empty empty--big" data-testid="library-empty">
            <p>Todavía no hay libros.</p>
            <p className="muted">
              Abre un EPUB, MOBI, AZW3, FB2 o CBZ desde tu equipo
              {auth?.status === 'signed-out' ? ', o conecta tu cuenta de Dropbox para ver los libros de Moon+ Reader' : ''}.
            </p>
            <p className="empty__actions">
              <button className="btn btn--primary" onClick={props.onOpenLocal} data-testid="empty-open-local">
                Abrir fichero local…
              </button>
              {auth?.status === 'signed-out' && (
                <button className="btn" onClick={props.onSignIn} data-testid="empty-dropbox">
                  Conectar con Dropbox
                </button>
              )}
            </p>
          </div>
        ) : visible.length === 0 ? (
          <p className="empty" data-testid="library-no-results">
            Ningún libro coincide con la búsqueda o los filtros.
          </p>
        ) : (
          <div className={layout === 'grid' ? 'book-grid' : 'book-list'}>
            {visible.map((it) => (
              <BookCard key={it.key} item={it} layout={layout} {...cardHandlers(props, it)} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function cardHandlers(props: Props, it: LibraryItem) {
  return {
    onOpen: () => props.onOpen(it),
    onToggleFavorite: () => props.onToggleFavorite(it),
    onForget: it.lastOpened != null ? () => props.onForget(it) : undefined,
  }
}

const initials = (title: string) =>
  title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')

function BookCard({
  item,
  layout,
  compact,
  onOpen,
  onToggleFavorite,
  onForget,
}: {
  item: LibraryItem
  layout: Layout
  compact?: boolean
  onOpen(): void
  onToggleFavorite(): void
  onForget?: () => void
}) {
  const progress = item.progress ?? 0
  return (
    <article className={`book-card book-card--${layout}${compact ? ' book-card--compact' : ''}`} data-testid="book-card">
      <button className="book-card__open" onClick={onOpen} title={`Abrir «${item.title}»`}>
        <span className="book-card__cover">
          {item.cover ? <img src={item.cover} alt="" /> : <span className="book-card__initials">{initials(item.title)}</span>}
        </span>
        <span className="book-card__info">
          <span className="book-card__title">{item.title}</span>
          <span className="book-card__author">{item.author || 'Autor desconocido'}</span>
          {item.progress != null && (
            <span className="book-card__progress" aria-label={`Progreso ${Math.round(progress)} %`}>
              <span className="book-card__bar">
                <span style={{ width: `${Math.min(100, progress)}%` }} />
              </span>
              <span className="muted">{Math.round(progress)} %</span>
            </span>
          )}
          {layout === 'list' && (
            <span className="muted book-card__source">{item.dropboxPath ? 'Dropbox' : 'Fichero local'}</span>
          )}
        </span>
      </button>
      {!compact && (
        <span className="book-card__actions">
          <button
            className={`icon-btn${item.favorite ? ' is-active' : ''}`}
            onClick={onToggleFavorite}
            aria-pressed={item.favorite}
            title={item.favorite ? 'Quitar de favoritos' : 'Marcar como favorito'}
          >
            {item.favorite ? '★' : '☆'}
          </button>
          {onForget && (
            <button className="icon-btn" onClick={onForget} title="Quitar de recientes">
              🗑
            </button>
          )}
        </span>
      )}
    </article>
  )
}
