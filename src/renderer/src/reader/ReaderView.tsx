import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import 'foliate-js/view.js'
import type { RelocateDetail, TocItem, View } from 'foliate-js/view.js'
import { Overlayer } from 'foliate-js/overlayer.js'
import { collapse as collapseCFI } from 'foliate-js/epubcfi.js'
import type { OpenedBook } from '../../../shared/api'
import { useI18n } from '../i18n/i18n'
import { SettingsPanel } from '../settings/SettingsPanel'
import { buildBookCSS, type ReaderSettings } from '../settings/settings'
import { AnnotationsPanel } from './annotations/AnnotationsPanel'
import { argbToCss, DEFAULT_COLOR } from './annotations/colors'
import { NoteDialog } from './annotations/NoteDialog'
import { SelectionPopup } from './annotations/SelectionPopup'
import { annotationStore, type Annotation, type AnnotationStore } from './annotations/store'
import { bookAuthor, bookTitle, coverDataUrl } from './bookMeta'
import {
  anchorOffset,
  countToPoint,
  getCurrentLocator,
  goToSectionOffset,
  sectionOffsetToTextRange,
  textRangeToSectionOffset,
  type FoliateAnchor,
} from './locator'
import { findMoonAnnotations, resolveMoonHighlights, type MoonHighlight } from './moonAnnotations'
import { findMoonPosition, moonTarget } from './moonPosition'
import { ProgressBar } from './ProgressBar'
import { SearchPanel } from './SearchPanel'
import { TocPanel } from './TocPanel'

export interface BookMeta {
  title: string
  author: string
  cover?: string
}

export interface ReaderProgress {
  cfi: string
  fraction: number
}

interface Props {
  book: OpenedBook
  bookKey: string
  initialCfi?: string
  /** Cuándo se movió por última vez la posición en este PC (ms), para compararla con Moon+. */
  localPositionAt?: number
  /** Abrir directamente en esta anotación (`moon:<id>` o id local), desde la vista "Subrayados". */
  focusAnnotationId?: string
  /** Texto del botón de volver (la pestaña de la que se viene). */
  backLabel?: string
  settings: ReaderSettings
  onSettingsChange(s: ReaderSettings): void
  onClose(): void
  onMeta?(meta: BookMeta): void
  onProgress?(p: ReaderProgress): void
  store?: AnnotationStore
}

type Panel = 'toc' | 'search' | 'settings' | 'annotations' | null

interface Location {
  fraction: number
  chapter: string
  tocHref: string | null
  cfi: string
  sectionIndex: number
  /** Offsets visibles (inicio/fin) dentro de la sección, para saber si hay marcador. */
  start: number
  end: number
}

interface Popup {
  rect: { left: number; top: number; bottom: number; width: number }
  /** Subrayado existente que se edita, o selección nueva. */
  annotation?: Annotation
  selection?: { range: Range; index: number; doc: Document }
}

const isEditable = (t: EventTarget | null) =>
  t instanceof Element && !!t.closest('input, textarea, select, [contenteditable="true"]')

/** Rectángulo de un rango del iframe en coordenadas de la ventana principal. */
function rectInWindow(range: Range): Popup['rect'] | null {
  const doc = range.startContainer.ownerDocument
  const frame = doc?.defaultView?.frameElement
  const r = Array.from(range.getClientRects()).find((x) => x.width > 0) ?? range.getBoundingClientRect()
  if (!frame) return null
  const f = frame.getBoundingClientRect()
  return { left: f.left + r.left, top: f.top + r.top, bottom: f.top + r.bottom, width: r.width }
}

/**
 * Ayuda de solo lectura para los tests de compatibilidad: resuelve una posición de Moon+
 * (capítulo, offset, longitud) a sección y texto, por el mismo camino que al abrir el libro.
 */
function exposeMoonLocate(v: View) {
  ;(window as unknown as Record<string, unknown>).__myreaderMoonLocate = async (chapter: number, offset: number, length: number) => {
    const t = moonTarget(v, { chapter, subChapter: 0 })
    if (t.section == null) return null
    const doc = await v.book.sections[t.section]?.createDocument?.()
    if (!doc) return null
    const start = anchorOffset(doc, t.anchor) + offset
    return { section: t.section, start, text: sectionOffsetToTextRange(doc, start, length).toString() }
  }
}
function applyLayout(view: View, s: ReaderSettings) {
  const r = view.renderer
  r.setAttribute('flow', s.flow)
  r.setAttribute('gap', `${s.margin}%`)
  r.setAttribute('margin', '48px')
  r.setAttribute('max-inline-size', '720px')
  r.setAttribute('max-column-count', String(s.flow === 'scrolled' ? 1 : s.columns))
  // PDF y CBZ (maquetación fija) no admiten estilos: se ignoran los ajustes de texto.
  r.setStyles?.(buildBookCSS(s))
}

export function ReaderView({
  book,
  bookKey,
  initialCfi,
  localPositionAt,
  focusAnnotationId,
  backLabel,
  settings,
  onSettingsChange,
  onClose,
  onMeta,
  onProgress,
  store = annotationStore,
}: Props) {
  const { t, locale } = useI18n()
  const i18nRef = useRef({ t, locale })
  i18nRef.current = { t, locale }
  const back = backLabel ?? t.header.tabs.biblioteca
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<View | null>(null)
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [toc, setToc] = useState<TocItem[]>([])
  const [title, setTitle] = useState(book.filename)
  const [loc, setLoc] = useState<Location | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const [popup, setPopup] = useState<Popup | null>(null)
  const [noteFor, setNoteFor] = useState<Annotation | null>(null)
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [sectionFractions, setSectionFractions] = useState<number[]>([])
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement)
  /** Aviso cuando se abre en la posición que dejó Moon+ en el móvil. */
  const [remoteNotice, setRemoteNotice] = useState<{
    /** `jumped`: se abrió en la de Moon+; `offer`: se abrió en la del PC (más reciente) y se ofrece la de Moon+. */
    mode: 'jumped' | 'offer'
    percent: string
    detail: string
    previousCfi?: string
    goToRemote?: () => Promise<void>
  } | null>(null)

  /** Subrayados del `.an` de Moon+ (solo lectura). */
  const [moonHighlights, setMoonHighlights] = useState<MoonHighlight[]>([])
  const allAnnotations = useMemo<Annotation[]>(() => [...annotations, ...moonHighlights], [annotations, moonHighlights])
  const annotationsRef = useRef<Annotation[]>([])
  annotationsRef.current = allAnnotations
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const callbacks = useRef({ onMeta, onProgress, onClose })
  callbacks.current = { onMeta, onProgress, onClose }
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {})

  // ─── Anotaciones del almacén ──────────────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true
    void store.list(bookKey).then((l) => alive && setAnnotations(l))
    const unsub = store.subscribe(bookKey, (l) => setAnnotations(l))
    return () => {
      alive = false
      unsub()
    }
  }, [store, bookKey])

  // ─── Apertura del libro con foliate-js ────────────────────────────────────────────────────
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let cancelled = false
    const v = document.createElement('foliate-view')
    v.className = 'foliate-host'
    host.append(v)
    viewRef.current = v

    let wheelLock = 0
    const onWheel = (e: WheelEvent) => {
      if (v.renderer?.scrolled || e.ctrlKey) return
      const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
      if (Math.abs(d) < 4) return
      e.preventDefault()
      const now = Date.now()
      if (now - wheelLock < 350) return
      wheelLock = now
      void (d > 0 ? v.next() : v.prev())
    }
    host.addEventListener('wheel', onWheel, { passive: false })

    v.addEventListener('relocate', (e) => {
      const d = (e as CustomEvent<RelocateDetail>).detail
      const sectionIndex = d.section?.current ?? v.renderer.getContents()[0]?.index ?? 0
      let start = 0
      let end = 0
      if (d.range) {
        const body = d.range.startContainer.ownerDocument?.body
        if (body) {
          start = countToPoint(body, d.range.startContainer, d.range.startOffset)
          end = countToPoint(body, d.range.endContainer, d.range.endOffset)
        }
      }
      setLoc({
        fraction: d.fraction ?? 0,
        chapter: d.tocItem?.label?.trim() ?? '',
        tocHref: d.tocItem?.href ?? null,
        cfi: d.cfi,
        sectionIndex,
        start,
        end,
      })
      setPopup((p) => (p?.selection ? p : null))
      if (d.cfi) callbacks.current.onProgress?.({ cfi: d.cfi, fraction: d.fraction ?? 0 })
    })

    v.addEventListener('load', (e) => {
      const { doc, index } = (e as CustomEvent<{ doc: Document; index: number }>).detail
      doc.addEventListener('keydown', (ev) => keyHandlerRef.current(ev))
      doc.addEventListener('wheel', onWheel, { passive: false })
      const checkSelection = () =>
        setTimeout(() => {
          const sel = doc.getSelection()
          if (!sel || sel.isCollapsed || !sel.rangeCount) return
          const range = sel.getRangeAt(0).cloneRange()
          if (!range.toString().trim()) return
          const rect = rectInWindow(range)
          if (rect) setPopup({ rect, selection: { range, index, doc } })
        }, 0)
      doc.addEventListener('pointerup', checkSelection)
      doc.addEventListener('keyup', (ev) => ev.shiftKey && checkSelection())
      doc.addEventListener('selectionchange', () => {
        const sel = doc.getSelection()
        if (!sel || sel.isCollapsed) setPopup((p) => (p?.selection ? null : p))
      })
    })

    v.addEventListener('create-overlay', (e) => {
      const { index } = (e as CustomEvent<{ index: number }>).detail
      for (const a of annotationsRef.current)
        if (a.kind === 'highlight' && a.sectionIndex === index) void v.addAnnotation({ value: a.cfi })
    })
    v.addEventListener('draw-annotation', (e) => {
      const { draw, annotation } = (e as CustomEvent<import('foliate-js/view.js').DrawAnnotationDetail>).detail
      const a = annotationsRef.current.find((x) => x.cfi === annotation.value)
      draw(Overlayer.highlight, { color: argbToCss(a?.color ?? DEFAULT_COLOR) })
    })
    v.addEventListener('show-annotation', (e) => {
      const { value, range } = (e as CustomEvent<{ value: string; range: Range }>).detail
      const a = annotationsRef.current.find((x) => x.cfi === value)
      const rect = range && rectInWindow(range)
      if (a && rect) setPopup({ rect, annotation: a })
    })
    v.addEventListener('external-link', (e) => {
      // Los enlaces externos los abre el proceso principal en el navegador.
      e.preventDefault()
    })

    void (async () => {
      try {
        const file = new File([book.data], book.filename)
        await v.open(file)
        if (cancelled) return
        applyLayout(v, settingsRef.current)
        const b = v.book
        const t = bookTitle(b, book.filename.replace(/\.[^.]+$/, ''))
        setTitle(t)
        setToc(b.toc ?? [])
        setSectionFractions(v.getSectionFractions())
        // Posición de Moon+ (Dropbox o .po junto al fichero): si es más reciente que la de este
        // PC, se abre allí; si no, se abre en la del PC y se ofrece ir a la de Moon+.
        const remote = await findMoonPosition(book)
        if (cancelled) return
        const remoteTarget = remote && moonTarget(v, remote.position)
        // Si se abre para ir a una anotación concreta, no se salta a la posición de Moon+.
        const useRemote =
          !focusAnnotationId &&
          !!remoteTarget &&
          (!initialCfi || !localPositionAt || Date.parse(remote.serverModified) > localPositionAt)
        const goToRemote = async () => {
          if (!remote || !remoteTarget) return
          if (remoteTarget.section != null)
            await goToSectionOffset(v, remoteTarget.section, remote.position.offset, undefined, remoteTarget.anchor)
          else await v.goToFraction(remote.position.percent / 100)
        }
        const describe = () =>
          remote && remoteTarget
            ? i18nRef.current.t.reader.positionDetail({
                local: remote.source === 'local',
                date: new Date(remote.serverModified).toLocaleString(i18nRef.current.locale),
                chapter: `${remote.position.chapter}@${remote.position.subChapter}`,
                offset: remote.position.offset,
                section: remoteTarget.section ?? null,
              })
            : ''
        if (useRemote && remoteTarget && remote) {
          await v.init({ lastLocation: null, showTextStart: false })
          if (cancelled) return
          await goToRemote()
          setRemoteNotice({
            mode: 'jumped',
            percent: remote.position.percentText ?? String(remote.position.percent),
            detail: describe(),
            previousCfi: initialCfi,
          })
        } else {
          await v.init({ lastLocation: initialCfi ?? null, showTextStart: true })
          if (remote && remoteTarget && !focusAnnotationId)
            setRemoteNotice({
              mode: 'offer',
              percent: remote.position.percentText ?? String(remote.position.percent),
              detail: describe(),
              goToRemote,
            })
        }        if (cancelled) return
        exposeMoonLocate(v)
        setView(v)
        // Subrayados de Moon+: se sitúan en segundo plano y se dibujan al terminar.
        void findMoonAnnotations(book)
          .then((r) => (r ? resolveMoonHighlights(v, r.annotations) : []))
          .then((list) => {
            if (cancelled) return
            annotationsRef.current = [...annotationsRef.current.filter((a) => a.source !== 'moon'), ...list]
            setMoonHighlights(list)
            for (const h of list) void v.addAnnotation({ value: h.cfi })
          })
          .catch((e) => console.error('Subrayados de Moon+:', e))
        const meta: BookMeta = { title: t, author: bookAuthor(b) }
        callbacks.current.onMeta?.(meta)
        void coverDataUrl(b).then((cover) => !cancelled && cover && callbacks.current.onMeta?.({ ...meta, cover }))
      } catch (e) {
        console.error(e)
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      }
    })()

    return () => {
      cancelled = true
      host.removeEventListener('wheel', onWheel)
      try {
        v.close()
      } catch {
        /* puede no haber terminado de abrir */
      }
      v.remove()
      viewRef.current = null
      setView(null)
    }
    // `initialCfi` solo se usa al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book])

  // ─── Ir a la anotación pedida (vista "Subrayados") ─────────────────────────────────────────
  const focusedRef = useRef(false)
  useEffect(() => {
    if (!view || !focusAnnotationId || focusedRef.current) return
    const a = allAnnotations.find((x) => x.id === focusAnnotationId)
    if (!a) return // las de Moon+ llegan un poco después
    focusedRef.current = true
    if (a.kind === 'bookmark') void goToSectionOffset(view, a.sectionIndex, a.charOffset)
    else void view.goTo(a.cfi)
  }, [view, allAnnotations, focusAnnotationId])

  // ─── Ajustes aplicados en vivo ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (view) applyLayout(view, settings)
  }, [view, settings])

  // ─── Pantalla completa ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen().catch(() => {})
  }, [])

  // ─── Acciones ─────────────────────────────────────────────────────────────────────────────
  const goTo = useCallback((target: string) => {
    const v = viewRef.current
    if (!v) return
    setPopup(null)
    void v.goTo(target)
  }, [])

  const bookmarksHere = useMemo(() => {
    if (!loc) return []
    return annotations.filter(
      (a) =>
        a.kind === 'bookmark' &&
        a.sectionIndex === loc.sectionIndex &&
        a.charOffset >= loc.start &&
        (a.charOffset < loc.end || (loc.end === loc.start && a.charOffset === loc.start)),
    )
  }, [annotations, loc])

  const toggleBookmark = useCallback(async () => {
    const v = viewRef.current
    if (!v || !v.lastLocation) return
    if (bookmarksHere.length) {
      for (const b of bookmarksHere) await store.remove(bookKey, b.id)
      return
    }
    const here = getCurrentLocator(v)
    if (!here) return
    const range = v.lastLocation.range
    await store.add(bookKey, {
      kind: 'bookmark',
      cfi: collapseCFI(v.lastLocation.cfi),
      sectionIndex: here.sectionIndex,
      charOffset: here.charOffset,
      length: 0,
      text: (range?.toString() ?? '').replace(/\s+/g, ' ').trim().slice(0, 140),
      color: DEFAULT_COLOR,
      note: '',
      chapter: v.lastLocation.tocItem?.label?.trim(),
    })
  }, [bookmarksHere, store, bookKey])

  const createHighlight = useCallback(
    async (color: number, openNote = false) => {
      const v = viewRef.current
      const sel = popup?.selection
      if (!v || !sel) return
      const { range, index, doc } = sel
      const cfi = v.getCFI(index, range)
      const off = textRangeToSectionOffset(range, index)
      const a = await store.add(bookKey, {
        kind: 'highlight',
        cfi,
        sectionIndex: index,
        charOffset: off.charOffset,
        length: off.length,
        text: range.toString(),
        color,
        note: '',
        chapter: v.getProgressOf(index, range)?.tocItem?.label?.trim() ?? loc?.chapter,
      })
      annotationsRef.current = [...annotationsRef.current, a]
      void v.addAnnotation({ value: cfi })
      doc.getSelection()?.removeAllRanges()
      setPopup(null)
      if (openNote) setNoteFor(a)
    },
    [popup, store, bookKey, loc],
  )

  const recolor = useCallback(
    async (a: Annotation, color: number) => {
      if (a.source === 'moon') return // los de Moon+ son de solo lectura
      const v = viewRef.current
      const updated = await store.update(bookKey, a.id, { color })
      if (!updated || !v) return
      annotationsRef.current = annotationsRef.current.map((x) => (x.id === a.id ? updated : x))
      void v.addAnnotation({ value: a.cfi })
      setPopup(null)
    },
    [store, bookKey],
  )

  const deleteAnnotation = useCallback(
    async (a: Annotation) => {
      if (a.source === 'moon') return // los de Moon+ son de solo lectura
      const v = viewRef.current
      await store.remove(bookKey, a.id)
      if (v && a.kind === 'highlight') void v.deleteAnnotation({ value: a.cfi })
      setPopup(null)
    },
    [store, bookKey],
  )

  const saveNote = useCallback(
    async (a: Annotation, note: string) => {
      if (a.source === 'moon') return // los de Moon+ son de solo lectura
      await store.update(bookKey, a.id, { note: note.trim() })
      setNoteFor(null)
    },
    [store, bookKey],
  )

  // ─── Teclado ──────────────────────────────────────────────────────────────────────────────
  keyHandlerRef.current = (e: KeyboardEvent) => {
    const v = viewRef.current
    if (!v || isEditable(e.target) || noteFor) return
    const ctrl = e.ctrlKey || e.metaKey
    const scrolled = settingsRef.current.flow === 'scrolled'
    let handled = true
    if (ctrl && e.key.toLowerCase() === 'f') setPanel('search')
    else if (ctrl && e.key.toLowerCase() === 'b') void toggleBookmark()
    else if (ctrl || e.altKey) handled = false
    else if (e.key === 'ArrowLeft') void v.goLeft()
    else if (e.key === 'ArrowRight') void v.goRight()
    else if (e.key === 'PageUp' || (!scrolled && e.key === 'ArrowUp')) void v.prev()
    else if (e.key === 'PageDown' || (!scrolled && e.key === 'ArrowDown') || (e.key === ' ' && !e.shiftKey))
      void v.next()
    else if (e.key === ' ' && e.shiftKey) void v.prev()
    else if (e.key === 'Home') void v.goToFraction(0)
    else if (e.key === 'End') void v.goToFraction(1)
    else if (e.key === 'F11') toggleFullscreen()
    else if (e.key === 'Escape') {
      if (popup) setPopup(null)
      else if (panel) setPanel(null)
      else handled = false
    } else if (e.key === 'Backspace') callbacks.current.onClose()
    else if (e.key === 't' || e.key === 'i') setPanel((p) => (p === 'toc' ? null : 'toc'))
    else if (e.key === 'a') setPanel((p) => (p === 'annotations' ? null : 'annotations'))
    else handled = false
    if (handled) e.preventDefault()
  }
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandlerRef.current(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  const togglePanel = (p: Exclude<Panel, null>) => setPanel((cur) => (cur === p ? null : p))
  const bookmarked = bookmarksHere.length > 0

  return (
    <div
      className="reader"
      data-testid="reader"
      data-cfi={loc?.cfi ?? ''}
      data-fraction={loc?.fraction ?? ''}
      data-section={loc?.sectionIndex ?? ''}
      data-moon-highlights={moonHighlights.length}
      data-moon-unanchored={moonHighlights.filter((h) => h.anchoring === 'offset').length}
      data-start={loc?.start ?? ''}
      data-end={loc?.end ?? ''}
      data-ready={view ? 'true' : 'false'}
    >
      <header className="toolbar">
        <button className="icon-btn" onClick={onClose} title={t.reader.back(back)} data-testid="btn-back">
          ← <span className="toolbar__label">{back}</span>
        </button>
        <button
          className={`icon-btn${panel === 'toc' ? ' is-active' : ''}`}
          onClick={() => togglePanel('toc')}
          title={t.reader.tocHint}
          data-testid="btn-toc"
        >
          ☰ <span className="toolbar__label">{t.reader.toc}</span>
        </button>
        <h1 className="toolbar__title" title={title}>
          {title}
        </h1>
        <button
          className={`icon-btn${panel === 'search' ? ' is-active' : ''}`}
          onClick={() => togglePanel('search')}
          title={t.reader.searchHint}
          data-testid="btn-search"
        >
          🔍 <span className="toolbar__label">{t.reader.search}</span>
        </button>
        <button
          className={`icon-btn${bookmarked ? ' is-active' : ''}`}
          onClick={() => void toggleBookmark()}
          title={bookmarked ? t.reader.removeBookmark : t.reader.addBookmark}
          aria-pressed={bookmarked}
          data-testid="btn-bookmark"
        >
          {bookmarked ? '🔖' : '🏷'} <span className="toolbar__label">{t.reader.bookmark}</span>
        </button>
        <button
          className={`icon-btn${panel === 'annotations' ? ' is-active' : ''}`}
          onClick={() => togglePanel('annotations')}
          title={t.reader.annotationsHint}
          data-testid="btn-annotations"
        >
          ✎ <span className="toolbar__label">{t.reader.annotations}</span>
        </button>
        <button
          className={`icon-btn${panel === 'settings' ? ' is-active' : ''}`}
          onClick={() => togglePanel('settings')}
          title={t.reader.settingsHint}
          data-testid="btn-settings"
        >
          Aa <span className="toolbar__label">{t.reader.settings}</span>
        </button>
        <button
          className="icon-btn"
          onClick={toggleFullscreen}
          title={fullscreen ? t.reader.exitFullscreen : t.reader.fullscreen}
          data-testid="btn-fullscreen"
        >
          {fullscreen ? '⤡' : '⤢'}
        </button>
      </header>

      <div className="reader__body">
        <div className="reader__book" ref={hostRef} />
        {settings.flow === 'paginated' && view && (
          <>
            <button
              className="page-zone page-zone--left"
              aria-label={t.reader.prevPage}
              onClick={() => void view.goLeft()}
              data-testid="zone-left"
            />
            <button
              className="page-zone page-zone--right"
              aria-label={t.reader.nextPage}
              onClick={() => void view.goRight()}
              data-testid="zone-right"
            />
          </>
        )}
        {remoteNotice && view && (
          <div
            className="banner banner--info reader__notice"
            role="status"
            data-testid="remote-position-notice"
            data-mode={remoteNotice.mode}
          >
            <span>
              {remoteNotice.mode === 'jumped'
                ? t.reader.jumpedToMoon(remoteNotice.percent)
                : t.reader.offerMoon(remoteNotice.percent)}
              <br />
              <small className="muted" data-testid="remote-position-detail">
                {remoteNotice.detail}
              </small>
            </span>
            <span className="reader__notice-actions">
              {remoteNotice.goToRemote && (
                <button
                  className="btn btn--primary"
                  data-testid="btn-go-moon-position"
                  onClick={() => {
                    void remoteNotice.goToRemote!()
                    setRemoteNotice(null)
                  }}
                >
                  {t.reader.goToMoon}
                </button>
              )}
              {remoteNotice.previousCfi && (
                <button
                  className="btn"
                  onClick={() => {
                    goTo(remoteNotice.previousCfi!)
                    setRemoteNotice(null)
                  }}
                >
                  {t.reader.backToPc}
                </button>
              )}
              <button className="icon-btn" aria-label={t.common.dismiss} onClick={() => setRemoteNotice(null)}>
                ×
              </button>
            </span>
          </div>
        )}
        {!view && !error && <div className="reader__loading">{t.reader.loading}</div>}
        {error && (
          <div className="reader__error" role="alert">
            <p>{t.reader.openError(book.filename)}</p>
            <p className="muted">{error}</p>
            <button className="btn" onClick={onClose}>
              {t.reader.backToLibrary}
            </button>
          </div>
        )}

        {panel === 'toc' && (
          <TocPanel
            toc={toc}
            currentHref={loc?.tocHref ?? null}
            onSelect={(href) => {
              goTo(href)
              setPanel(null)
            }}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === 'search' && <SearchPanel view={view} onSelect={goTo} onClose={() => setPanel(null)} />}
        {panel === 'settings' && (
          <SettingsPanel settings={settings} onChange={onSettingsChange} onClose={() => setPanel(null)} />
        )}
        {panel === 'annotations' && (
          <AnnotationsPanel
            annotations={allAnnotations}
            onSelect={(a) => {
              const v = viewRef.current
              // Los marcadores se abren por offset (formato Moon+): ver goToSectionOffset.
              if (a.kind === 'bookmark' && v) void goToSectionOffset(v, a.sectionIndex, a.charOffset)
              else goTo(a.cfi)
            }}
            onEditNote={(a) => setNoteFor(a)}
            onDelete={(a) => void deleteAnnotation(a)}
            onClose={() => setPanel(null)}
          />
        )}
      </div>

      <ProgressBar
        fraction={loc?.fraction ?? 0}
        chapter={loc?.chapter ?? ''}
        sectionFractions={sectionFractions}
        onJump={(f) => {
          const v = viewRef.current
          if (v) void v.goToFraction(f)
        }}
      />

      {popup && (
        <SelectionPopup
          rect={popup.rect}
          existing={!!popup.annotation}
          readOnly={popup.annotation?.source === 'moon'}
          note={popup.annotation?.source === 'moon' ? popup.annotation.note : undefined}
          currentColor={popup.annotation?.color}
          hasNote={!!popup.annotation?.note}
          onColor={(c) => (popup.annotation ? void recolor(popup.annotation, c) : void createHighlight(c))}
          onNote={() => {
            if (popup.annotation) {
              setNoteFor(popup.annotation)
              setPopup(null)
            } else void createHighlight(DEFAULT_COLOR, true)
          }}
          onCopy={() => {
            const text = popup.annotation?.text ?? popup.selection?.range.toString() ?? ''
            void navigator.clipboard?.writeText(text).catch(() => {})
            setPopup(null)
          }}
          onDelete={popup.annotation ? () => void deleteAnnotation(popup.annotation!) : undefined}
        />
      )}
      {noteFor && (
        <NoteDialog
          quote={noteFor.text}
          initialNote={noteFor.note}
          onSave={(n) => void saveNote(noteFor, n)}
          onCancel={() => setNoteFor(null)}
        />
      )}
    </div>
  )
}
