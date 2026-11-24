/**
 * Declaraciones de tipos para la parte de foliate-js que usamos (la librería es JS sin tipos).
 * Ver `node_modules/foliate-js/view.js`, `paginator.js` y `overlayer.js`.
 */

declare module 'foliate-js/view.js' {
  export interface TocItem {
    id?: number
    label: string
    href: string
    subitems?: TocItem[] | null
  }

  export interface FoliateSection {
    id: string
    linear?: string
    size: number
    cfi?: string
    load(): Promise<string> | string
    unload?(): void
    createDocument?: () => Promise<Document>
  }

  export type FoliateAnchor = (doc: Document) => Range | Element | number

  export interface FoliateBook {
    metadata?: {
      title?: string | Record<string, string>
      author?: unknown
      language?: string | string[]
      [key: string]: unknown
    }
    toc?: TocItem[]
    sections: FoliateSection[]
    dir?: string
    rendition?: { layout?: string }
    getCover?(): Promise<Blob | null> | null
    resolveHref(href: string): { index: number; anchor: FoliateAnchor } | null
  }

  export interface RelocateDetail {
    fraction: number
    section?: { current: number; total: number }
    location?: { current: number; next: number; total: number }
    time?: { section: number; total: number }
    tocItem?: TocItem | null
    pageItem?: TocItem | null
    cfi: string
    range: Range
    reason?: string
  }

  export interface DrawAnnotationDetail {
    draw(func: OverlayDrawFn, opts?: Record<string, unknown>): void
    annotation: { value: string }
    doc: Document
    range: Range
  }

  export type OverlayDrawFn = (rects: DOMRectList, opts?: Record<string, unknown>) => SVGElement

  export interface SearchExcerpt {
    pre: string
    match: string
    post: string
  }
  export interface SearchSubitem {
    cfi: string
    excerpt: SearchExcerpt
  }
  export type SearchResult =
    | 'done'
    | { progress: number }
    | { label: string; subitems: SearchSubitem[] }
    | { cfi: string; excerpt: SearchExcerpt }

  export interface SearchOptions {
    query: string
    index?: number
    matchCase?: boolean
    matchDiacritics?: boolean
    matchWholeWords?: boolean
  }

  export interface Paginator extends HTMLElement {
    readonly scrolled: boolean
    /** Solo en libros reflowables; el renderer de maquetación fija (PDF, CBZ) no lo tiene. */
    setStyles?(styles: string | [string, string]): void
    getContents(): { index: number; doc: Document; overlayer?: unknown }[]
    goTo(target: { index: number; anchor?: FoliateAnchor; select?: boolean }): Promise<void>
    next(distance?: number): Promise<void>
    prev(distance?: number): Promise<void>
    firstSection(): Promise<void>
    lastSection(): Promise<void>
    nextSection(): Promise<void>
    prevSection(): Promise<void>
    focusView(): void
    destroy(): void
  }

  export class View extends HTMLElement {
    book: FoliateBook
    renderer: Paginator
    lastLocation: RelocateDetail | null
    isFixedLayout: boolean
    open(book: File | Blob | string): Promise<void>
    close(): void
    init(opts: { lastLocation?: string | null; showTextStart?: boolean }): Promise<void>
    goTo(target: string | number): Promise<{ index: number; anchor?: FoliateAnchor } | undefined>
    goToFraction(fraction: number): Promise<void>
    goToTextStart(): Promise<unknown>
    prev(distance?: number): Promise<void>
    next(distance?: number): Promise<void>
    goLeft(): Promise<void>
    goRight(): Promise<void>
    addAnnotation(annotation: { value: string }, remove?: boolean): Promise<{ index: number; label: string } | undefined>
    deleteAnnotation(annotation: { value: string }): Promise<unknown>
    showAnnotation(annotation: { value: string }): Promise<void>
    getCFI(index: number, range?: Range): string
    resolveNavigation(target: string | number): { index: number; anchor?: FoliateAnchor } | undefined
    search(opts: SearchOptions): AsyncGenerator<SearchResult>
    clearSearch(): void
    deselect(): void
    getSectionFractions(): number[]
    getProgressOf(index: number, range?: Range): { tocItem?: TocItem | null; pageItem?: TocItem | null }
  }
}

declare module 'foliate-js/overlayer.js' {
  import type { OverlayDrawFn } from 'foliate-js/view.js'
  export class Overlayer {
    static highlight: OverlayDrawFn
    static underline: OverlayDrawFn
    static outline: OverlayDrawFn
    static squiggly: OverlayDrawFn
    static strikethrough: OverlayDrawFn
  }
}

declare module 'foliate-js/epubcfi.js' {
  export function compare(a: string, b: string): number
  export function collapse(cfi: string, toEnd?: boolean): string
}

interface HTMLElementTagNameMap {
  'foliate-view': import('foliate-js/view.js').View
}
