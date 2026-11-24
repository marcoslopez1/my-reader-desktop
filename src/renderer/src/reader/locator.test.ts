// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  countAll,
  countToPoint,
  getCurrentLocator,
  goToSectionOffset,
  makeStrategy,
  NORMALIZED_WHITESPACE,
  pointAtCount,
  RAW_TEXT,
  sectionOffsetToCFI,
  sectionOffsetToTextRange,
  textRangeToSectionOffset,
  type LocatorView,
} from './locator'

/**
 * Usa el `document` global: en happy-dom los Range de documentos creados con
 * `createHTMLDocument` se colapsan al fijar sus extremos (comparan con otro ownerDocument).
 */
function makeDoc(bodyHtml: string): Document {
  document.body.innerHTML = bodyHtml
  return document
}

/** Rango que cubre la primera aparición de `needle` (dentro de un único nodo de texto). */
function rangeOf(doc: Document, needle: string): Range {
  const walker = doc.createTreeWalker(doc.body, 4)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const i = (n as Text).data.indexOf(needle)
    if (i >= 0) {
      const r = doc.createRange()
      r.setStart(n, i)
      r.setEnd(n, i + needle.length)
      return r
    }
  }
  throw new Error(`no encontrado: ${needle}`)
}

const HTML = '<h1>Título</h1>\n  <p>Hola <b>mundo</b> cruel.</p>\n  <p>Segundo   párrafo.</p>'
// textContent del body: "Título\n  Hola mundo cruel.\n  Segundo   párrafo."

describe('estrategia raw', () => {
  let doc: Document
  beforeEach(() => {
    doc = makeDoc(HTML)
  })

  it('cuenta exactamente textContent', () => {
    expect(countAll(doc.body, RAW_TEXT)).toBe(doc.body.textContent!.length)
  })

  it('offset de un rango = índice en textContent', () => {
    const text = doc.body.textContent!
    for (const word of ['Título', 'Hola', 'mundo', 'cruel', 'Segundo', 'párrafo']) {
      const r = rangeOf(doc, word)
      const res = textRangeToSectionOffset(r, 3, RAW_TEXT)
      expect(res).toEqual({ sectionIndex: 3, charOffset: text.indexOf(word), length: word.length })
    }
  })

  it('rangos que cruzan elementos', () => {
    const r = doc.createRange()
    const hola = rangeOf(doc, 'Hola')
    const cruel = rangeOf(doc, 'cruel')
    r.setStart(hola.startContainer, hola.startOffset)
    r.setEnd(cruel.endContainer, cruel.endOffset)
    const res = textRangeToSectionOffset(r, 0, RAW_TEXT)
    expect(res.length).toBe('Hola mundo cruel'.length)
    const back = sectionOffsetToTextRange(doc, res.charOffset, res.length, RAW_TEXT)
    expect(back.toString()).toBe('Hola mundo cruel')
  })

  it('puntos con contenedor elemento', () => {
    const p = doc.querySelector('p')!
    const text = doc.body.textContent!
    // Antes del primer hijo del <p> = inicio de "Hola".
    expect(countToPoint(doc.body, p, 0, RAW_TEXT)).toBe(text.indexOf('Hola'))
    // Después del <b> (hijo 1) = inicio de " cruel."
    expect(countToPoint(doc.body, p, 2, RAW_TEXT)).toBe(text.indexOf(' cruel.'))
    // Al final del <p>.
    expect(countToPoint(doc.body, p, p.childNodes.length, RAW_TEXT)).toBe(text.indexOf('\n  Segundo'))
    // Body completo.
    expect(countToPoint(doc.body, doc.body, doc.body.childNodes.length, RAW_TEXT)).toBe(text.length)
    expect(countToPoint(doc.body, doc.body, 0, RAW_TEXT)).toBe(0)
  })

  it('ida y vuelta en todos los offsets', () => {
    const total = countAll(doc.body, RAW_TEXT)
    for (let i = 0; i <= total; i++) {
      const r = sectionOffsetToTextRange(doc, i, 0, RAW_TEXT)
      expect(countToPoint(doc.body, r.startContainer, r.startOffset, RAW_TEXT)).toBe(i)
    }
    for (let i = 0; i < total; i += 3) {
      const len = Math.min(5, total - i)
      const r = sectionOffsetToTextRange(doc, i, len, RAW_TEXT)
      expect(r.toString()).toBe(doc.body.textContent!.slice(i, i + len))
      expect(textRangeToSectionOffset(r, 0, RAW_TEXT)).toEqual({ sectionIndex: 0, charOffset: i, length: len })
    }
  })

  it('inicio en el límite entre nodos apunta al nodo siguiente (forward)', () => {
    const text = doc.body.textContent!
    const p = pointAtCount(doc.body, text.indexOf('mundo'), RAW_TEXT, 'forward')
    expect((p.node as Text).data).toBe('mundo')
    expect(p.offset).toBe(0)
    const q = pointAtCount(doc.body, text.indexOf('mundo'), RAW_TEXT, 'backward')
    expect((q.node as Text).data).toBe('Hola ')
    expect(q.offset).toBe(5)
  })

  it('offsets fuera de rango se ajustan al final', () => {
    const p = pointAtCount(doc.body, 99999, RAW_TEXT)
    expect((p.node as Text).data.endsWith('párrafo.')).toBe(true)
    expect(p.offset).toBe((p.node as Text).data.length)
  })

  it('cuenta en unidades UTF-16 (emoji = 2)', () => {
    const d = makeDoc('<p>a😀b</p>')
    const r = rangeOf(d, 'b')
    expect(textRangeToSectionOffset(r, 0, RAW_TEXT).charOffset).toBe(3)
  })

  it('ignora <script> y <style>', () => {
    const d = makeDoc('<style>p{color:red}</style><p>uno</p><script>var x = 1</script><p>dos</p>')
    expect(countAll(d.body, RAW_TEXT)).toBe('unodos'.length)
    expect(textRangeToSectionOffset(rangeOf(d, 'dos'), 0, RAW_TEXT).charOffset).toBe(3)
  })
})

describe('estrategia normalizada', () => {
  it('colapsa espacios y quita los iniciales', () => {
    const doc = makeDoc(HTML)
    const normalized = 'Título Hola mundo cruel. Segundo párrafo.'
    expect(countAll(doc.body, NORMALIZED_WHITESPACE)).toBe(normalized.length)
    for (const word of ['Título', 'Hola', 'mundo', 'cruel', 'Segundo', 'párrafo']) {
      expect(textRangeToSectionOffset(rangeOf(doc, word), 0, NORMALIZED_WHITESPACE).charOffset).toBe(
        normalized.indexOf(word),
      )
    }
  })

  it('ida y vuelta', () => {
    const doc = makeDoc('\n\n  <p>  a   b </p>\n<p>c\td</p>  ')
    const total = countAll(doc.body, NORMALIZED_WHITESPACE)
    expect(total).toBe('a b c d '.length)
    for (let i = 0; i < total; i++) {
      const r = sectionOffsetToTextRange(doc, i, 1, NORMALIZED_WHITESPACE)
      expect(textRangeToSectionOffset(r, 0, NORMALIZED_WHITESPACE)).toEqual({ sectionIndex: 0, charOffset: i, length: 1 })
    }
    expect(sectionOffsetToTextRange(doc, 2, 1, NORMALIZED_WHITESPACE).toString()).toBe('b')
  })

  it('estrategias a medida con makeStrategy', () => {
    const noHeadings = makeStrategy({
      id: 'sin-titulos',
      acceptNode: (n) => !n.parentElement?.closest('h1'),
    })
    const doc = makeDoc(HTML)
    expect(textRangeToSectionOffset(rangeOf(doc, 'Hola'), 0, noHeadings).charOffset).toBe(3) // "\n  "
  })
})

describe('integración con la vista', () => {
  function fakeView(doc: Document, range: Range | null, index = 2) {
    const calls: unknown[] = []
    const view: LocatorView = {
      lastLocation: { range: range ?? undefined, section: { current: index } },
      renderer: {
        getContents: () => [{ index, doc }],
        goTo: async (t) => {
          calls.push(t.index)
          const anchor = t.anchor?.(doc)
          calls.push(anchor instanceof Range ? anchor.startOffset : anchor)
          if (anchor instanceof Range) calls.push((anchor.startContainer as Text).data)
        },
      },
      book: { sections: [{}, {}, { createDocument: async () => doc }] },
      getCFI: (i, r) => `cfi(${i},${r ? textRangeToSectionOffset(r, i).charOffset : '-'})`,
    }
    return { view, calls }
  }

  it('getCurrentLocator usa el inicio del rango visible', () => {
    const doc = makeDoc(HTML)
    const visible = rangeOf(doc, 'cruel')
    const { view } = fakeView(doc, visible)
    expect(getCurrentLocator(view, RAW_TEXT)).toEqual({
      sectionIndex: 2,
      charOffset: doc.body.textContent!.indexOf('cruel'),
    })
  })

  it('getCurrentLocator sin rango devuelve el inicio de la sección', () => {
    const doc = makeDoc(HTML)
    const { view } = fakeView(doc, null)
    expect(getCurrentLocator(view, RAW_TEXT)).toEqual({ sectionIndex: 2, charOffset: 0 })
  })

  it('goToSectionOffset construye el rango y navega', async () => {
    const doc = makeDoc(HTML)
    const { view, calls } = fakeView(doc, null)
    const off = doc.body.textContent!.indexOf('mundo') + 2
    await goToSectionOffset(view, 2, off, RAW_TEXT)
    expect(calls).toEqual([2, 2, 'mundo'])
  })

  it('sectionOffsetToCFI carga la sección y usa getCFI', async () => {
    const doc = makeDoc(HTML)
    const { view } = fakeView(doc, null)
    expect(await sectionOffsetToCFI(view, 2, 7, 4, RAW_TEXT)).toBe('cfi(2,7)')
    expect(await sectionOffsetToCFI(view, 0, 7, 4, RAW_TEXT)).toBe('cfi(0,-)')
  })
})
