// @vitest-environment happy-dom
/**
 * Compatibilidad del conteo de Moon+ con un libro REAL de `samples/` (privado, no se sube).
 * Se usan los subrayados del `.an` como verdad: capítulo, offset y texto exacto.
 * Las aserciones solo comparan números y booleanos: nunca se imprime texto del libro.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import JSZip from 'jszip'
import { buildChapterMap } from '../../../src/core/locator/chapters'
import { decodeMoonText, parseAn, parsePo } from '../../../src/core/moonplus'
import { buildMoonIndex } from '../../../src/renderer/src/reader/moonText'

const SAMPLES = resolve(import.meta.dirname, '../../../samples')
const files = existsSync(SAMPLES) ? readdirSync(SAMPLES) : []
// Solo EPUB: este test lee el libro sin foliate (los MOBI se comprueban en tests/e2e/compat-samples.spec.ts).
const epubName = files.find((f) => f.toLowerCase().endsWith('.epub'))
const anName = epubName && files.find((f) => f === `${epubName.toLowerCase()}.an`)
const poName = epubName && files.find((f) => f === `${epubName.toLowerCase()}.po`)

const attr = (tag: string, name: string) => new RegExp(`${name}\\s*=\\s*"([^"]*)"`).exec(tag)?.[1]

async function loadBook(path: string) {
  const zip = await JSZip.loadAsync(readFileSync(path))
  const container = await zip.file('META-INF/container.xml')!.async('string')
  const opfPath = attr(/<rootfile\b[^>]*>/.exec(container)![0], 'full-path')!
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''
  const opf = await zip.file(opfPath)!.async('string')
  const items = [...opf.matchAll(/<(?:\w+:)?item\b[^>]*>/g)].map((m) => m[0])
  const manifest = new Map(items.map((i) => [attr(i, 'id'), attr(i, 'href')]))
  const spine = [...opf.matchAll(/<(?:\w+:)?itemref\b[^>]*>/g)].map((m) => base + decodeURIComponent(manifest.get(attr(m[0], 'idref'))!))
  const ncxItem = items.find((i) => /ncx/.test(attr(i, 'media-type') ?? ''))
  const ncx = ncxItem ? await zip.file(base + attr(ncxItem, 'href'))!.async('string') : ''
  const tocEntries = [...ncx.matchAll(/<content\b[^>]*src="([^"]*)"/g)].map((m) => {
    const [file, frag] = m[1]!.split('#')
    return { section: spine.indexOf(base + decodeURIComponent(file!)), frag }
  })
  const tocSections = tocEntries.map((e) => e.section)
  /**
   * Texto Moon+ de una sección y offset del ancla `frag` (0 sin ancla). Se carga en el`n   * `document` global (ver moonText.test.ts).
   */
  const sectionText = async (i: number, frag?: string) => {
    const html = await zip.file(spine[i]!)!.async('string')
    const body = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? ''
    let anchorAt = 0
    const el = frag ? (document.body.innerHTML = body, document.getElementById(frag)) : null
    if (el) {
      el.parentNode!.insertBefore(document.createTextNode('QQANCLAQQ'), el)
      anchorAt = Math.max(0, buildMoonIndex(document.body).text.indexOf('QQANCLAQQ'))
    }
    document.body.innerHTML = body
    return { text: buildMoonIndex(document.body).text, anchorAt }
  }
  return { spine, tocSections, tocEntries, sectionText }
}

describe.skipIf(!epubName || !anName)('compatibilidad del locator con un libro real de samples/', () => {
  it('cada subrayado del .an cae en su capítulo y como mucho a 1 carácter (≥ 60 % exactos)', async () => {
    const book = await loadBook(join(SAMPLES, epubName!))
    const chapters = buildChapterMap(book.tocSections, book.spine.length)
    const an = parseAn(readFileSync(join(SAMPLES, anName!)))
    expect(an.records.length).toBeGreaterThan(0)

    let exact = 0
    const deltas: number[] = []
    const cache = new Map<string, { text: string; anchorAt: number }>()
    for (const r of an.records) {
      const hit = chapters.locate(r.chapter)
      expect(hit).not.toBeNull()
      const entry = hit!.entry == null ? undefined : book.tocEntries[hit!.entry]
      const key = `${hit!.section}#${entry?.frag ?? ''}`
      if (!cache.has(key)) cache.set(key, await book.sectionText(hit!.section, entry?.frag))
      const { text: s, anchorAt } = cache.get(key)!
      const text = decodeMoonText(r.text)
      const at = anchorAt + r.offset
      if (s.substr(at, text.length) === text) {
        exact++
        deltas.push(0)
        continue
      }
      // Desfase hasta la aparición más cercana del texto
      let best = Infinity
      for (let k = s.indexOf(text); k !== -1; k = s.indexOf(text, k + 1)) if (Math.abs(k - at) < Math.abs(best)) best = k - at
      deltas.push(best)
    }
    const maxDelta = Math.max(...deltas.map(Math.abs))
    expect(maxDelta).toBeLessThanOrEqual(1)
    expect(exact / an.records.length).toBeGreaterThanOrEqual(0.6)
  })

  it.skipIf(!poName)('la posición del .po apunta a una sección existente y dentro de su texto', async () => {
    const book = await loadBook(join(SAMPLES, epubName!))
    const chapters = buildChapterMap(book.tocSections, book.spine.length)
    const po = parsePo(readFileSync(join(SAMPLES, poName!), 'utf8'))
    const hit = chapters.locate(po.chapter)
    expect(hit).not.toBeNull()
    const entry = hit!.entry == null ? undefined : book.tocEntries[hit!.entry]
    const { text, anchorAt } = await book.sectionText(hit!.section, entry?.frag)
    expect(anchorAt + po.offset).toBeLessThanOrEqual(text.length)
  })
})
