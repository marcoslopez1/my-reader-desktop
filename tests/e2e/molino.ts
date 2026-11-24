/**
 * Libro sintético "El molino callado" para los tests e2e, con la misma forma que los libros
 * reales que fallaron: el spine tiene secciones que no están en el índice (portadilla, nota
 * previa), así que el "capítulo" de Moon+ no es el índice del spine.
 *
 * spine:  0 portada · 1 portadilla · 2 nota · 3 cap. I · 4 cap. II · 5 cap. III
 * índice: portada, cap. I, cap. II, cap. III  →  capítulo Moon+ 3 = sección 5 del spine
 */
import type { Page } from '@playwright/test'
import { strToU8, zlibSync } from 'fflate'
import JSZip from 'jszip'

export const PARRAFOS = Array.from(
  { length: 60 },
  (_, i) =>
    `Párrafo ${i + 1} del tercer capítulo: el camino seguía junto al río y nadie recordaba ya ` +
    `quién había plantado los chopos de la orilla, ni por qué el molino llevaba tanto tiempo callado.`,
)
export const OBJETIVO = 40 // párrafo donde "dejamos" de leer en el móvil

/** Offset Moon+ del principio del párrafo `i` (0-based) en el capítulo III. */
export const offsetDe = (i: number) => 'Capítulo III\n'.length + PARRAFOS.slice(0, i).reduce((n, p) => n + p.length + 1, 0)

const xhtml = (title: string, body: string) =>
  `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head>\n<body>\n${body}\n</body></html>`

export async function makeBook(toc: string[] = ['portada', 'cap1', 'cap2', 'cap3']): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  )
  const secs: [string, string, string][] = [
    ['portada', 'Portada', '<p>El molino callado</p>'],
    ['portadilla', 'Portadilla', '<p>Edición de prueba</p>'],
    ['nota', 'Nota', '<p>Nota previa que no aparece en el índice.</p>'],
    ['cap1', 'Capítulo I', '<h1>Capítulo I</h1><p>Primer capítulo, breve.</p>'],
    ['cap2', 'Capítulo II', '<h1>Capítulo II</h1><p>Segundo capítulo, también breve.</p>'],
    ['cap3', 'Capítulo III', `<h1>Capítulo III</h1>\n${PARRAFOS.map((p, i) => `  <p id="p${i + 1}">${p}</p>`).join('\n')}`],
  ]
  for (const [id, title, body] of secs) zip.file(`OEBPS/${id}.xhtml`, xhtml(title, body))
  zip.file(
    'OEBPS/toc.ncx',
    `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="molino"/></head><docTitle><text>El molino callado</text></docTitle><navMap>${toc
      .map((id, i) => `<navPoint id="n${i}" playOrder="${i + 1}"><navLabel><text>${id}</text></navLabel><content src="${id.includes('#') ? id : `${id}.xhtml`}"/></navPoint>`)
      .join('')}</navMap></ncx>`,
  )
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">molino</dc:identifier><dc:title>El molino callado</dc:title><dc:creator>Autora de Prueba</dc:creator><dc:language>es</dc:language></metadata><manifest>${secs
      .map(([id]) => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`)
      .join('')}<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest><spine toc="ncx">${secs
      .map(([id]) => `<itemref idref="${id}"/>`)
      .join('')}</spine></package>`,
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

/** `.an` inventado; por defecto, subrayados del capítulo III (capítulo Moon+ 3). */
export function anFile(
  records: { off: number; text: string; note?: string; chapter?: number; color?: number; createdAt?: number }[],
  title = 'El molino callado',
) {
  const lines = ['0', 'indent:false', 'trim:false']
  records.forEach((r, i) => {
    lines.push('#', String(500 + i), title, '/sdcard/x.epub', '/sdcard/x.epub', String(r.chapter ?? 3), '0', String(r.off), String(r.text.length),
      String(r.color ?? -28160), String(r.createdAt ?? 1_700_000_000_000 + i), '', r.note ?? '', r.text, '0', '0', '0')
  })
  return Buffer.from(zlibSync(strToU8(lines.join('\n') + '\n')))
}

/** ¿Está el offset `absoluto` dentro de la página visible? */
export async function visibleContains(page: Page, absoluto: number) {
  const reader = page.getByTestId('reader')
  const start = Number(await reader.getAttribute('data-start'))
  const end = Number(await reader.getAttribute('data-end'))
  return start <= absoluto && absoluto <= end
}
