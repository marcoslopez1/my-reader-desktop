/**
 * Texto de una sección tal como lo cuenta Moon+ Reader, y su correspondencia con el DOM.
 *
 * Regla deducida de un libro real (39 subrayados con capítulo, offset y texto exacto; ver
 * docs/moonplus-sync-format.md y scripts/analyze-moon-offsets.mjs):
 *
 *  1. Dentro de cada nodo de texto, cada racha de espacios en blanco cuenta como un espacio.
 *  2. Cada elemento de bloque (`p`, `div`, `h1`…) es una línea; se quitan los espacios de sus
 *     bordes, pero no los saltos de `<br>`. Las líneas vacías no cuentan.
 *  3. Las líneas se unen con un salto (`\n`, 1 carácter); cada `<br>` es un salto (1 carácter).
 *  4. Se cuenta en unidades UTF-16, como `String.length` en Java.
 *
 * Con esto, 25 de 39 subrayados caen exactamente y el resto a 1 carácter (diferencia residual
 * cerca de algunos `<br>` aún sin explicar). Para posiciones de lectura sobra; para anclar
 * subrayados se busca además el texto exacto alrededor del offset.
 */

const BLOCK_TAGS = new Set([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre', 'tr', 'section', 'article',
  'header', 'footer', 'aside', 'figure', 'figcaption', 'dt', 'dd', 'table', 'ul', 'ol', 'hr', 'body',
])
const SKIP_TAGS = new Set(['script', 'style', 'template', 'noscript', 'head', 'title'])
// Igual que `\s` en JavaScript (incluye el espacio duro U+00A0), que es lo validado.
const isSpace = (c: string) => /\s/.test(c)

export interface MoonTextIndex {
  /** Texto contado (para depurar y para buscar el texto de un subrayado). */
  readonly text: string
  readonly length: number
  /** Offset Moon+ antes de la unidad `i` del nodo `node` (`i` = `node.length` → justo después). */
  countAt(node: Text, i: number): number | undefined
  /** Nodo y offset del carácter Moon+ `n`, o `null` si es un salto sin nodo (bloque o `<br>`). */
  unitAt(n: number): { node: Text; offset: number } | null
}

interface Unit {
  node: Text | null
  offset: number
  ch: string
}

export function buildMoonIndex(root: Node): MoonTextIndex {
  const units: Unit[] = []
  let line: Unit[] = []
  let emitted = false

  const flush = () => {
    let a = 0
    let b = line.length
    while (a < b && line[a]!.ch === ' ') a++
    while (b > a && line[b - 1]!.ch === ' ') b--
    if (b > a) {
      if (emitted) units.push({ node: null, offset: 0, ch: '\n' })
      for (let k = a; k < b; k++) units.push(line[k]!)
      emitted = true
    }
    line = []
  }

  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) {
        const t = c as Text
        const data = t.data
        for (let i = 0; i < data.length; i++) {
          const ch = data[i]!
          if (isSpace(ch)) {
            if (i > 0 && isSpace(data[i - 1]!)) continue // racha dentro del mismo nodo
            line.push({ node: t, offset: i, ch: ' ' })
          } else line.push({ node: t, offset: i, ch })
        }
      } else if (c.nodeType === 1) {
        const tag = (c as Element).localName.toLowerCase()
        if (SKIP_TAGS.has(tag)) continue
        if (tag === 'br') {
          line.push({ node: null, offset: 0, ch: '\n' })
          continue
        }
        const block = BLOCK_TAGS.has(tag)
        if (block) flush()
        walk(c)
        if (block) flush()
      }
    }
  }
  walk(root)
  flush()

  // countAt: para cada nodo de texto, offset Moon+ antes de cada unidad (las que no cuentan
  // heredan el de la siguiente que sí cuenta dentro del nodo; al final, el siguiente al último).
  const perNode = new Map<Text, Int32Array>()
  const lastInNode = new Map<Text, number>()
  units.forEach((u, idx) => {
    if (!u.node) return
    let arr = perNode.get(u.node)
    if (!arr) {
      arr = new Int32Array(u.node.data.length + 1).fill(-1)
      perNode.set(u.node, arr)
    }
    arr[u.offset] = idx
    lastInNode.set(u.node, idx)
  })
  for (const [node, arr] of perNode) {
    arr[arr.length - 1] = lastInNode.get(node)! + 1
    for (let i = arr.length - 2; i >= 0; i--) if (arr[i] === -1) arr[i] = arr[i + 1]!
  }

  const text = units.map((u) => u.ch).join('')
  return {
    text,
    length: units.length,
    countAt: (node, i) => {
      const arr = perNode.get(node)
      return arr ? arr[Math.max(0, Math.min(i, arr.length - 1))] : undefined
    },
    unitAt: (n) => {
      const u = units[n]
      return u?.node ? { node: u.node, offset: u.offset } : null
    },
  }
}
