/**
 * Puente de posiciones entre foliate-js y Moon+ Reader.
 *
 * Moon+ guarda posiciones (`.po`) y subrayados (`.an`) como **índice de capítulo** (entrada del
 * spine) + **offset en caracteres** dentro del capítulo (y una "subdivisión" que aquí vale 0;
 * ver `docs/moonplus-sync-format.md`). foliate-js, en cambio, trabaja con rangos DOM y CFI.
 * Este módulo convierte entre ambos:
 *
 *  - `getCurrentLocator(view)`               posición visible → `{ sectionIndex, charOffset }`
 *  - `goToSectionOffset(view, i, offset)`    `{ sectionIndex, charOffset }` → navega allí
 *  - `textRangeToSectionOffset(range, i)`    rango (subrayado) → `{ sectionIndex, charOffset, length }`
 *  - `sectionOffsetToTextRange(doc, o, len)` y `sectionOffsetToCFI(view, …)`: el camino inverso
 *
 * ## Cómo se cuentan los caracteres
 *
 * El offset es el número de caracteres de texto (nodos `Text`) desde el principio del `<body>`
 * de la sección hasta el punto. Las unidades son **unidades UTF-16** (como `String.length` en
 * JavaScript y en Java, que es lo que usa Moon+): un emoji fuera del BMP cuenta 2.
 *
 * Todavía no sabemos con exactitud cómo cuenta Moon+ (¿colapsa espacios? ¿cuenta saltos entre
 * párrafos? ¿le afectan los ajustes `indent`/`trim` del `.an`?), así que la forma de contar es
 * una **estrategia intercambiable** (`CountingStrategy`):
 *
 *  - `RAW_TEXT` (`raw`): cuenta todo el `textContent`, espacios y saltos de línea del XHTML
 *    incluidos. Es lo más simple y lo predeterminado.
 *  - `NORMALIZED_WHITESPACE` (`normalized`): colapsa cada racha de espacios en blanco ASCII
 *    (espacio, tabulador, salto de línea…) en un único carácter y no cuenta los espacios del
 *    principio de la sección, como haría un motor que extrae el texto "visible".
 *
 *  - `MOON_TEXT` (`moon`, **predeterminada**): la forma de contar de Moon+, validada con un
 *    libro real (bloques y `<br>` = 1 salto; ver `moonText.ts`). Necesita un índice por sección.
 *
 * El texto exacto del subrayado se guarda aparte (`Annotation.text`) para poder reanclar si los
 * offsets no casan. Ojo: el `sectionIndex` de este módulo es el del spine; el "capítulo" de Moon+
 * se traduce con `@core/locator/chapters`.
 */

import { buildMoonIndex, type MoonTextIndex } from './moonText'

// ─── Estrategias de conteo ──────────────────────────────────────────────────────────────────

export interface CountingStrategy {
  readonly id: string
  readonly description: string
  /** Si devuelve `false`, el nodo de texto no cuenta (p. ej. dentro de `<script>`). */
  acceptNode(node: Text): boolean
  /**
   * Crea una función de peso con estado para recorrer una sección desde el principio. Para
   * cada unidad UTF-16 (`text[i]`) devuelve cuántos caracteres cuenta: 0 o 1. Se llama en
   * orden de documento, sin saltarse ninguna unidad de los nodos aceptados.
   */
  createWeigher(): ((text: string, i: number) => number) | null
  /**
   * Estrategias que no se pueden expresar unidad a unidad (saltos virtuales de bloque y `<br>`)
   * construyen un índice completo de la sección. Si existe, tiene prioridad sobre `createWeigher`.
   */
  buildIndex?(root: Node): MoonTextIndex
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT'])
const acceptVisible = (node: Text): boolean => {
  const parent = node.parentElement
  return !parent || !SKIP_TAGS.has(parent.tagName.toUpperCase())
}

const isAsciiSpace = (c: number) => c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d

export interface StrategyOptions {
  id: string
  description?: string
  /** Colapsar rachas de espacios en blanco ASCII en uno solo. */
  collapseWhitespace?: boolean
  /** No contar los espacios en blanco del principio de la sección (solo con `collapseWhitespace`). */
  trimStart?: boolean
  /** Filtro adicional de nodos. */
  acceptNode?: (node: Text) => boolean
}

export function makeStrategy(opts: StrategyOptions): CountingStrategy {
  const accept = opts.acceptNode
  return {
    id: opts.id,
    description: opts.description ?? opts.id,
    acceptNode: accept ? (n) => acceptVisible(n) && accept(n) : acceptVisible,
    createWeigher: () => {
      if (!opts.collapseWhitespace) return null // `null` = cada unidad cuenta 1 (vía rápida)
      let prevSpace = opts.trimStart ?? false
      return (text, i) => {
        if (isAsciiSpace(text.charCodeAt(i))) {
          if (prevSpace) return 0
          prevSpace = true
          return 1
        }
        prevSpace = false
        return 1
      }
    },
  }
}

export const RAW_TEXT = makeStrategy({
  id: 'raw',
  description: 'textContent tal cual (unidades UTF-16)',
})

export const NORMALIZED_WHITESPACE = makeStrategy({
  id: 'normalized',
  description: 'espacios colapsados y sin espacios iniciales',
  collapseWhitespace: true,
  trimStart: true,
})

/** Conteo de Moon+ Reader (validado con un libro real; ver `moonText.ts`). Es el predeterminado. */
export const MOON_TEXT: CountingStrategy = {
  id: 'moon',
  description: 'como Moon+: bloques y <br> = 1 salto, espacios colapsados y recortados por línea',
  acceptNode: acceptVisible,
  createWeigher: () => null,
  buildIndex: (root) => cachedIndex(root),
}

// Un índice por sección; se reconstruye si el contenido cambia (huella barata: longitud del
// texto y número de elementos).
const indexCache = new WeakMap<Node, { sig: string; idx: MoonTextIndex }>()
function cachedIndex(root: Node): MoonTextIndex {
  const els = (root as Element).getElementsByTagName?.('*').length ?? 0
  const sig = `${root.textContent?.length ?? 0}:${els}`
  const hit = indexCache.get(root)
  if (hit && hit.sig === sig && stillAttached(hit.idx, root)) return hit.idx
  const idx = buildMoonIndex(root)
  indexCache.set(root, { sig, idx })
  return idx
}

/** El índice apunta a nodos que siguen en `root` (si se sustituyó el contenido, no). */
function stillAttached(idx: MoonTextIndex, root: Node): boolean {
  for (let n = 0; n < Math.min(idx.length, 64); n++) {
    const u = idx.unitAt(n)
    if (u) return root.contains(u.node)
  }
  return true
}

export const STRATEGIES: Record<string, CountingStrategy> = {
  [RAW_TEXT.id]: RAW_TEXT,
  [NORMALIZED_WHITESPACE.id]: NORMALIZED_WHITESPACE,
  [MOON_TEXT.id]: MOON_TEXT,
}

let defaultStrategy: CountingStrategy = MOON_TEXT
export const getDefaultStrategy = (): CountingStrategy => defaultStrategy
export function setDefaultStrategy(s: CountingStrategy): void {
  defaultStrategy = s
}

// ─── Aritmética de offsets sobre el DOM ─────────────────────────────────────────────────────

const SHOW_TEXT = 4 // NodeFilter.SHOW_TEXT (sin depender del global en tests)

function* textNodes(root: Node, strategy: CountingStrategy): Generator<Text> {
  const doc = root.ownerDocument ?? (root as Document)
  const walker = doc.createTreeWalker(root, SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (strategy.acceptNode(n as Text)) yield n as Text
  }
}

/** ¿Está el nodo de texto `t` entero antes del punto (`container`, `offset`)? (`t !== container`) */
function isBefore(t: Text, container: Node, offset: number): boolean {
  if (container.nodeType === 3 /* TEXT_NODE */ || !container.hasChildNodes()) {
    // Punto dentro de un nodo sin hijos: `t` está antes si lo precede.
    return (container.compareDocumentPosition(t) & 2) /* PRECEDING */ !== 0
  }
  const ref = container.childNodes[offset]
  if (ref) {
    const pos = ref.compareDocumentPosition(t)
    return (pos & 2) !== 0 && (pos & 16) /* CONTAINED_BY */ === 0
  }
  // Punto al final de `container`: cuenta todo lo que hay dentro y antes.
  return container.contains(t) || (container.compareDocumentPosition(t) & 2) !== 0
}

function weigh(text: string, end: number, weigher: ((t: string, i: number) => number) | null): number {
  if (!weigher) return end
  let n = 0
  for (let i = 0; i < end; i++) n += weigher(text, i)
  return n
}

/** Caracteres contados desde el principio de `root` hasta el punto (`container`, `offset`). */
export function countToPoint(
  root: Node,
  container: Node,
  offset: number,
  strategy: CountingStrategy = defaultStrategy,
): number {
  if (strategy.buildIndex) return indexCountToPoint(strategy.buildIndex(root), root, container, offset)
  const weigher = strategy.createWeigher()
  let total = 0
  for (const t of textNodes(root, strategy)) {
    if (t === container) return total + weigh(t.data, Math.min(offset, t.data.length), weigher)
    if (!isBefore(t, container, offset)) return total
    total += weigh(t.data, t.data.length, weigher)
  }
  return total
}

/** Total de caracteres contados en `root`. */
export function countAll(root: Node, strategy: CountingStrategy = defaultStrategy): number {
  if (strategy.buildIndex) return strategy.buildIndex(root).length
  const weigher = strategy.createWeigher()
  let total = 0
  for (const t of textNodes(root, strategy)) total += weigh(t.data, t.data.length, weigher)
  return total
}

export interface DomPoint {
  node: Node
  offset: number
}

/**
 * Punto DOM correspondiente al carácter contado número `count` desde el principio de `root`.
 *
 * - `forward` (inicio de un rango): justo antes del carácter `count` (saltando lo que no cuenta).
 * - `backward` (fin de un rango): justo después del carácter `count - 1`.
 *
 * Si `count` supera el total, devuelve el final del último nodo de texto.
 */
export function pointAtCount(
  root: Node,
  count: number,
  strategy: CountingStrategy = defaultStrategy,
  affinity: 'forward' | 'backward' = 'forward',
): DomPoint {
  if (strategy.buildIndex) return indexPointAtCount(strategy.buildIndex(root), root, count, affinity)
  const weigher = strategy.createWeigher()
  const target = Math.max(0, Math.floor(count))
  let total = 0
  let last: Text | null = null
  if (affinity === 'backward' && target === 0) return { node: root, offset: 0 }
  for (const t of textNodes(root, strategy)) {
    last = t
    const data = t.data
    if (!weigher) {
      const len = data.length
      if (affinity === 'forward' ? total + len > target : total + len >= target) {
        return { node: t, offset: target - total }
      }
      total += len
      continue
    }
    for (let i = 0; i < data.length; i++) {
      const w = weigher(data, i)
      if (w === 0) continue
      if (affinity === 'forward' && total === target) return { node: t, offset: i }
      total += w
      if (affinity === 'backward' && total === target) return { node: t, offset: i + 1 }
    }
  }
  if (last) return { node: last, offset: last.data.length }
  return { node: root, offset: root.childNodes.length }
}

/** countToPoint con índice: un punto dentro de un elemento usa el primer texto que le sigue. */
function indexCountToPoint(idx: MoonTextIndex, root: Node, container: Node, offset: number): number {
  if (container.nodeType === 3) {
    const n = idx.countAt(container as Text, offset)
    if (n !== undefined) return n
  }
  const doc = root.ownerDocument ?? (root as Document)
  const walker = doc.createTreeWalker(root, SHOW_TEXT)
  // Primer nodo de texto en o después del punto.
  let start: Node | null
  if (container.nodeType === 3) start = container
  else start = container.childNodes[offset] ?? null
  if (start) {
    walker.currentNode = start
    let t: Node | null = start.nodeType === 3 && start !== container ? start : walker.nextNode()
    for (; t; t = walker.nextNode()) {
      const n = idx.countAt(t as Text, 0)
      if (n !== undefined) return n
    }
    return idx.length
  }
  // Punto al final de container: lo que sigue al contenedor.
  walker.currentNode = container
  let last: Node | null = container
  while (last && last.lastChild) last = last.lastChild
  walker.currentNode = last ?? container
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const n = idx.countAt(t as Text, 0)
    if (n !== undefined) return n
  }
  return idx.length
}

/** pointAtCount con índice; los saltos sin nodo se resuelven al texto contiguo. */
function indexPointAtCount(idx: MoonTextIndex, root: Node, count: number, affinity: 'forward' | 'backward'): DomPoint {
  const target = Math.max(0, Math.min(Math.floor(count), idx.length))
  if (affinity === 'forward') {
    for (let n = target; n < idx.length; n++) {
      const u = idx.unitAt(n)
      if (u) return { node: u.node, offset: u.offset }
    }
  }
  for (let n = target - 1; n >= 0; n--) {
    const u = idx.unitAt(n)
    if (u) return { node: u.node, offset: u.offset + 1 }
  }
  return { node: root, offset: 0 }
}

export interface SectionOffset {
  sectionIndex: number
  charOffset: number
}

export interface SectionTextRange extends SectionOffset {
  length: number
}

const bodyOf = (node: Node): Node => {
  const doc = node.nodeType === 9 ? (node as Document) : node.ownerDocument
  return doc?.body ?? doc?.documentElement ?? node
}

/** Offset (inicio) y longitud de un rango de texto dentro del `<body>` de su sección. */
export function textRangeToSectionOffset(
  range: Range,
  sectionIndex: number,
  strategy: CountingStrategy = defaultStrategy,
): SectionTextRange {
  const root = bodyOf(range.startContainer)
  const start = countToPoint(root, range.startContainer, range.startOffset, strategy)
  const end = range.collapsed ? start : countToPoint(root, range.endContainer, range.endOffset, strategy)
  return { sectionIndex, charOffset: start, length: Math.max(0, end - start) }
}

/** Rango DOM para `charOffset` + `length` dentro del `<body>` de `doc`. */
export function sectionOffsetToTextRange(
  doc: Document,
  charOffset: number,
  length = 0,
  strategy: CountingStrategy = defaultStrategy,
): Range {
  const root = bodyOf(doc)
  const range = doc.createRange()
  const start = pointAtCount(root, charOffset, strategy, 'forward')
  range.setStart(start.node, start.offset)
  if (length > 0) {
    const end = pointAtCount(root, charOffset + length, strategy, 'backward')
    range.setEnd(end.node, end.offset)
  } else range.collapse(true)
  return range
}

// ─── Integración con <foliate-view> ─────────────────────────────────────────────────────────

/** Lo mínimo de `<foliate-view>` que necesita el locator (facilita los tests). */
export interface LocatorView {
  lastLocation?: { range?: Range | null; section?: { current: number } } | null
  renderer: {
    getContents(): { index: number; doc: Document }[]
    goTo(target: { index: number; anchor?: (doc: Document) => Range | number }): Promise<void>
  }
  book: { sections: { createDocument?: () => Promise<Document> }[] }
  getCFI(index: number, range?: Range): string
}

/** Posición visible actual como `{ sectionIndex, charOffset }` (inicio de lo que se ve). */
export function getCurrentLocator(
  view: LocatorView,
  strategy: CountingStrategy = defaultStrategy,
): SectionOffset | null {
  const loc = view.lastLocation
  const range = loc?.range
  const contents = view.renderer.getContents()[0]
  const sectionIndex = loc?.section?.current ?? contents?.index
  if (sectionIndex == null) return null
  if (!range) return { sectionIndex, charOffset: 0 }
  const root = bodyOf(range.startContainer)
  return { sectionIndex, charOffset: countToPoint(root, range.startContainer, range.startOffset, strategy) }
}

/** Ancla de foliate-js (`book.resolveHref(href).anchor`): elemento, rango o fracción. */
export type FoliateAnchor = (doc: Document) => Node | Range | number | null | undefined

/**
 * Offset (con `strategy`) del ancla de una entrada del índice dentro de su sección. Moon+ cuenta
 * el offset de un capítulo desde ahí. Sin ancla, o si apunta al documento entero, es 0.
 */
export function anchorOffset(doc: Document, anchor: FoliateAnchor | undefined, strategy: CountingStrategy = defaultStrategy): number {
  const a = anchor?.(doc)
  if (!a || typeof a === 'number') return 0
  const root = bodyOf(doc)
  if ('startContainer' in a) return countToPoint(root, a.startContainer, a.startOffset, strategy)
  const node = a as Node
  if (node === doc || node === root || node === doc.documentElement || !node.parentNode) return 0
  const parent = node.parentNode
  return countToPoint(root, parent, Array.prototype.indexOf.call(parent.childNodes, node), strategy)
}

/**
 * Navega a `charOffset` dentro de la sección `sectionIndex`. Si se da `base` (ancla de una
 * entrada del índice), el offset cuenta desde esa ancla, como hace Moon+ con sus capítulos.
 */
export async function goToSectionOffset(
  view: LocatorView,
  sectionIndex: number,
  charOffset: number,
  strategy: CountingStrategy = defaultStrategy,
  base?: FoliateAnchor,
): Promise<void> {
  await view.renderer.goTo({
    index: sectionIndex,
    // Se ancla en el primer carácter no blanco a partir del offset, con un rango de 1
    // carácter: un rango colapsado al principio de una línea, o un espacio que "cuelga" al
    // final de la línea anterior, dan su rectángulo en la página anterior.
    anchor: (doc) => {
      const target = (base ? anchorOffset(doc, base, strategy) : 0) + charOffset
      const total = countAll(bodyOf(doc), strategy)
      for (let o = target; o < Math.min(total, target + 200); o++) {
        const r = sectionOffsetToTextRange(doc, o, 1, strategy)
        if (r.toString().trim()) return r
      }
      return sectionOffsetToTextRange(doc, target, target < total ? 1 : 0, strategy)
    },
  })
}
/**
 * CFI de foliate-js para una posición de Moon+ (sirve para dibujar subrayados que vienen del
 * móvil). Carga la sección aparte, sin mostrarla.
 */
export async function sectionOffsetToCFI(
  view: LocatorView,
  sectionIndex: number,
  charOffset: number,
  length = 0,
  strategy: CountingStrategy = defaultStrategy,
): Promise<string> {
  const section = view.book.sections[sectionIndex]
  const doc = await section?.createDocument?.()
  if (!doc) return view.getCFI(sectionIndex)
  return view.getCFI(sectionIndex, sectionOffsetToTextRange(doc, charOffset, length, strategy))
}
