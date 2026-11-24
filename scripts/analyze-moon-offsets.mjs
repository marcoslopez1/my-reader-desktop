// Diagnóstico: compara cómo cuenta caracteres Moon+ con varias estrategias, usando los subrayados
// de un .an como verdad (capítulo, offset y texto exacto). Solo imprime números, nunca texto del libro.
// Uso: node scripts/analyze-moon-offsets.mjs <libro.epub> <libro.an> [<libro.po>]
import { readFileSync } from 'node:fs'
import { unzlibSync, strFromU8 } from 'fflate'
import JSZip from 'jszip'
import { Window } from 'happy-dom'

const [epubPath, anPath, poPath] = process.argv.slice(2)
const zip = await JSZip.loadAsync(readFileSync(epubPath))
const win = new Window()
const parse = (xml, type) => new win.DOMParser().parseFromString(xml, type)

// container.xml y el OPF se leen con expresiones regulares: el parser XML de happy-dom no
// resuelve bien los selectores con espacios de nombres.
const attr = (tag, name) => new RegExp(`${name}\\s*=\\s*"([^"]*)"`).exec(tag)?.[1]
const containerXml = await zip.file('META-INF/container.xml').async('string')
const opfPath = attr(/<rootfile\b[^>]*>/.exec(containerXml)[0], 'full-path')
const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''
const opfXml = await zip.file(opfPath).async('string')
const manifest = new Map([...opfXml.matchAll(/<(?:\w+:)?item\b[^>]*>/g)].map((m) => [attr(m[0], 'id'), attr(m[0], 'href')]))
const spine = [...opfXml.matchAll(/<(?:\w+:)?itemref\b[^>]*>/g)].map((m) => base + decodeURIComponent(manifest.get(attr(m[0], 'idref'))))
const BLOCK = /^(p|div|h[1-6]|li|blockquote|pre|tr|section|article|header|footer|aside|figure|figcaption|dt|dd|table|ul|ol|hr)$/i

/** Estrategias candidatas para convertir el XHTML de un capítulo en texto. */
function strategies(doc) {
  const body = doc.querySelector('body') ?? doc.documentElement
  const raw = body.textContent ?? ''
  // Texto con salto de línea tras cada bloque y <br> (como un Html.fromHtml de Android).
  let blocks = ''
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) blocks += c.nodeValue.replace(/\s+/g, ' ')
      else if (c.nodeType === 1) {
        const tag = c.tagName.toLowerCase()
        if (tag === 'script' || tag === 'style') continue
        if (tag === 'br') { blocks += '\n'; continue }
        walk(c)
        if (BLOCK.test(tag) && !blocks.endsWith('\n')) blocks += '\n'
      }
    }
  }
  walk(body)
  return {
    raw,
    collapsed: raw.replace(/\s+/g, ' '),
    collapsedTrim: raw.replace(/\s+/g, ' ').trimStart(),
    noWhitespace: raw.replace(/\s+/g, ''),
    blocks,
    blocksTrimLines: blocks.split('\n').map((l) => l.trim()).join('\n'),
  }
}

const chapters = []
for (const href of spine) {
  const f = zip.file(href)
  chapters.push(f ? strategies(parse(await f.async('string'), 'text/html')) : null)
}
console.log(`spine: ${spine.length} secciones; longitudes raw:`, chapters.map((c) => c?.raw.length ?? -1).join(','))

// Registros del .an: cabecera, ajustes, '#', y bloques de 16 líneas separados por '#'.
const lines = strFromU8(unzlibSync(readFileSync(anPath))).split('\n')
console.log(`cabecera .an: ${lines[0]} · tamaño del epub: ${readFileSync(epubPath).length}`)
const records = []
let cur = null
for (const l of lines.slice(1)) {
  if (l === '#') { if (cur) records.push(cur); cur = [] } else if (cur) cur.push(l)
}
if (cur?.length) records.push(cur)

const tally = {}
const rows = []
for (const r of records) {
  const ch = Number(r[4]), sub = Number(r[5]), off = Number(r[6]), len = Number(r[7])
  const text = r[12].replaceAll('<BR>', '\n')
  const c = chapters[ch]
  const row = { ch, sub, off, len, textLen: text.length }
  for (const [name, s] of Object.entries(c ?? {})) {
    const norm = name === 'noWhitespace' ? text.replace(/\s+/g, '') : name.startsWith('collapsed') ? text.replace(/\s+/g, ' ') : text
    const exact = s.substr(off, norm.length) === norm
    // Posición real más cercana al offset (para ver el desfase)
    let best = -1, i = s.indexOf(norm)
    while (i !== -1) { if (best === -1 || Math.abs(i - off) < Math.abs(best - off)) best = i; i = s.indexOf(norm, i + 1) }
    row[name] = exact ? 'OK' : best === -1 ? 'no' : `${best - off}`
    if (exact) tally[name] = (tally[name] ?? 0) + 1
  }
  rows.push(row)
}
console.table(rows)

// ¿En qué sección y posición está realmente cada subrayado? (busca un prefijo de 25 caracteres)
const where = []
for (const r of records) {
  const off = Number(r[6])
  const probe = r[12].replaceAll('<BR>', '\n').slice(0, 25)
  const hits = []
  chapters.forEach((c, i) => {
    for (const name of ['raw', 'blocks']) {
      const s = c?.[name] ?? ''
      let k = s.indexOf(probe)
      while (k !== -1) { hits.push(`${name}@s${i}:${k}(Δ${k - off})`); k = s.indexOf(probe, k + 1) }
    }
  })
  where.push({ off, hits: hits.join(' ') || 'ninguno' })
}
console.table(where)

// Detalle del spine (solo atributos estructurales) y deriva por estrategia en la sección real.
console.log('spine:', [...opfXml.matchAll(/<(?:\w+:)?itemref\b[^>]*>/g)].map((m, i) => `${i}:${attr(m[0], 'linear') ?? 'yes'}:${chapters[i]?.raw.trim().length ?? -1}`).join(' '))
const SHIFT = Number(process.env.SHIFT ?? 2)
const extra = (c) => {
  const lines = c.blocks.split('\n').map((l) => l.trim())
  return {
    trimNoEmpty: lines.filter(Boolean).join('\n'),
    trimNoEmptyNoNl: lines.filter(Boolean).join(''),
    trimKeepEmpty: lines.join('\n'),
  }
}
const drift = []
for (const r of records) {
  const ch = Number(r[4]) + SHIFT, off = Number(r[6])
  const probe = r[12].replaceAll('<BR>', '\n').split('\n')[0].trim().slice(0, 25)
  const c = chapters[ch]
  const all = { ...c, ...extra(c) }
  const row = { off }
  for (const [name, s] of Object.entries(all)) {
    let best = null, k = s.indexOf(probe)
    while (k !== -1) { if (best === null || Math.abs(k - off) < Math.abs(best - off)) best = k; k = s.indexOf(probe, k + 1) }
    row[name] = best === null ? '-' : best - off
  }
  drift.push(row)
}
console.table(drift.slice(0, 8)); console.table(drift.slice(-4))

// Elementos no textuales de la sección real y su posición en el texto "blocksTrimLines".
if (process.env.ELEMS) {
  const sec = Number(process.env.ELEMS)
  const href = spine[sec]
  const doc = parse(await zip.file(href).async('string'), 'text/html')
  let text = ''
  const marks = []
  const tagCount = {}
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) text += c.nodeValue.replace(/\s+/g, ' ')
      else if (c.nodeType === 1) {
        const tag = c.tagName.toLowerCase()
        tagCount[tag] = (tagCount[tag] ?? 0) + 1
        if (['img', 'br', 'hr', 'svg', 'image', 'sup', 'sub', 'table'].includes(tag)) marks.push(`${tag}@${text.split('\n').map((l) => l.trim()).join('\n').length}`)
        if (tag === 'br') { text += '\n'; continue }
        walk(c)
        if (BLOCK.test(tag) && !text.endsWith('\n')) text += '\n'
      }
    }
  }
  walk(doc.querySelector('body'))
  console.log('etiquetas:', tagCount)
  console.log('marcas:', marks.join(' '))
}

// Hipótesis "moon": espacios colapsados, recorte solo en los bordes de bloque, <br> = '\n' sin recortar.
function moonText(doc) {
  const out = []
  let line = ''
  // Solo se recortan espacios (no los '\n' de <br>), y una línea con solo <br> también cuenta.
  const EMPTY = Number(process.env.EMPTY ?? 0)
  const flush = (block) => { const l = line.replace(/^ +| +$/g, ''); if (l) out.push(l); else if (block && EMPTY) out.push('\n'.repeat(EMPTY - 1)); line = '' }
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) line += c.nodeValue.replace(process.env.WS === 'ascii' ? /[ \t\n\r\f]+/g : /\s+/g, ' ')
      else if (c.nodeType === 1) {
        const tag = c.tagName.toLowerCase()
        if (tag === 'script' || tag === 'style') continue
        if (tag === 'br') { line += '\n'; continue }
        if (BLOCK.test(tag)) flush(false)
        walk(c)
        if (BLOCK.test(tag)) flush(true)
      }
    }
  }
  walk(doc.querySelector('body') ?? doc.documentElement)
  flush()
  return out.join('\n')
}
const moonSecs = []
for (const href of spine) { const f = zip.file(href); moonSecs.push(f ? moonText(parse(await f.async('string'), 'text/html')) : '') }
let ok = 0
const fails = []
for (const r of records) {
  const s = moonSecs[Number(r[4]) + SHIFT], off = Number(r[6]), text = r[12].replaceAll('<BR>', '\n')
  if (s.substr(off, text.length) === text) ok++
  else {
    let k = s.indexOf(text.slice(0, 25)), best = null
    while (k !== -1) { if (best === null || Math.abs(k - off) < Math.abs(best - off)) best = k; k = s.indexOf(text.slice(0, 25), k + 1) }
    fails.push(`${off}:Δ${best === null ? '?' : best - off}`)
  }
}
console.log(`moon: ${ok}/${records.length} exactos; fallos: ${fails.join(' ')}`)
console.log('longitudes moon por sección:', moonSecs.map((s) => s.length).join(','))

// Índice (NCX / nav) → secciones del spine.
const ncxHref = [...opfXml.matchAll(/<(?:\w+:)?item\b[^>]*>/g)].map((m) => m[0]).find((x) => /ncx/.test(attr(x, 'media-type') ?? ''))
if (ncxHref) {
  const ncx = await zip.file(base + attr(ncxHref, 'href')).async('string')
  const srcs = [...ncx.matchAll(/<content\b[^>]*src="([^"]*)"/g)].map((m) => base + decodeURIComponent(m[1].split('#')[0]))
  console.log('NCX → sección del spine:', srcs.map((s) => spine.indexOf(s)).join(','))
}

// Contexto de cada <br> en el HTML fuente: clases de caracteres (sin texto del libro) y etiquetas.
if (process.env.BRCTX) {
  const html = await zip.file(spine[Number(process.env.BRCTX)]).async('string')
  const body = html.slice(html.search(/<body/i))
  const cls = (s) => s.replace(/<[^>]+>/g, (m) => `<${m.replace(/^<\/?\s*(\w+).*$/s, (x, n) => (m[1] === '/' ? '/' : '') + n)}>`).replace(/[^\s<>/\w]/g, 'P').replace(/(?<=^|>)[^<]+/g, (x) => x.replace(/ /g, '_').replace(/\n/g, 'N').replace(/\t/g, 'T').replace(/[A-Za-zÀ-ÿ0-9]+/g, 'L'))
  for (const m of body.matchAll(/<br\b[^>]*>/gi)) {
    console.log('br:', cls(body.slice(Math.max(0, m.index - 40), m.index)), '[BR]', cls(body.slice(m.index + m[0].length, m.index + m[0].length + 40)))
  }
}

// Caracteres no alfabéticos (por código) en ventanas del texto "moon"; sin texto del libro.
if (process.env.WIN) {
  const s = moonSecs[Number(process.env.WINSEC ?? 5)]
  for (const w of process.env.WIN.split(',')) {
    const [a, b] = w.split('-').map(Number)
    const seg = s.slice(a, b)
    const c = {}
    for (const ch of seg) if (!/[\p{L}\p{N} ]/u.test(ch)) { const k = 'U+' + ch.codePointAt(0).toString(16).padStart(4, '0'); c[k] = (c[k] ?? 0) + 1 }
    console.log(`ventana ${w}:`, JSON.stringify(c))
  }
}

// Estructura (clases de caracteres) alrededor de una posición del texto "moon".
if (process.env.SHAPE) {
  const s = moonSecs[Number(process.env.WINSEC ?? 5)]
  for (const p of process.env.SHAPE.split(',').map(Number)) {
    const seg = s.slice(Math.max(0, p - 60), p + 60).replace(/[\p{L}\p{N}]+/gu, 'w').replace(/ /g, '_').replace(/\n/g, '¶')
    console.log(`forma @${p}:`, seg)
  }
}

// Posición exacta de cada <br> en el texto "moon" y su entorno inmediato (clases).
if (process.env.BRPOS) {
  const s = moonSecs[Number(process.env.BRPOS)]
  let k = -1
  const out = []
  // Las líneas de párrafo se unen con '\n'; un <br> produce '\n' seguido o precedido de algo dentro del mismo párrafo.
  // Se marca cada '\n' cuyo contexto (2 antes / 2 después) contiene un espacio o que no está entre dos párrafos normales.
  while ((k = s.indexOf('\n', k + 1)) !== -1) {
    const ctx = s.slice(Math.max(0, k - 2), k + 3).replace(/[\p{L}\p{N}]/gu, 'w').replace(/ /g, '_').replace(/\n/g, '¶')
    if (/_/.test(ctx)) out.push(`${k}:${ctx}`)
  }
  console.log('saltos con espacio cerca:', out.join('  '))
}

if (process.env.STARTS) {
  const rows = records.map((r) => {
    const s = moonSecs[Number(r[4]) + SHIFT], off = Number(r[6]), text = r[12].replaceAll('<BR>', '\n')
    const k = s.indexOf(text.slice(0, 25), off - 5)
    const cl = (x) => x.replace(/[\p{L}\p{N}]/gu, 'w').replace(/ /g, '_').replace(/\n/g, '¶')
    return { off, d: k - off, antes: cl(s.slice(k - 3, k)), inicio: cl(text.slice(0, 3)), finMoon: cl(s.slice(off + text.length - 2, off + text.length + 2)), saltosEnTexto: (text.match(/\n/g) ?? []).length }
  })
  console.table(rows)
}

if (process.env.EVENTS) {
  const doc = parse(await zip.file(spine[Number(process.env.EVENTS)]).async('string'), 'text/html')
  const out = []; let line = ''; let len = 0; const ev = []
  const flush = (tag) => { const l = line.replace(/^ +| +$/g, ''); if (l) { len += (out.length ? 1 : 0) + l.length; out.push(l) } else ev.push(`vacío<${tag}>@${len}`); line = '' }
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) line += c.nodeValue.replace(/\s+/g, ' ')
      else if (c.nodeType === 1) {
        const tag = c.tagName.toLowerCase()
        if (tag === 'br') { line += '\n'; ev.push(`br@${len + line.length}`); continue }
        if (BLOCK.test(tag)) flush('antes-' + tag)
        walk(c)
        if (BLOCK.test(tag)) flush(tag)
      }
    }
  }
  walk(doc.querySelector('body')); flush('fin')
  console.log('eventos:', ev.filter((e) => !e.startsWith('vacío<antes')).join(' '))
}

if (process.env.RAWBR) {
  const html = await zip.file(spine[Number(process.env.RAWBR)]).async('string')
  const mask = (s) => s.split(/(<[^>]*>)/).map((p) => p.startsWith('<') ? p.replace(/\s.*?(\/?)>$/s, '$1>').replace(/\s+/g, '') : p.replace(/[\p{L}\p{N}]+/gu, 'w').replace(/ /g, '_').replace(/\r?\n/g, '¶').replace(/ /g, '⍽')).join('')
  for (const m of html.matchAll(/<br\b[^>]*>|<p\b[^>]*>\s*<\/p>|&[a-z]+;/gi)) console.log('raw:', mask(html.slice(m.index - 50, m.index)), '‖', m[0].startsWith('&') ? m[0] : mask(m[0]), '‖', mask(html.slice(m.index + m[0].length, m.index + m[0].length + 50)))
}
console.log('aciertos exactos por estrategia:', tally, `de ${records.length}`)

if (poPath) {
  const po = readFileSync(poPath, 'utf8').trim()
  const m = /^(\d+)\*(\d+)@(\d+)#(\d+):([\d.]+)%$/.exec(po)
  if (m) {
    const [ch, sub, off, pct] = [Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])]
    console.log(`.po → capítulo ${ch}, sub ${sub}, offset ${off}, ${pct}%`)
    console.log('longitud del capítulo por estrategia:', Object.fromEntries(Object.entries(chapters[ch] ?? {}).map(([k, v]) => [k, v.length])))
    const total = chapters.reduce((a, c) => a + (c?.raw.length ?? 0), 0)
    const before = chapters.slice(0, ch).reduce((a, c) => a + (c?.raw.length ?? 0), 0)
    console.log(`% estimado con raw: ${(((before + off) / total) * 100).toFixed(1)}`)
  }
}
