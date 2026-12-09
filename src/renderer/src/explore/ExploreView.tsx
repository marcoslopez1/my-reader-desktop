import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FolderEntry, FolderListing } from '../../../shared/api'
import { useI18n } from '../i18n/i18n'
import { errorMessage, readJSON, writeJSON } from '../lib/storage'
import { fold, type LibraryItem } from '../library/libraryModel'

/** Carpeta de la biblioteca de Moon+ (la de la pestaña "Biblioteca"). */
export const MOON_LIBRARY = '/Apps/Books'

interface Props {
  /** La pestaña está visible (solo entonces se lee Dropbox). */
  active: boolean
  signedOut: boolean
  /** Libros conocidos (biblioteca y recientes), para mostrar su progreso. */
  items: LibraryItem[]
  onOpen(entry: FolderEntry): void
  onSignIn(): void
  /** Para tests: lectura de carpetas (por defecto, `window.api.dropbox.listFolder`). */
  listFolder?: (path: string, options?: { recursive?: boolean }) => Promise<FolderListing>
}

interface Prefs {
  path: string
  showFiles: boolean
  showHidden: boolean
  /** El filtro busca también dentro de las subcarpetas. */
  deep: boolean
}
const PREFS_KEY = 'explore-prefs'

const sizeFmt = (locale: string, n?: number) =>
  n == null
    ? ''
    : n < 1024 * 1024
      ? `${Math.max(1, Math.round(n / 1024))} KB`
      : `${(n / (1024 * 1024)).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`

/** Migas de pan de una ruta: Dropbox › Apps › Books. */
export function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split('/').filter(Boolean)
  return [{ name: 'Dropbox', path: '' }, ...parts.map((name, i) => ({ name, path: '/' + parts.slice(0, i + 1).join('/') }))]
}

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/**
 * Carpetas entre `base` y la entrada, p. ej. `['Ensayo', 'Clásicos']` para
 * `/Libros/Ensayo/Clásicos/x.epub` desde `/Libros`. Dropbox puede devolver otra capitalización.
 */
export function foldersBetween(base: string, path: string): string[] {
  const rest = path.toLowerCase().startsWith(base.toLowerCase() + '/') ? path.slice(base.length + 1) : path.replace(/^\//, '')
  return rest.split('/').slice(0, -1)
}

const defaultListFolder = (p: string, o?: { recursive?: boolean }) => window.api.dropbox.listFolder(p, o)

export function ExploreView({ active, signedOut, items, onOpen, onSignIn, listFolder = defaultListFolder }: Props) {
  const { t, locale } = useI18n()
  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }), [locale])
  const [prefs, setPrefsState] = useState<Prefs>(() => ({
    path: MOON_LIBRARY,
    showFiles: false,
    showHidden: false,
    deep: false,
    ...readJSON<Partial<Prefs>>(PREFS_KEY, {}),
  }))
  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setPrefsState((prev) => {
      const next = { ...prev, ...p }
      writeJSON(PREFS_KEY, next)
      return next
    })
  }, [])
  const [listing, setListing] = useState<FolderListing | null>(null)
  // La carpeta con todas sus subcarpetas, para filtrar en ellas (solo se lee si hace falta).
  const [deepListing, setDeepListing] = useState<FolderListing | null>(null)
  const [loading, setLoading] = useState(false)
  const [deepLoading, setDeepLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  // Carpetas ya leídas: volver atrás es instantáneo (se refresca en segundo plano).
  const cache = useRef(new Map<string, FolderListing>())
  const deepCache = useRef(new Map<string, FolderListing>())
  const listRef = useRef<HTMLUListElement>(null)

  const load = useCallback(
    async (path: string, force = false, deep = false) => {
      const [store, setL, setBusy] = deep ? [deepCache.current, setDeepListing, setDeepLoading] : [cache.current, setListing, setLoading]
      setError(null)
      const hit = store.get(path)
      if (hit) setL(hit)
      if (hit && !force) return
      setBusy(true)
      try {
        const l = await listFolder(path, deep ? { recursive: true } : undefined)
        store.set(path, l)
        setL(l)
      } catch (e) {
        setError(errorMessage(e))
      } finally {
        setBusy(false)
      }
    },
    [listFolder],
  )

  const query = filter.trim()
  /** El filtro está buscando también en las subcarpetas. */
  const searching = prefs.deep && !!query

  useEffect(() => {
    if (active && !signedOut) void load(prefs.path)
  }, [active, signedOut, prefs.path, load])

  useEffect(() => {
    if (active && !signedOut && searching) void load(prefs.path, false, true)
  }, [active, signedOut, searching, prefs.path, load])

  const go = useCallback(
    (path: string) => {
      setFilter('')
      setPrefs({ path })
      listRef.current?.scrollTo?.({ top: 0 })
    },
    [setPrefs],
  )

  // Retroceso (fuera de un campo de texto) sube un nivel.
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key !== 'Backspace' || t?.closest('input, textarea, select')) return
      if (prefs.path) {
        e.preventDefault()
        go(parentOf(prefs.path))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, prefs.path, go])

  const progressByKey = useMemo(() => new Map(items.map((it) => [it.key, it.progress])), [items])

  const source = searching ? deepListing : listing
  const ready = source?.path === prefs.path
  const busy = searching ? deepLoading : loading
  const shown = useMemo(() => {
    const all = ready ? source.entries : []
    const f = fold(query)
    return all.filter(
      (e) =>
        // En subcarpetas, también se ocultan las que cuelgan de una carpeta oculta (como .Moon+).
        (prefs.showHidden || ![e.name, ...(searching ? foldersBetween(prefs.path, e.path) : [])].some((n) => n.startsWith('.'))) &&
        (prefs.showFiles || e.kind !== 'file') &&
        (!f || fold(e.name).includes(f)),
    )
  }, [ready, source, searching, prefs.path, prefs.showHidden, prefs.showFiles, query])
  const hiddenCount = (ready ? source.entries.length : 0) - shown.length
  const folders = shown.filter((e) => e.kind === 'folder').length
  const books = shown.filter((e) => e.kind === 'book').length

  if (signedOut) {
    return (
      <div className="explore" role="tabpanel" id="panel-explorar" aria-labelledby="tab-explorar" data-testid="explore">
        <div className="empty empty--big">
          <p className="empty__icon" aria-hidden>
            ☁
          </p>
          <p>{t.explore.signedOut}</p>
          <p className="muted">{t.explore.signedOutHint}</p>
          <p className="empty__actions">
            <button className="btn btn--primary" onClick={onSignIn}>
              {t.common.connectDropbox}
            </button>
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="explore" role="tabpanel" id="panel-explorar" aria-labelledby="tab-explorar" data-testid="explore">
      <div className="explore__bar">
        <button
          className="icon-btn"
          onClick={() => go(parentOf(prefs.path))}
          disabled={!prefs.path}
          title={t.explore.upHint}
          aria-label={t.explore.up}
          data-testid="explore-up"
        >
          ↑
        </button>
        <nav className="breadcrumbs" aria-label={t.explore.path}>
          <ol>
            {crumbs(prefs.path).map((c, i, all) => (
              <li key={c.path}>
                {i === all.length - 1 ? (
                  <span aria-current="page">{c.name}</span>
                ) : (
                  <button className="link-btn" onClick={() => go(c.path)} data-testid="crumb">
                    {c.name}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </nav>
        <button
          className={`btn btn--chip${prefs.path === MOON_LIBRARY ? ' is-active' : ''}`}
          onClick={() => go(MOON_LIBRARY)}
          title={MOON_LIBRARY}
          data-testid="explore-moon"
        >
          {t.explore.moonLibrary}
        </button>
        <button
          className="icon-btn"
          onClick={() => void load(prefs.path, true, searching)}
          disabled={busy}
          title={t.common.refresh}
          aria-label={t.common.refresh}
        >
          <span className={busy ? 'spin' : ''} aria-hidden>
            ⟳
          </span>
        </button>
      </div>

      <div className="explore__tools">
        <input
          type="search"
          className="input explore__filter"
          placeholder={prefs.deep ? t.explore.filterDeep : t.explore.filter}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label={prefs.deep ? t.explore.filterDeepLabel : t.explore.filterLabel}
          data-testid="explore-filter"
        />
        <label className="field--check" title={t.explore.subfoldersHint}>
          <input type="checkbox" checked={prefs.deep} onChange={(e) => setPrefs({ deep: e.target.checked })} /> {t.explore.subfolders}
        </label>
        <label className="field--check">
          <input type="checkbox" checked={prefs.showFiles} onChange={(e) => setPrefs({ showFiles: e.target.checked })} /> {t.explore.otherFiles}
        </label>
        <label className="field--check">
          <input type="checkbox" checked={prefs.showHidden} onChange={(e) => setPrefs({ showHidden: e.target.checked })} /> {t.explore.hidden}
        </label>
        <span className="muted explore__summary" data-testid="explore-summary">
          {ready
            ? [t.explore.folders(folders), t.explore.books(books)].join(' · ') +
              (hiddenCount > 0 && !query ? ` · ${t.explore.notShown(hiddenCount)}` : '')
            : ''}
        </span>
      </div>

      {error && (
        <div className="banner banner--error explore__error" role="alert">
          <span>{t.explore.openError(error)}</span>
          <span className="reader__notice-actions">
            {prefs.path !== MOON_LIBRARY && (
              <button className="btn" onClick={() => go(MOON_LIBRARY)}>
                {t.explore.goToMoon}
              </button>
            )}
            <button className="btn" onClick={() => void load(prefs.path, true, searching)}>
              {t.common.retry}
            </button>
          </span>
        </div>
      )}

      {!ready && busy ? (
        <p className="empty explore__pad">{searching ? t.explore.loadingDeep : t.explore.loading}</p>
      ) : ready && shown.length === 0 ? (
        <p className="empty explore__pad" data-testid="explore-empty">
          {query
            ? searching
              ? t.explore.noMatchDeep(query)
              : t.explore.noMatch(query)
            : source.entries.length === 0
              ? t.explore.emptyFolder
              : t.explore.nothingShown}
        </p>
      ) : (
        <ul className={`file-list${busy ? ' is-loading' : ''}`} ref={listRef} aria-label={t.explore.contents}>
          {shown.map((e) => {
            const progress = e.kind === 'book' ? progressByKey.get(e.name.toLowerCase()) : null
            const where = searching ? foldersBetween(prefs.path, e.path) : []
            return (
              <li key={e.path}>
                <button
                  className={`file-row file-row--${e.kind}`}
                  onClick={() => (e.kind === 'folder' ? go(e.path) : e.kind === 'book' ? onOpen(e) : undefined)}
                  disabled={e.kind === 'file'}
                  title={e.kind === 'book' ? t.common.open(e.name) : e.kind === 'folder' ? t.explore.openFolder(e.name) : t.explore.cannotOpen}
                  data-testid="file-row"
                  data-kind={e.kind}
                >
                  <span className="file-row__icon" aria-hidden>
                    {e.kind === 'folder' ? '📁' : e.kind === 'book' ? '📖' : '📄'}
                  </span>
                  <span className="file-row__name">
                    <span className="file-row__title">{e.name}</span>
                    {where.length > 0 && (
                      <span className="file-row__where muted" data-testid="file-row-where">
                        {t.explore.inFolder(where.join(' › '))}
                      </span>
                    )}
                  </span>
                  {progress != null && progress > 0 && (
                    <span className="file-row__progress" aria-label={t.common.progress(Math.round(progress))}>
                      <span className="book-card__bar">
                        <span style={{ width: `${Math.min(100, progress)}%` }} />
                      </span>
                      <span className="muted">{t.common.percent(Math.round(progress))}</span>
                    </span>
                  )}
                  <span className="file-row__meta muted">
                    {e.kind === 'folder' ? '' : [sizeFmt(locale, e.size), e.serverModified ? dateFmt.format(new Date(e.serverModified)) : ''].filter(Boolean).join(' · ')}
                  </span>
                  {e.kind === 'folder' && (
                    <span className="file-row__chevron" aria-hidden>
                      ›
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
