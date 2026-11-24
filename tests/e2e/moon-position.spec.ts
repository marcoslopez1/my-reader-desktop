import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { bookFrame, launchApp, makeUserDataDir } from './helpers'
import { anFile, makeBook, OBJETIVO, PARRAFOS, visibleContains } from './molino'

test('abre el libro en la posición que dejó Moon+ (capítulo según el índice, offset de Moon+)', async () => {
  // Offset Moon+ del párrafo objetivo en el capítulo III: "Capítulo III\n" + párrafos unidos por "\n".
  const offset = 'Capítulo III\n'.length + PARRAFOS.slice(0, OBJETIVO).reduce((n, p) => n + p.length + 1, 0)

  const seed = makeUserDataDir()
  const books = join(seed, 'Apps', 'Books')
  mkdirSync(join(books, '.Moon+', 'Cache'), { recursive: true })
  writeFileSync(join(books, 'El molino callado.epub'), await makeBook())
  writeFileSync(join(books, '.Moon+', 'Cache', 'el molino callado.epub.po'), `1700000000002*3@0#${offset}:71.3%`)

  const app = await launchApp({ MYREADER_FAKE_DROPBOX: seed })
  const page = await app.firstWindow()
  await page.getByTestId('book-card').filter({ hasText: /molino/i }).getByRole('button').first().click()
  const reader = page.getByTestId('reader')
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })

  await expect(page.getByTestId('remote-position-notice')).toBeVisible()
  await expect(page.getByTestId('remote-position-notice')).toContainText('71.3')
  // Sección 5 del spine (no la 3, que es lo que pasaba antes).
  await expect(reader).toHaveAttribute('data-section', '5')
  // La página visible contiene el offset de Moon+.
  await expect
    .poll(async () => {
      const start = Number(await reader.getAttribute('data-start'))
      const end = Number(await reader.getAttribute('data-end'))
      return start <= offset && offset <= end
    })
    .toBe(true)
  // Y el texto del párrafo objetivo está en la sección mostrada.
  const frame = await bookFrame(page)
  expect(await frame.evaluate((t) => document.body.textContent?.includes(t), `Párrafo ${OBJETIVO + 1} del`)).toBe(true)

  await app.close()
})

test('capítulo de Moon+ = entrada del índice con ancla: el offset cuenta desde el ancla', async () => {
  // Índice con una segunda entrada dentro del capítulo III, anclada en el párrafo 31
  // (como en los MOBI, con muchas entradas por fichero). Capítulo Moon+ 4 = esa entrada.
  const ANCLA = 30 // índice 0-based del párrafo con id="p31"
  const desdeAncla = PARRAFOS.slice(ANCLA, OBJETIVO).reduce((n, p) => n + p.length + 1, 0)
  const absoluto = 'Capítulo III\n'.length + PARRAFOS.slice(0, OBJETIVO).reduce((n, p) => n + p.length + 1, 0)

  const seed = makeUserDataDir()
  const books = join(seed, 'Apps', 'Books')
  mkdirSync(join(books, '.Moon+', 'Cache'), { recursive: true })
  writeFileSync(join(books, 'El molino callado.epub'), await makeBook(['portada', 'cap1', 'cap2', 'cap3', 'cap3.xhtml#p31']))
  writeFileSync(join(books, '.Moon+', 'Cache', 'el molino callado.epub.po'), `1700000000002*4@0#${desdeAncla}:71.3%`)

  const app = await launchApp({ MYREADER_FAKE_DROPBOX: seed })
  const page = await app.firstWindow()
  await page.getByTestId('book-card').filter({ hasText: /molino/i }).getByRole('button').first().click()
  const reader = page.getByTestId('reader')
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  await expect(page.getByTestId('remote-position-notice')).toBeVisible()
  await expect(reader).toHaveAttribute('data-section', '5')
  await expect
    .poll(async () => {
      const start = Number(await reader.getAttribute('data-start'))
      const end = Number(await reader.getAttribute('data-end'))
      return start <= absoluto && absoluto <= end
    })
    .toBe(true)
  await app.close()
})
for (const lugar of ['junto al libro', 'en .Moon+/Cache']) {
  test(`"Abrir fichero local…" usa el .po ${lugar}`, async () => {
    const offset = 'Capítulo III\n'.length + PARRAFOS.slice(0, OBJETIVO).reduce((n, p) => n + p.length + 1, 0)
    const dir = makeUserDataDir()
    const libro = join(dir, 'El molino callado.epub')
    writeFileSync(libro, await makeBook())
    const poDir = lugar === 'junto al libro' ? dir : join(dir, '.Moon+', 'Cache')
    mkdirSync(poDir, { recursive: true })
    writeFileSync(join(poDir, 'el molino callado.epub.po'), `1700000000002*3@0#${offset}:71.3%`)

    const app = await launchApp({ MYREADER_E2E_OPEN_FILE: libro })
    const page = await app.firstWindow()
    await page.getByTestId('btn-open-local').click()
    await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
    await expect(page.getByTestId('remote-position-notice')).toHaveAttribute('data-mode', 'jumped')
    await expect(page.getByTestId('remote-position-detail')).toContainText('junto al fichero')
    await expect(page.getByTestId('reader')).toHaveAttribute('data-section', '5')
    await expect.poll(() => visibleContains(page, offset)).toBe(true)
    await app.close()
  })
}

test('si la posición del PC es más reciente, se queda en ella y ofrece ir a la de Moon+', async () => {
  const offset = 'Capítulo III\n'.length + PARRAFOS.slice(0, OBJETIVO).reduce((n, p) => n + p.length + 1, 0)
  const dir = makeUserDataDir()
  const libro = join(dir, 'El molino callado.epub')
  writeFileSync(libro, await makeBook())
  const po = join(dir, 'el molino callado.epub.po')
  writeFileSync(po, `1700000000002*3@0#${offset}:71.3%`)
  const ayer = new Date(Date.now() - 86_400_000)
  utimesSync(po, ayer, ayer)
  const userDataDir = makeUserDataDir()

  // 1) Primera vez: salta a Moon+; luego se va al principio del libro (posición del PC, más nueva).
  let app = await launchApp({ MYREADER_E2E_OPEN_FILE: libro }, { userDataDir })
  let page = await app.firstWindow()
  await page.getByTestId('btn-open-local').click()
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  await expect(page.getByTestId('remote-position-notice')).toHaveAttribute('data-mode', 'jumped')
  await page.keyboard.press('Home')
  await expect(page.getByTestId('reader')).toHaveAttribute('data-section', '0')
  await page.waitForTimeout(800)
  await app.close()

  // 2) Reabrir el fichero: se queda en el principio y ofrece la posición de Moon+.
  app = await launchApp({ MYREADER_E2E_OPEN_FILE: libro }, { userDataDir })
  page = await app.firstWindow()
  const reader = page.getByTestId('reader')
  await page.locator('[data-testid="reader"], [data-testid="btn-open-local"]').first().waitFor()
  await page.waitForTimeout(1500)
  if (!(await reader.count())) await page.getByTestId('btn-open-local').click()
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  await expect(page.getByTestId('remote-position-notice')).toHaveAttribute('data-mode', 'offer')
  await expect(reader).toHaveAttribute('data-section', '0')
  await page.getByTestId('btn-go-moon-position').click()
  await expect(reader).toHaveAttribute('data-section', '5')
  await expect.poll(() => visibleContains(page, offset)).toBe(true)
  await app.close()
})
test('muestra los subrayados del .an de Moon+ (solo lectura), aunque el offset no sea exacto', async () => {
  const base = 'Capítulo III\n'.length
  const offsetDe = (i: number) => base + PARRAFOS.slice(0, i).reduce((n, p) => n + p.length + 1, 0)
  const frase = (i: number) => PARRAFOS[i]!.slice(0, 60)
  const dir = makeUserDataDir()
  const libro = join(dir, 'El molino callado.epub')
  writeFileSync(libro, await makeBook())
  writeFileSync(
    join(dir, 'el molino callado.epub.an'),
    anFile([
      { off: offsetDe(5), text: frase(5) }, // offset exacto
      { off: offsetDe(12) + 6, text: frase(12), note: 'Una nota del móvil' }, // desplazado 6 caracteres
    ]),
  )

  const app = await launchApp({ MYREADER_E2E_OPEN_FILE: libro })
  const page = await app.firstWindow()
  await page.getByTestId('btn-open-local').click()
  const reader = page.getByTestId('reader')
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  await expect(reader).toHaveAttribute('data-moon-highlights', '2')
  await expect(reader).toHaveAttribute('data-moon-unanchored', '0')

  // En el panel, marcados como Moon+, sin acciones de editar/borrar, con la nota.
  await page.keyboard.press('a')
  const items = page.locator('[data-testid="annotation-item"][data-source="moon"]')
  await expect(items).toHaveCount(2)
  await expect(items.nth(1)).toContainText('Una nota del móvil')
  await expect(items.first().getByText('Borrar')).toHaveCount(0)

  // Saltar a uno lo muestra en su sección y el texto está en la página visible.
  await items.nth(1).getByRole('button').first().click()
  await expect(reader).toHaveAttribute('data-section', '5')
  await expect.poll(() => visibleContains(page, offsetDe(12))).toBe(true)
  // Captura opcional para revisar a ojo cómo se dibujan (MYREADER_SHOT=ruta.png).
  if (process.env.MYREADER_SHOT) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(600)
    await page.screenshot({ path: process.env.MYREADER_SHOT })
  }
  await app.close()
})