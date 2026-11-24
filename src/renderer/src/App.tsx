import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AuthState, LibraryBook, OpenedBook } from '../../shared/api'
import { buildHighlightBooks, type HighlightBook, type MoonBookSource, type Quote } from './highlights/highlightsModel'
import { ExploreView } from './explore/ExploreView'
import { HighlightsView } from './highlights/HighlightsView'
import { cacheLocalBook, forgetCachedBook, getCachedBook } from './library/bookCache'
import { mergeLibrary, type LibraryItem } from './library/libraryModel'
import { LibraryView } from './library/LibraryView'
import { useI18n } from './i18n/i18n'
import { loadRecent, patchRecent, removeRecent, saveRecent, upsertRecent, type RecentBook } from './library/recentBooks'
import { errorMessage, readJSON, writeJSON } from './lib/storage'
import { annotationStore, bookKeyOf, type Annotation } from './reader/annotations/store'
import { ReaderView, type BookMeta, type ReaderProgress } from './reader/ReaderView'
import { SettingsPanel } from './settings/SettingsPanel'
import { loadSettings, saveSettings, THEMES, type ReaderSettings } from './settings/settings'
import { AppHeader, TABS, type MainTab } from './shell/AppHeader'

interface OpenState {
  book: OpenedBook
  key: string
  initialCfi?: string
  localPositionAt?: number
  /** Anotación a la que saltar al abrir (desde la vista "Subrayados"). */
  focusAnnotationId?: string
}

/** Última vista abierta, para restaurarla al arrancar. */
interface LastView {
  view: 'biblioteca' | 'lector'
  bookKey?: string
}

const LAST_VIEW_KEY = 'last-view'
const FAVORITES_KEY = 'favorites'
const TAB_KEY = 'last-tab'

export function App() {
  const { t } = useI18n()
  const [settings, setSettingsState] = useState<ReaderSettings>(loadSettings)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [auth, setAuth] = useState<AuthState | null>(null)
  const [remote, setRemote] = useState<LibraryBook[]>([])
  const [recent, setRecentState] = useState<RecentBook[]>(loadRecent)
  const [favorites, setFavorites] = useState<Record<string, boolean>>(() => readJSON(FAVORITES_KEY, {}))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<OpenState | null>(null)
  const [opening, setOpening] = useState(false)
  const restored = useRef(false)
  const [tab, setTabState] = useState<MainTab>(() => {
    const saved = readJSON<MainTab>(TAB_KEY, 'biblioteca')
    return TABS.some((t) => t.id === saved) ? saved : 'biblioteca'
  })
  const setTab = useCallback((t: MainTab) => {
    setTabState(t)
    writeJSON(TAB_KEY, t)
  }, [])
  const recentRef = useRef(recent)
  recentRef.current = recent

  const setSettings = useCallback((s: ReaderSettings) => {
    setSettingsState(s)
    saveSettings(s)
  }, [])

  const setRecent = useCallback((fn: (r: RecentBook[]) => RecentBook[]) => {
    setRecentState((prev) => {
      const next = fn(prev)
      saveRecent(next)
      return next
    })
  }, [])

  // Tema de la interfaz (también colorea la biblioteca y las barras del lector).
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
    document.documentElement.style.colorScheme = settings.theme === 'noche' ? 'dark' : 'light'
    document.documentElement.style.setProperty('--book-bg', THEMES[settings.theme].bg)
  }, [settings.theme])

  // Estado de Dropbox y biblioteca remota.
  const refreshLibrary = useCallback(async () => {
    setLoading(true)
    try {
      setRemote(await window.api.library.list())
    } catch (e) {
      setError(t.app.libraryError(errorMessage(e)))
    } finally {
      setLoading(false)
    }
  }, [t])
  useEffect(() => {
    window.api.auth
      .getState()
      .then(setAuth)
      .catch(() => setAuth({ status: 'signed-out' }))
    void refreshLibrary()
  }, [refreshLibrary])

  const items = useMemo<LibraryItem[]>(
    () => mergeLibrary(remote, recent).map((it) => (it.key in favorites ? { ...it, favorite: !!favorites[it.key] } : it)),
    [remote, recent, favorites],
  )

  const showBook = useCallback(
    (book: OpenedBook, focusAnnotationId?: string) => {
      const key = bookKeyOf(book.filename)
      const prev = recent.find((r) => r.key === key)
      setRecent((r) =>
        upsertRecent(r, {
          key,
          filename: book.filename,
          dropboxPath: book.dropboxPath,
          // Se recuerda la ruta en disco para volver a buscar su .po al reabrirlo desde la caché.
          ...(book.localPath ? { localPath: book.localPath } : {}),
          lastOpened: Date.now(),
        }),
      )
      if (!book.dropboxPath) void cacheLocalBook(key, book.filename, book.data)
      setOpen({ book, key, initialCfi: prev?.cfi, localPositionAt: prev?.positionAt, focusAnnotationId })
      writeJSON(LAST_VIEW_KEY, { view: 'lector', bookKey: key } satisfies LastView)
    },
    [recent, setRecent],
  )

  const openLocal = useCallback(async () => {
    if (opening) return
    setOpening(true)
    try {
      const book = await window.api.library.openLocal()
      if (book) showBook(book)
    } catch (e) {
      setError(t.app.openFileError(errorMessage(e)))
    } finally {
      setOpening(false)
    }
  }, [opening, showBook, t])

  const openItem = useCallback(
    async (item: Pick<LibraryItem, 'key' | 'filename' | 'dropboxPath' | 'localPath'>, focusAnnotationId?: string) => {
      setOpening(true)
      try {
        const cached = await getCachedBook(item.key)
        if (cached) {
          showBook({ data: cached.data, filename: cached.filename, dropboxPath: item.dropboxPath, localPath: item.localPath ?? null }, focusAnnotationId)
          return
        }
        if (item.dropboxPath) {
          showBook(await window.api.library.open(item.dropboxPath), focusAnnotationId)
          return
        }
        if (item.localPath) {
          showBook(await window.api.library.openPath(item.localPath), focusAnnotationId)
          return
        }
        setError(t.app.notFound(item.filename))
      } catch (e) {
        setError(t.app.openError(item.filename, errorMessage(e)))
      } finally {
        setOpening(false)
      }
    },
    [showBook, t],
  )

  // ─── Vista "Subrayados" ──────────────────────────────────────────────────────────────────
  const [hlData, setHlData] = useState<{ moon: MoonBookSource[]; local: Map<string, Annotation[]> } | null>(null)
  const [hlRefreshing, setHlRefreshing] = useState(false)
  const [hlError, setHlError] = useState<string | null>(null)
  const loadHighlights = useCallback(async () => {
    setHlRefreshing(true)
    setHlError(null)
    try {
      const [dropbox, besideFiles, local] = await Promise.all([
        window.api.annotations.listAll().catch((e) => {
          setHlError(t.app.highlightsError(errorMessage(e)))
          return []
        }),
        // `.an` junto a los libros abiertos desde disco (p. ej. una copia de samples/).
        Promise.all(
          recentRef.current
            .filter((r) => r.localPath)
            .map(async (r): Promise<MoonBookSource | null> => {
              const found = await window.api.sync.getLocalAnnotations(r.localPath!).catch(() => null)
              return found ? { ...found, bookKey: r.key } : null
            }),
        ),
        annotationStore.listAll(),
      ])
      setHlData({ moon: [...dropbox, ...besideFiles.filter((x): x is MoonBookSource => !!x)], local })
    } finally {
      setHlRefreshing(false)
    }
  }, [t])
  // Se recarga al entrar en la pestaña y al volver del lector (puede haber subrayados nuevos).
  useEffect(() => {
    if (tab === 'subrayados' && !open) void loadHighlights()
  }, [tab, open, auth, loadHighlights])
  const hlBooks = useMemo(() => (hlData ? buildHighlightBooks({ ...hlData, library: items }) : null), [hlData, items])

  const openQuote = useCallback(
    (book: HighlightBook, quote?: Quote) =>
      void openItem({ key: book.key, filename: book.filename, dropboxPath: book.dropboxPath, localPath: book.localPath }, quote?.annotationId),
    [openItem],
  )

  // Restaurar la última vista al arrancar.
  useEffect(() => {
    if (restored.current) return
    restored.current = true
    const last = readJSON<LastView>(LAST_VIEW_KEY, { view: 'biblioteca' })
    if (last.view !== 'lector' || !last.bookKey) return
    const r = recent.find((x) => x.key === last.bookKey)
    if (r) void openItem(r)
  }, [recent, openItem])

  const closeBook = useCallback(() => {
    setOpen(null)
    writeJSON(LAST_VIEW_KEY, { view: 'biblioteca' } satisfies LastView)
  }, [])

  const onMeta = useCallback(
    (meta: BookMeta) => {
      if (!open) return
      setRecent((r) =>
        patchRecent(r, open.key, {
          title: meta.title,
          author: meta.author,
          ...(meta.cover ? { cover: meta.cover } : {}),
        }),
      )
    },
    [open, setRecent],
  )

  const onProgress = useCallback(
    (p: ReaderProgress) => {
      if (!open) return
      setRecent((r) => patchRecent(r, open.key, { cfi: p.cfi, progress: Math.round(p.fraction * 1000) / 10, positionAt: Date.now() }))
    },
    [open, setRecent],
  )

  const signIn = useCallback(async () => {
    try {
      const state = await window.api.auth.signIn()
      setAuth(state)
      void refreshLibrary()
    } catch (e) {
      setError(t.app.signInError(errorMessage(e)))
    }
  }, [refreshLibrary, t])

  const signOut = useCallback(async () => {
    try {
      await window.api.auth.signOut()
      setAuth({ status: 'signed-out' })
      setRemote([])
    } catch (e) {
      setError(t.app.signOutError(errorMessage(e)))
    }
  }, [t])

  // Atajos globales de la biblioteca.
  useEffect(() => {
    if (open) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault()
        setSettingsOpen((o) => !o)
      } else if (e.key === 'Escape' && settingsOpen) {
        setSettingsOpen(false)
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        void openLocal()
      } else if ((e.ctrlKey || e.metaKey) && /^[1-9]$/.test(e.key) && TABS[Number(e.key) - 1]) {
        e.preventDefault()
        setTab(TABS[Number(e.key) - 1]!.id)
      } else if (e.key === 'F11') {
        e.preventDefault()
        if (document.fullscreenElement) void document.exitFullscreen()
        else void document.documentElement.requestFullscreen().catch(() => {})
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, openLocal, setTab, settingsOpen])

  if (open) {
    return (
      <ReaderView
        key={open.key}
        book={open.book}
        bookKey={open.key}
        initialCfi={open.initialCfi}
        localPositionAt={open.localPositionAt}
        focusAnnotationId={open.focusAnnotationId}
        backLabel={t.header.tabs[tab]}
        settings={settings}
        onSettingsChange={setSettings}
        onClose={closeBook}
        onMeta={onMeta}
        onProgress={onProgress}
      />
    )
  }

  return (
    <div className="app">
      <AppHeader
        tab={tab}
        onTab={setTab}
        auth={auth}
        settingsOpen={settingsOpen}
        onOpenLocal={() => void openLocal()}
        onSignIn={() => void signIn()}
        onSignOut={() => void signOut()}
        onSettings={() => setSettingsOpen((o) => !o)}
      />
      <main className="app__main">
        {tab === 'biblioteca' ? (
          <LibraryView
            items={items}
            auth={auth}
            loading={loading}
            error={error}
            onDismissError={() => setError(null)}
            onOpenLocal={() => void openLocal()}
            onOpen={(it) => void openItem(it)}
            onToggleFavorite={(it) => {
              const next = { ...favorites, [it.key]: !it.favorite }
              setFavorites(next)
              writeJSON(FAVORITES_KEY, next)
            }}
            onForget={(it) => {
              setRecent((r) => removeRecent(r, it.key))
              void forgetCachedBook(it.key)
            }}
            onSignIn={() => void signIn()}
            onSignOut={() => void signOut()}
          />
        ) : tab === 'subrayados' ? (
          <HighlightsView
            books={hlBooks}
            refreshing={hlRefreshing}
            error={error ?? hlError}
            signedOut={auth?.status === 'signed-out'}
            onRefresh={() => void loadHighlights()}
            onSignIn={() => void signIn()}
            onOpenBook={(b) => openQuote(b)}
            onOpenQuote={openQuote}
          />
        ) : null}
        {/* Explorar se mantiene montado (oculto) para conservar la carpeta y su caché al cambiar de pestaña. */}
        <div className="app__panel" hidden={tab !== 'explorar'}>
          {auth && (
            <ExploreView
              active={tab === 'explorar' && !open}
              signedOut={auth.status === 'signed-out'}
              items={items}
              onSignIn={() => void signIn()}
              onOpen={(e) => void openItem({ key: bookKeyOf(e.name), filename: e.name, dropboxPath: e.path, localPath: null })}
            />
          )}
        </div>
        {settingsOpen && <SettingsPanel settings={settings} onChange={setSettings} onClose={() => setSettingsOpen(false)} />}
      </main>
      {opening && <div className="toast">{t.common.opening}</div>}
    </div>
  )
}