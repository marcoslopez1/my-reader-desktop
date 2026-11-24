import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { fold } from '../library/libraryModel'
import { readJSON, writeJSON } from '../lib/storage'
import { argbToCss } from '../reader/annotations/colors'
import {
  BOOK_SORTS,
  bookToMarkdown,
  QUOTE_FILTERS,
  QUOTE_SORTS,
  quoteMatches,
  searchBooks,
  sortBooks,
  sortQuotes,
  type BookSort,
  type HighlightBook,
  type Quote,
  type QuoteFilter,
  type QuoteSort,
} from './highlightsModel'

interface Props {
  /** `null` mientras se carga por primera vez. */
  books: HighlightBook[] | null
  /** Hay una recarga en curso (con datos ya mostrados). */
  refreshing: boolean
  error: string | null
  signedOut: boolean
  onRefresh(): void
  onSignIn(): void
  onOpenBook(book: HighlightBook): void
  onOpenQuote(book: HighlightBook, quote: Quote): void
}

interface Prefs {
  bookSort: BookSort
  quoteSort: QuoteSort
  selected?: string
}
const PREFS_KEY = 'highlights-prefs'

const dateFmt = new Intl.DateTimeFormat('es', { dateStyle: 'medium' })
const dateTimeFmt = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' })

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function countsLabel(b: HighlightBook): string {
  const parts = [plural(b.counts.highlights, 'subrayado', 'subrayados')]
  if (b.counts.notes) parts.push(plural(b.counts.notes, 'nota', 'notas'))
  if (b.counts.bookmarks) parts.push(plural(b.counts.bookmarks, 'marcador', 'marcadores'))
  return parts.join(' · ')
}

const initials = (title: string) =>
  title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')

/** Resalta las apariciones de `query` (sin acentos ni mayúsculas) en `text`. */
export function markMatches(text: string, query: string): ReactNode {
  const q = fold(query.trim())
  if (!q) return text
  // Texto "plegado" carácter a carácter, para traducir posiciones al original.
  const map: number[] = []
  let folded = ''
  for (let i = 0; i < text.length; i++) {
    const f = fold(text[i]!)
    for (let k = 0; k < f.length; k++) map.push(i)
    folded += f
  }
  const out: ReactNode[] = []
  let last = 0
  for (let k = folded.indexOf(q); k !== -1; k = folded.indexOf(q, k + q.length)) {
    const start = map[k]!
    const end = (map[k + q.length - 1] ?? text.length - 1) + 1
    if (start < last) continue
    out.push(text.slice(last, start), <mark key={start}>{text.slice(start, end)}</mark>)
    last = end
  }
  out.push(text.slice(last))
  return out
}

export function HighlightsView(props: Props) {
  const { books, refreshing } = props
  const [prefs, setPrefsState] = useState<Prefs>(() => ({ bookSort: 'recientes', quoteSort: 'libro', ...readJSON<Partial<Prefs>>(PREFS_KEY, {}) }))
  const setPrefs = (p: Partial<Prefs>) =>
    setPrefsState((prev) => {
      const next = { ...prev, ...p }
      writeJSON(PREFS_KEY, next)
      return next
    })
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<QuoteFilter>('todo')
  const [copied, setCopied] = useState<string | null>(null)
  /** En ventanas estrechas: ¿se muestra el detalle (en vez de la lista)? */
  const [showDetail, setShowDetail] = useState(false)

  const visibleBooks = useMemo(() => (books ? sortBooks(searchBooks(books, search), prefs.bookSort) : []), [books, search, prefs.bookSort])
  const selected = visibleBooks.find((b) => b.key === prefs.selected) ?? visibleBooks[0] ?? null
  const quotes = useMemo(
    () => (selected ? sortQuotes(selected.quotes.filter(QUOTE_FILTERS[filter].test), prefs.quoteSort) : []),
    [selected, filter, prefs.quoteSort],
  )

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 1800)
    return () => clearTimeout(t)
  }, [copied])

  const copy = (text: string, what: string) => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => setCopied(what))
      .catch(() => setCopied('No se ha podido copiar'))
  }

  const total = books?.reduce((n, b) => n + b.quotes.length, 0) ?? 0

  return (
    <div
      className={`highlights${showDetail ? ' highlights--detail' : ''}`}
      role="tabpanel"
      id="panel-subrayados"
      aria-labelledby="tab-subrayados"
      data-testid="highlights"
    >
      <aside className="highlights__books" aria-label="Libros con subrayados">
        <div className="highlights__books-head">
          <input
            type="search"
            className="input"
            placeholder="Buscar en títulos, citas y notas…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar en los subrayados"
            data-testid="highlights-search"
          />
          <div className="highlights__books-tools">
            <select
              className="input input--small"
              value={prefs.bookSort}
              onChange={(e) => setPrefs({ bookSort: e.target.value as BookSort })}
              aria-label="Ordenar libros"
            >
              {(Object.keys(BOOK_SORTS) as BookSort[]).map((k) => (
                <option key={k} value={k}>
                  {BOOK_SORTS[k]}
                </option>
              ))}
            </select>
            <span className="muted highlights__total">
              {books ? `${plural(books.length, 'libro', 'libros')} · ${plural(total, 'anotación', 'anotaciones')}` : ''}
            </span>
            <button
              className="icon-btn"
              onClick={props.onRefresh}
              disabled={refreshing}
              title="Volver a leer los subrayados de Moon+"
              aria-label="Actualizar"
              data-testid="highlights-refresh"
            >
              <span className={refreshing ? 'spin' : ''} aria-hidden>
                ⟳
              </span>
            </button>
          </div>
        </div>

        {props.error && (
          <div className="banner banner--error highlights__error" role="alert">
            {props.error}
          </div>
        )}

        {books === null ? (
          <p className="empty highlights__pad">Cargando subrayados…</p>
        ) : books.length === 0 ? null : visibleBooks.length === 0 ? (
          <p className="empty highlights__pad" data-testid="highlights-no-results">
            Nada coincide con «{search.trim()}».
          </p>
        ) : (
          <ul className="hl-book-list" role="listbox" aria-label="Libros">
            {visibleBooks.map((b) => (
              <li key={b.key}>
                <button
                  role="option"
                  aria-selected={selected?.key === b.key}
                  className={`hl-book${selected?.key === b.key ? ' is-active' : ''}`}
                  onClick={() => {
                    setPrefs({ selected: b.key })
                    setShowDetail(true)
                  }}
                  data-testid="hl-book"
                >
                  <span className="hl-book__cover" aria-hidden>
                    {b.cover ? <img src={b.cover} alt="" /> : <span>{initials(b.title)}</span>}
                  </span>
                  <span className="hl-book__info">
                    <span className="hl-book__title">{b.title}</span>
                    {b.author && <span className="hl-book__author">{b.author}</span>}
                    <span className="hl-book__meta">
                      {countsLabel(b)}
                      <span aria-hidden> · </span>
                      {dateFmt.format(b.lastAt)}
                    </span>
                  </span>
                  <span className="hl-book__count" aria-label={plural(b.quotes.length, 'anotación', 'anotaciones')}>
                    {b.quotes.length}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className="highlights__detail" aria-label={selected ? `Anotaciones de ${selected.title}` : 'Anotaciones'}>
        {books !== null && books.length === 0 ? (
          <div className="empty empty--big" data-testid="highlights-empty">
            <p className="empty__icon" aria-hidden>
              ❝
            </p>
            <p>Aún no hay subrayados.</p>
            <p className="muted">
              Aquí se reúnen los subrayados, notas y marcadores de todos tus libros: los que haces en Moon+ Reader
              (sincronizados por Dropbox) y los que haces en este PC.
            </p>
            {props.signedOut && (
              <p className="empty__actions">
                <button className="btn btn--primary" onClick={props.onSignIn}>
                  Conectar con Dropbox
                </button>
              </p>
            )}
          </div>
        ) : selected ? (
          <>
            <header className="hl-detail__head">
              <button className="link-btn hl-detail__back" onClick={() => setShowDetail(false)}>
                ← Libros
              </button>
              <div className="hl-detail__book">
                <span className="hl-detail__cover" aria-hidden>
                  {selected.cover ? <img src={selected.cover} alt="" /> : <span>{initials(selected.title)}</span>}
                </span>
                <div className="hl-detail__info">
                  <h2 data-testid="hl-detail-title">{selected.title}</h2>
                  {selected.author && <p className="muted">{selected.author}</p>}
                  <p className="hl-detail__counts">{countsLabel(selected)}</p>
                </div>
                <div className="hl-detail__actions">
                  <button className="btn btn--primary" onClick={() => props.onOpenBook(selected)} data-testid="hl-open-book">
                    Abrir libro
                  </button>
                  <button
                    className="btn"
                    onClick={() => copy(bookToMarkdown(selected, quotes), `${plural(quotes.length, 'cita copiada', 'citas copiadas')} en Markdown`)}
                    disabled={quotes.length === 0}
                    title="Copia las citas visibles en formato Markdown"
                  >
                    Copiar todo
                  </button>
                </div>
              </div>
              <div className="hl-detail__tools">
                <div className="segmented" role="group" aria-label="Filtrar">
                  {(Object.keys(QUOTE_FILTERS) as QuoteFilter[]).map((f) => (
                    <button
                      key={f}
                      className={filter === f ? 'is-active' : ''}
                      aria-pressed={filter === f}
                      onClick={() => setFilter(f)}
                    >
                      {QUOTE_FILTERS[f].label} ({selected.quotes.filter(QUOTE_FILTERS[f].test).length})
                    </button>
                  ))}
                </div>
                <select
                  className="input input--small"
                  value={prefs.quoteSort}
                  onChange={(e) => setPrefs({ quoteSort: e.target.value as QuoteSort })}
                  aria-label="Ordenar citas"
                >
                  {(Object.keys(QUOTE_SORTS) as QuoteSort[]).map((k) => (
                    <option key={k} value={k}>
                      {QUOTE_SORTS[k]}
                    </option>
                  ))}
                </select>
              </div>
            </header>

            {quotes.length === 0 ? (
              <p className="empty highlights__pad">No hay anotaciones de este tipo en este libro.</p>
            ) : (
              <ol className="quote-list">
                {quotes.map((q) => (
                  <li key={q.key}>
                    <QuoteCard
                      quote={q}
                      search={search}
                      onOpen={() => props.onOpenQuote(selected, q)}
                      onCopy={() => copy(q.note.trim() ? `${q.text.trim()}\n\nNota: ${q.note.trim()}` : q.text.trim(), 'Cita copiada')}
                    />
                  </li>
                ))}
              </ol>
            )}
          </>
        ) : null}
      </section>

      {copied && (
        <div className="toast" role="status">
          {copied}
        </div>
      )}
    </div>
  )
}

function QuoteCard({ quote: q, search, onOpen, onCopy }: { quote: Quote; search: string; onOpen(): void; onCopy(): void }) {
  const dim = search.trim() !== '' && !quoteMatches(q, search)
  return (
    <article
      className={`quote${q.kind === 'bookmark' ? ' quote--bookmark' : ''}${dim ? ' is-dim' : ''}`}
      style={{ ['--quote-color' as string]: argbToCss(q.color) }}
      data-testid="quote"
      data-source={q.source}
    >
      {q.kind === 'bookmark' ? (
        <p className="quote__bookmark">🔖 Marcador{q.text ? <span className="muted"> · {q.text}</span> : null}</p>
      ) : (
        <blockquote className="quote__text">{markMatches(q.text.trim(), search)}</blockquote>
      )}
      {q.note.trim() && (
        <p className="quote__note" data-testid="quote-note">
          <span className="quote__note-label">Nota</span>
          {markMatches(q.note.trim(), search)}
        </p>
      )}
      <footer className="quote__meta">
        <span className="muted" title={dateTimeFmt.format(q.createdAt)}>
          {q.createdAt ? dateFmt.format(q.createdAt) : 'Sin fecha'}
        </span>
        <span className={`badge${q.source === 'moon' ? '' : ' badge--muted'}`}>{q.source === 'moon' ? 'Moon+' : 'Este PC'}</span>
        <span className="quote__actions">
          <button className="link-btn" onClick={onOpen} data-testid="quote-open">
            Ir al texto
          </button>
          <button className="link-btn" onClick={onCopy}>
            Copiar
          </button>
        </span>
      </footer>
    </article>
  )
}
