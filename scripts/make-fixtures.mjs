#!/usr/bin/env node
/**
 * Genera los EPUB de prueba en `fixtures/books/` (`npm run fixtures`).
 *
 * Todos los textos están escritos para este proyecto (no hay texto con copyright).
 * La salida es determinista: mismas fechas y mismo orden de ficheros en cada ejecución,
 * para que regenerar no ensucie el diff.
 *
 * Libros:
 *  - capitulos.epub       5 capítulos con índice anidado (partes, capítulos y una subsección)
 *  - capitulo-largo.epub  un único capítulo muy largo (fuerza muchas páginas)
 *  - imagenes-css.epub    hoja de estilos, imagen SVG, imagen PNG y portada
 *  - unicode-rtl.epub     acentos, emoji, CJK, árabe y hebreo (dir="rtl")
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'
import JSZip from 'jszip'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(ROOT, 'fixtures/books')
const DATE = new Date('2024-01-01T00:00:00Z')

const esc = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const xhtml = ({ title, body, lang = 'es', css = [], dir }) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}"${dir ? ` dir="${dir}"` : ''}>
<head>
<meta charset="UTF-8"/>
<title>${esc(title)}</title>
${css.map((href) => `<link rel="stylesheet" type="text/css" href="${href}"/>`).join('\n')}
</head>
<body>
${body}
</body>
</html>
`

/**
 * @typedef {{ id: string, href: string, title: string, body: string, css?: string[], dir?: string, lang?: string }} Chapter
 * @typedef {{ label: string, href: string, children?: TocEntry[] }} TocEntry
 * @typedef {{ href: string, data: string | Uint8Array, type: string, id: string, properties?: string }} Resource
 */

const navList = (entries) =>
  `<ol>\n${entries
    .map(
      (e) =>
        `<li><a href="${e.href}">${esc(e.label)}</a>${e.children?.length ? '\n' + navList(e.children) : ''}</li>`,
    )
    .join('\n')}\n</ol>`

/**
 * @param {{ file: string, id: string, title: string, author: string, lang?: string,
 *   chapters: Chapter[], toc: TocEntry[], resources?: Resource[], cover?: string, dir?: string }} book
 */
async function makeEpub(book) {
  const lang = book.lang ?? 'es'
  const zip = new JSZip()
  const opts = { date: DATE }
  // `mimetype` tiene que ir primero y sin comprimir.
  zip.file('mimetype', 'application/epub+zip', { ...opts, compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`,
    opts,
  )
  const nav = xhtml({
    title: 'Índice',
    lang,
    body: `<nav epub:type="toc" id="toc">\n<h1>Índice</h1>\n${navList(book.toc)}\n</nav>`,
  })
  zip.file('OEBPS/nav.xhtml', nav, opts)
  for (const ch of book.chapters) {
    zip.file(
      `OEBPS/${ch.href}`,
      xhtml({ title: ch.title, body: ch.body, css: ch.css, dir: ch.dir, lang: ch.lang ?? lang }),
      opts,
    )
  }
  for (const r of book.resources ?? []) zip.file(`OEBPS/${r.href}`, r.data, opts)

  const manifest = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    ...book.chapters.map(
      (c) => `<item id="${c.id}" href="${c.href}" media-type="application/xhtml+xml"/>`,
    ),
    ...(book.resources ?? []).map(
      (r) =>
        `<item id="${r.id}" href="${r.href}" media-type="${r.type}"${r.properties ? ` properties="${r.properties}"` : ''}/>`,
    ),
  ]
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${lang}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:${book.id}</dc:identifier>
    <dc:title>${esc(book.title)}</dc:title>
    <dc:creator>${esc(book.author)}</dc:creator>
    <dc:language>${lang}</dc:language>
    <meta property="dcterms:modified">2024-01-01T00:00:00Z</meta>${book.cover ? `\n    <meta name="cover" content="${book.cover}"/>` : ''}
  </metadata>
  <manifest>
    ${manifest.join('\n    ')}
  </manifest>
  <spine${book.dir ? ` page-progression-direction="${book.dir}"` : ''}>
    ${book.chapters.map((c) => `<itemref idref="${c.id}"/>`).join('\n    ')}
  </spine>
</package>
`
  zip.file('OEBPS/content.opf', opf, opts)
  const data = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  })
  await writeFile(resolve(OUT, book.file), data)
  console.log(`  ${book.file} (${data.length} bytes)`)
}

// ─── Generador de texto inventado (determinista) ───────────────────────────────────────────

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}
const SUJETOS = [
  'La cartógrafa', 'El relojero', 'Una vecina del puerto', 'El viejo farero', 'La niña de las trenzas',
  'Un gato sin dueño', 'La maestra del pueblo', 'El cartero', 'Un viajero cansado', 'La panadera',
]
const VERBOS = [
  'observaba', 'dibujaba', 'recordaba', 'contaba', 'buscaba', 'guardaba', 'perseguía', 'imaginaba',
]
const OBJETOS = [
  'las nubes sobre el tejado', 'un mapa de caminos olvidados', 'las campanas de la torre',
  'el rumor lejano del río', 'una carta sin remitente', 'los barcos de papel',
  'la sombra de los almendros', 'el humo de las chimeneas', 'un reloj de bolsillo',
]
const COMPLEMENTOS = [
  'mientras caía la tarde', 'antes de que llegara el invierno', 'sin decir una palabra',
  'con paciencia infinita', 'al otro lado de la plaza', 'cada martes por la mañana',
  'como quien espera un milagro pequeño', 'entre risas y silencios',
]
function sentence(r) {
  const pick = (a) => a[Math.floor(r() * a.length)]
  return `${pick(SUJETOS)} ${pick(VERBOS)} ${pick(OBJETOS)} ${pick(COMPLEMENTOS)}.`
}
function paragraph(r, n = 4) {
  return Array.from({ length: n }, () => sentence(r)).join(' ')
}

// ─── Libro 1: cinco capítulos con índice anidado ─────────────────────────────────────────────

const CAPITULOS = [
  {
    title: 'Capítulo 1. La llegada',
    paras: [
      'Era la primera vez que Inés llegaba a Valdeolmos, un pueblo pequeño rodeado de colinas suaves. Traía una maleta de cartón y un cuaderno lleno de preguntas.',
      'En la estación la esperaba su tía Remedios, que sostenía un paraguas aunque no llovía. Dijo que en aquel valle el tiempo cambiaba de opinión sin avisar.',
      'Caminaron juntas por la calle mayor. Las casas tenían balcones de hierro y macetas con geranios rojos que parecían encendidos por dentro.',
    ],
  },
  {
    title: 'Capítulo 2. El mercado',
    paras: [
      'Los sábados el mercado ocupaba toda la plaza. Había puestos de quesos, de cestas de mimbre y de herramientas que nadie sabía para qué servían.',
      'Inés compró un lápiz azul a un vendedor que hablaba con los pájaros. El hombre le aseguró que el lápiz solo escribía verdades.',
      'Al volver a casa probó a escribir una mentira pequeña. La punta se partió en dos y la tía Remedios se echó a reír.',
    ],
  },
  {
    title: 'Capítulo 3. El huerto',
    paras: [
      'Detrás de la casa había un huerto con una zarzamora enorme que daba frutos incluso en otoño. Nadie recordaba quién la había plantado.',
      'Inés pasó la tarde recogiendo moras en un cuenco de barro. Se manchó las manos de un color violeta que tardó días en desaparecer.',
      'Por la noche soñó que la zarzamora crecía hasta tocar la luna y que desde lo alto se veía el mar, aunque el mar estaba muy lejos.',
    ],
  },
  {
    title: 'Capítulo 4. La tormenta',
    paras: [
      'Una tarde de julio el cielo se volvió de color pizarra. Los perros se escondieron bajo las mesas y las golondrinas volaron bajo.',
      'La tormenta duró tres horas. Inés contaba los segundos entre el relámpago y el trueno para saber a qué distancia estaba.',
    ],
    sub: {
      id: 'despues',
      title: 'Después de la lluvia',
      paras: [
        'Cuando por fin escampó, el pueblo olía a tierra mojada y a pan recién hecho. Los charcos reflejaban un cielo limpio y brillante.',
        'Encontraron el paraguas de la tía Remedios colgado de la veleta de la iglesia. Nadie supo explicar cómo había llegado hasta allí.',
      ],
    },
  },
  {
    title: 'Capítulo 5. La despedida',
    paras: [
      'El verano terminó más deprisa de lo que Inés esperaba. Guardó en la maleta el lápiz azul, un frasco de moras y una piedra con forma de corazón.',
      'En la estación la tía Remedios volvió a abrir el paraguas. Esta vez sí llovía, una lluvia fina que parecía despedirse también.',
      'Desde la ventanilla del tren, Inés vio cómo el pueblo se hacía pequeño entre las colinas. Prometió volver el verano siguiente.',
    ],
  },
]

function libroCapitulos() {
  const chapters = CAPITULOS.map((c, i) => {
    let body = `<section epub:type="chapter">\n<h1>${esc(c.title)}</h1>\n${c.paras.map((p) => `<p>${esc(p)}</p>`).join('\n')}`
    if (c.sub) {
      body += `\n<h2 id="${c.sub.id}">${esc(c.sub.title)}</h2>\n${c.sub.paras.map((p) => `<p>${esc(p)}</p>`).join('\n')}`
    }
    body += '\n</section>'
    return { id: `cap${i + 1}`, href: `cap${i + 1}.xhtml`, title: c.title, body }
  })
  const toc = [
    {
      label: 'Primera parte',
      href: 'cap1.xhtml',
      children: [
        { label: CAPITULOS[0].title, href: 'cap1.xhtml' },
        { label: CAPITULOS[1].title, href: 'cap2.xhtml' },
      ],
    },
    {
      label: 'Segunda parte',
      href: 'cap3.xhtml',
      children: [
        { label: CAPITULOS[2].title, href: 'cap3.xhtml' },
        {
          label: CAPITULOS[3].title,
          href: 'cap4.xhtml',
          children: [{ label: 'Después de la lluvia', href: 'cap4.xhtml#despues' }],
        },
      ],
    },
    { label: CAPITULOS[4].title, href: 'cap5.xhtml' },
  ]
  return makeEpub({
    file: 'capitulos.epub',
    id: '3f1c7a52-0d1e-4c55-9a1e-000000000001',
    title: 'Un verano en Valdeolmos',
    author: 'Autora de Prueba',
    chapters,
    toc,
  })
}

// ─── Libro 2: un capítulo muy largo ─────────────────────────────────────────────────────────

function libroLargo() {
  const r = rng(42)
  const paras = []
  for (let i = 1; i <= 400; i++) {
    paras.push(`<p><b>${i}.</b> ${esc(paragraph(r, 4))}</p>`)
  }
  const body = `<h1>Crónica interminable</h1>\n<p>Este capítulo es deliberadamente largo para probar la paginación.</p>\n${paras.join('\n')}\n<p id="fin">Fin de la crónica interminable.</p>`
  return makeEpub({
    file: 'capitulo-largo.epub',
    id: '3f1c7a52-0d1e-4c55-9a1e-000000000002',
    title: 'Crónica interminable',
    author: 'Autor de Prueba',
    chapters: [
      { id: 'largo', href: 'largo.xhtml', title: 'Crónica interminable', body },
      {
        id: 'epilogo',
        href: 'epilogo.xhtml',
        title: 'Epílogo',
        body: '<h1>Epílogo</h1>\n<p>Después de tantas páginas, el narrador por fin descansó.</p>',
      },
    ],
    toc: [
      { label: 'Crónica interminable', href: 'largo.xhtml' },
      { label: 'Epílogo', href: 'epilogo.xhtml' },
    ],
  })
}

// ─── Libro 3: imágenes y CSS ────────────────────────────────────────────────────────────────

// PNG de 2×2 píxeles (rojo, verde, azul, blanco) codificado aquí mismo.
function png2x2() {
  const rows = [
    [255, 0, 0, 0, 255, 0],
    [0, 0, 255, 255, 255, 255],
  ]
  const raw = Buffer.from(rows.flatMap((r) => [0, ...r]))
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(td) >>> 0)
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(2, 0)
  ihdr.writeUInt32BE(2, 4)
  ihdr[8] = 8 // bits por canal
  ihdr[9] = 2 // RGB
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}
const PNG_2X2 = png2x2()

const SVG_ARBOL = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
  <rect width="200" height="200" fill="#e8f4ff"/>
  <rect x="90" y="120" width="20" height="60" fill="#8b5a2b"/>
  <circle cx="100" cy="90" r="50" fill="#3c9a4b"/>
  <circle cx="70" cy="40" r="15" fill="#ffd54f"/>
</svg>
`
const SVG_PORTADA = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">
  <rect width="300" height="450" fill="#2f4f6f"/>
  <text x="150" y="200" font-family="serif" font-size="32" fill="#fff" text-anchor="middle">Jardines</text>
  <text x="150" y="240" font-family="serif" font-size="20" fill="#cde" text-anchor="middle">de papel</text>
</svg>
`

const CSS = `body { font-family: serif; }
h1.titulo { color: #2f4f6f; border-bottom: 2px solid #2f4f6f; }
p.destacado { font-style: italic; background: #fff6d5; padding: 0.5em; }
.figura { text-align: center; margin: 1em 0; }
.figura img { max-width: 60%; }
.pie { font-size: 0.85em; color: #666; }
`

function libroImagenes() {
  const css = ['estilos.css']
  return makeEpub({
    file: 'imagenes-css.epub',
    id: '3f1c7a52-0d1e-4c55-9a1e-000000000003',
    title: 'Jardines de papel',
    author: 'Ilustradora de Prueba',
    cover: 'portada',
    chapters: [
      {
        id: 'c1',
        href: 'jardin.xhtml',
        title: 'El jardín',
        css,
        body: `<h1 class="titulo">El jardín</h1>
<p class="destacado">Este párrafo tiene un estilo propio definido en la hoja de estilos del libro.</p>
<div class="figura"><img src="arbol.svg" alt="Un árbol dibujado con formas simples"/>
<p class="pie">Figura 1. Un árbol bajo el sol.</p></div>
<p>El jardinero plantó semillas de colores que nadie había visto antes. Cada mañana regaba las macetas con agua de lluvia guardada en un barril.</p>`,
      },
      {
        id: 'c2',
        href: 'pixeles.xhtml',
        title: 'Píxeles',
        css,
        body: `<h1 class="titulo">Píxeles</h1>
<div class="figura"><img src="pixeles.png" alt="Cuatro píxeles de colores" style="width:64px;height:64px;image-rendering:pixelated"/>
<p class="pie">Figura 2. Cuatro píxeles muy grandes.</p></div>
<p>Una imagen diminuta, ampliada, se convierte en un mosaico de cuadrados.</p>`,
      },
    ],
    toc: [
      { label: 'El jardín', href: 'jardin.xhtml' },
      { label: 'Píxeles', href: 'pixeles.xhtml' },
    ],
    resources: [
      { id: 'css', href: 'estilos.css', type: 'text/css', data: CSS },
      { id: 'arbol', href: 'arbol.svg', type: 'image/svg+xml', data: SVG_ARBOL },
      { id: 'pixeles', href: 'pixeles.png', type: 'image/png', data: PNG_2X2 },
      {
        id: 'portada',
        href: 'portada.svg',
        type: 'image/svg+xml',
        data: SVG_PORTADA,
        properties: 'cover-image',
      },
    ],
  })
}

// ─── Libro 4: unicode y RTL ─────────────────────────────────────────────────────────────────

function libroUnicode() {
  return makeEpub({
    file: 'unicode-rtl.epub',
    id: '3f1c7a52-0d1e-4c55-9a1e-000000000004',
    title: 'Señales del mundo',
    author: 'Políglota de Prueba',
    chapters: [
      {
        id: 'u1',
        href: 'mezcla.xhtml',
        title: 'Mezcla de alfabetos',
        body: `<h1>Mezcla de alfabetos</h1>
<p>Acentos y eñes: año, pingüino, corazón, ÁÉÍÓÚ, ¿qué tal?, ¡olé!</p>
<p>Emoji: el sol ☀️, una estrella ⭐, una familia 👨‍👩‍👧 y una bandera 🏳️‍🌈.</p>
<p>Combinados: é (e + acento combinante) y ñ (n + virgulilla).</p>
<p lang="ja">日本語の文章：こんにちは、世界。</p>
<p lang="zh">中文句子：你好，世界。</p>
<p lang="ar" dir="rtl">مرحبا بالعالم، هذه جملة قصيرة للاختبار.</p>
<p lang="he" dir="rtl">שלום עולם, זה משפט קצר לבדיקה.</p>
<p>Texto bidireccional: la palabra <span dir="rtl" lang="ar">كتاب</span> significa libro.</p>`,
      },
      {
        id: 'u2',
        href: 'arabe.xhtml',
        title: 'Capítulo en árabe',
        lang: 'ar',
        dir: 'rtl',
        body: `<h1>فصل تجريبي</h1>
<p>هذا نص تجريبي مكتوب لاختبار الاتجاه من اليمين إلى اليسار.</p>
<p>كل فقرة هنا قصيرة وبسيطة.</p>`,
      },
    ],
    toc: [
      { label: 'Mezcla de alfabetos', href: 'mezcla.xhtml' },
      { label: 'Capítulo en árabe', href: 'arabe.xhtml' },
    ],
  })
}

await mkdir(OUT, { recursive: true })
console.log(`Generando EPUB en ${OUT}`)
await libroCapitulos()
await libroLargo()
await libroImagenes()
await libroUnicode()
