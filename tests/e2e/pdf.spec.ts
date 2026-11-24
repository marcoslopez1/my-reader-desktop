import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp, makeUserDataDir, openFixture } from './helpers'

/** PDF mínimo de una página con texto, generado en el test (sin ficheros binarios en el repo). */
function makePdf(text: string): Buffer {
  const content = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

test('abre un PDF en la build de producción (worker de pdf.js incluido)', async () => {
  const dir = makeUserDataDir()
  const file = join(dir, 'prueba.pdf')
  writeFileSync(file, makePdf('Hola desde un PDF'))

  const app = await launchApp({ MYREADER_E2E_OPEN_FILE: file })
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await openFixture(page).catch(async (e) => {
    const shown = await page.getByRole('alert').allTextContents()
    throw new Error(`No abre el PDF. Alertas: ${shown.join(' | ')}. Errores: ${errors.join(' | ')}`, { cause: e })
  })
  await expect(page.getByTestId('reader')).toHaveAttribute('data-ready', 'true')
  expect(errors.filter((e) => /pdf|worker/i.test(e))).toEqual([])
  await app.close()
})
