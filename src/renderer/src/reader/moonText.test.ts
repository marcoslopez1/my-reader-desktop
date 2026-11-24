// @vitest-environment happy-dom
import { countAll, countToPoint, MOON_TEXT, sectionOffsetToTextRange } from './locator'
import { buildMoonIndex } from './moonText'

// Se usa el `document` global: en happy-dom los `Range` sobre documentos de `DOMParser` no
// funcionan (`toString()` vacío), cosa que en Chromium/Electron sí.
const doc = (body: string) => {
  document.body.innerHTML = body
  return document
}

describe('buildMoonIndex (conteo de Moon+)', () => {
  it('une los bloques con un salto y recorta sus bordes', () => {
    const d = doc('<p>  Hola   mundo  </p>\n\n  <p>Adiós</p>')
    expect(buildMoonIndex(d.body).text).toBe('Hola mundo\nAdiós')
  })

  it('<br> cuenta como salto y no se recorta, ni siquiera al principio del bloque', () => {
    const d = doc('<h1><br/><i>Uno</i> dos</h1><p>tres<br/>\ncuatro</p>')
    expect(buildMoonIndex(d.body).text).toBe('\nUno dos\ntres\n cuatro')
  })

  it('los bloques vacíos no cuentan', () => {
    const d = doc('<p>a</p><p> </p><p> </p><div><p>b</p></div>')
    expect(buildMoonIndex(d.body).text).toBe('a\nb')
  })

  it('el texto en línea (i, b, a) no rompe la línea', () => {
    const d = doc('<p>Era <i>una</i> <b>vez</b> <a href="#n">[1]</a>.</p>')
    expect(buildMoonIndex(d.body).text).toBe('Era una vez [1].')
  })

  it('ignora script y style', () => {
    const d = doc('<style>p{}</style><p>a<script>x()</script>b</p>')
    expect(buildMoonIndex(d.body).text).toBe('ab')
  })

  it('cuenta en unidades UTF-16 (emoji = 2)', () => {
    expect(buildMoonIndex(doc('<p>a😀b</p>').body).length).toBe(4)
  })
})

describe('locator con MOON_TEXT', () => {
  let d: Document
  let body: HTMLElement
  let idx: ReturnType<typeof buildMoonIndex>
  beforeEach(() => {
    d = doc('<p>  Primera línea</p>\n<p>Segunda <i>con</i> cursiva<br/>\ny salto</p>')
    body = d.body
    idx = buildMoonIndex(body)
  })

  it('countAll = longitud del texto Moon+', () => {
    expect(countAll(body, MOON_TEXT)).toBe(idx.text.length)
  })

  it('ida y vuelta offset → rango → offset para cada palabra', () => {
    for (const word of ['Primera', 'Segunda', 'con', 'cursiva', 'salto']) {
      const off = idx.text.indexOf(word)
      const r = sectionOffsetToTextRange(d, off, word.length, MOON_TEXT)
      expect(r.toString()).toBe(word)
      expect(countToPoint(body, r.startContainer, r.startOffset, MOON_TEXT)).toBe(off)
      expect(countToPoint(body, r.endContainer, r.endOffset, MOON_TEXT)).toBe(off + word.length)
    }
  })

  it('un rango que cruza bloques empieza y acaba en el texto correcto', () => {
    // (happy-dom no sabe hacer toString() de un rango entre nodos distintos: se miran los extremos)
    const off = idx.text.indexOf('línea')
    const len = 'línea\nSegunda'.length
    const r = sectionOffsetToTextRange(d, off, len, MOON_TEXT)
    expect(r.startContainer.textContent!.slice(r.startOffset)).toBe('línea')
    expect(r.endContainer.textContent!.slice(0, r.endOffset)).toBe('Segunda')
    expect(countToPoint(body, r.endContainer, r.endOffset, MOON_TEXT)).toBe(off + len)
  })

  it('un punto en un elemento cuenta desde el primer texto que le sigue', () => {
    const p2 = body.querySelectorAll('p')[1]!
    expect(countToPoint(body, p2, 0, MOON_TEXT)).toBe(idx.text.indexOf('Segunda'))
    expect(countToPoint(body, body, body.childNodes.length, MOON_TEXT)).toBe(idx.text.length)
  })

  it('un offset que cae en un salto se resuelve al texto siguiente', () => {
    const nl = idx.text.indexOf('\n')
    const r = sectionOffsetToTextRange(d, nl, 0, MOON_TEXT)
    expect(countToPoint(body, r.startContainer, r.startOffset, MOON_TEXT)).toBe(nl + 1)
  })
})
