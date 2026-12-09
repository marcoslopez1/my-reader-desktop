import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AuthState } from '../../../shared/api'
import { useI18n } from '../i18n/i18n'
import { readJSON, writeJSON } from '../lib/storage'
import {
  categoriesOf,
  continueReading,
  DEFAULT_QUERY,
  filterAndSort,
  SORT_KEYS,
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
  const { t } = useI18n()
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
          <button className="icon-btn" onClick={props.onDismissError} aria-label={t.common.dismiss}>
            ✕
          </button>
        </div>
      )}

      {recent.length > 0 && !filtering && (
        <section className="library__section" aria-label={t.library.continueReading} data-testid="continue-reading">
          <h2>{t.library.continueReading}</h2>
          <Shelf>
            {recent.map((it) => (
              <BookCard key={it.key} item={it} layout="grid" compact {...cardHandlers(props, it)} />
            ))}
          </Shelf>
        </section>
      )}

      <section className="library__section" aria-label={t.library.allBooks} data-testid="all-books">
        {/* Título, filtros y cabecera de la tabla se quedan fijos arriba al desplazar la lista. */}
        <div className="library__sticky" data-testid="library-sticky">
          <div className="library__heading">
            <h2>{t.library.allBooks}</h2>
            {items.length > 0 && (
              <span className="muted" data-testid="library-count">
                {t.library.count(visible.length, items.length)}
              </span>
            )}
          </div>
          <p className="muted library__hint">{t.library.allBooksHint(auth?.status !== 'signed-out')}</p>
          <div className="library__toolbar">
            <input
              type="search"
              className="library__search"
              placeholder={t.library.search}
              value={query.text}
              onChange={(e) => setQuery({ ...query, text: e.target.value })}
              aria-label={t.library.searchLabel}
              data-testid="library-search"
            />
            <label>
              {t.library.sortBy}{' '}
              <select
                value={query.sort}
                onChange={(e) => setQuery({ ...query, sort: e.target.value as SortKey })}
                data-testid="library-sort"
              >
                {SORT_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {t.library.sort[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t.library.category}{' '}
              <select
                value={query.category ?? ''}
                onChange={(e) => setQuery({ ...query, category: e.target.value || null })}
                disabled={categories.length === 0}
                data-testid="library-category"
              >
                <option value="">{t.library.allCategories}</option>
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
              {t.library.favoritesOnly}
            </label>
            <div className="segmented" role="group" aria-label={t.library.view}>
              <button className={layout === 'grid' ? 'is-active' : ''} aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}>
                {t.library.grid}
              </button>
              <button className={layout === 'list' ? 'is-active' : ''} aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>
                {t.library.list}
              </button>
            </div>
          </div>
          {layout === 'list' && visible.length > 0 && (
            <div className="book-list__header" aria-hidden="true">
              <span className="book-list__cover-gap" />
              <span className="book-list__cols">
                <span>{t.library.columns.title}</span>
                <span>{t.library.columns.author}</span>
                <span>{t.library.columns.lastOpened}</span>
                <span>{t.library.columns.progress}</span>
                <span>{t.library.columns.source}</span>
              </span>
              <span className="book-list__actions-gap" />
            </div>
          )}
        </div>
        {props.loading && items.length === 0 ? (
          <p className="empty">{t.library.loading}</p>
        ) : items.length === 0 ? (
          <div className="empty empty--big" data-testid="library-empty">
            <p>{t.library.empty}</p>
            <p className="muted">{t.library.emptyHint(auth?.status === 'signed-out')}</p>
            <p className="empty__actions">
              <button className="btn btn--primary" onClick={props.onOpenLocal} data-testid="empty-open-local">
                {t.common.openLocal}
              </button>
              {auth?.status === 'signed-out' && (
                <button className="btn" onClick={props.onSignIn} data-testid="empty-dropbox">
                  {t.common.connectDropbox}
                </button>
              )}
            </p>
          </div>
        ) : visible.length === 0 ? (
          <p className="empty" data-testid="library-no-results">
            {t.library.noResults}
          </p>
        ) : (
          <div className={layout === 'grid' ? 'book-grid' : 'book-list'} data-testid={`library-${layout}`}>
            {visible.map((it) => (
              <BookCard key={it.key} item={it} layout={layout} {...cardHandlers(props, it)} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

/**
 * Fila horizontal de portadas. Se desplaza con el trackpad (deslizar con dos dedos) o con su barra
 * de desplazamiento, que es la nativa, igual que la vertical. Las flechas ‹ › mueven casi una
 * pantalla y solo aparecen si queda algo por ver en ese lado.
 */
function Shelf({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })

  const update = useCallback(() => {
    const el = ref.current
    if (!el) return
    const left = el.scrollLeft > 1
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }))
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [update, children])

  const page = (dir: 1 | -1) => {
    const el = ref.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' })
  }

  return (
    <div className="shelf-wrap">
      <div className="shelf" ref={ref} onScroll={update} data-testid="shelf">
        {children}
      </div>
      {edges.left && (
        <button className="shelf__arrow shelf__arrow--prev" onClick={() => page(-1)} aria-label={t.library.shelfPrev} title={t.library.shelfPrev} data-testid="shelf-prev">
          ‹
        </button>
      )}
      {edges.right && (
        <button className="shelf__arrow shelf__arrow--next" onClick={() => page(1)} aria-label={t.library.shelfNext} title={t.library.shelfNext} data-testid="shelf-next">
          ›
        </button>
      )}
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
  const { t, locale } = useI18n()
  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }), [locale])
  const progress = item.progress ?? 0
  const progressBar = (
    <span className="book-card__progress" aria-label={t.common.progress(Math.round(progress))}>
      <span className="book-card__bar">
        <span style={{ width: `${Math.min(100, progress)}%` }} />
      </span>
      <span className="muted book-card__pct">{t.common.percent(Math.round(progress))}</span>
    </span>
  )
  return (
    <article className={`book-card book-card--${layout}${compact ? ' book-card--compact' : ''}`} data-testid="book-card">
      <button className="book-card__open" onClick={onOpen} title={t.common.open(item.title)}>
        <span className="book-card__cover">
          {item.cover ? <img src={item.cover} alt="" /> : <span className="book-card__initials">{initials(item.title)}</span>}
        </span>
        {layout === 'list' ? (
          // En lista, todas las filas tienen las mismas celdas (aunque estén vacías) para que las columnas cuadren.
          <span className="book-card__info book-list__cols">
            <span className="book-card__title">{item.title}</span>
            <span className="book-card__author">{item.author || t.library.unknownAuthor}</span>
            <span className="muted book-card__date" data-testid="book-last-opened">
              {item.lastOpened != null ? dateFmt.format(new Date(item.lastOpened)) : t.library.neverOpened}
            </span>
            {item.progress != null ? progressBar : <span />}
            <span className="muted book-card__source">{item.dropboxPath ? 'Dropbox' : t.library.localFile}</span>
          </span>
        ) : (
          <span className="book-card__info">
            <span className="book-card__title">{item.title}</span>
            <span className="book-card__author">{item.author || t.library.unknownAuthor}</span>
            {item.progress != null && progressBar}
          </span>
        )}
      </button>
      {!compact && (
        <span className="book-card__actions">
          <button
            className={`icon-btn${item.favorite ? ' is-active' : ''}`}
            onClick={onToggleFavorite}
            aria-pressed={item.favorite}
            title={item.favorite ? t.library.unfavorite : t.library.favorite}
          >
            {item.favorite ? '★' : '☆'}
          </button>
          {onForget && (
            <button className="icon-btn" onClick={onForget} title={t.library.forget}>
              🗑
            </button>
          )}
        </span>
      )}
    </article>
  )
}
