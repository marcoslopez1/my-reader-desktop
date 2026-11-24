import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp, makeUserDataDir } from './helpers'
import { anFile, makeBook, offsetDe, PARRAFOS, visibleContains } from './molino'

/** Dropbox simulado: "El molino callado" con 3 subrayados de Moon+ y el .an de un libro que no está. */
async function seed() {
  const dir = makeUserDataDir()
  const books = join(dir, 'Apps', 'Books')
  const cache = join(books, '.Moon+', 'Cache')
  mkdirSync(cache, { recursive: true })
  writeFileSync(join(books, 'El molino callado.epub'), await makeBook())
  writeFileSync(
    join(cache, 'el molino callado.epub.an'),
    anFile([
      { off: offsetDe(5), text: PARRAFOS[5]!.slice(0, 50), createdAt: Date.parse('2026-11-01T10:00:00Z') },
      { off: offsetDe(12) + 3, text: PARRAFOS[12]!.slice(0, 70), note: 'Volver a leer esto', color: -16711936, createdAt: Date.parse('2026-11-10T10:00:00Z') },
      { off: offsetDe(30), text: PARRAFOS[30]!.slice(10, 80), createdAt: Date.parse('2026-11-05T10:00:00Z') },
    ]),
  )
  writeFileSync(
    join(cache, 'libro ausente.epub.an'),
    anFile([{ off: 0, chapter: 0, text: 'Una cita de un libro que ya no está en la biblioteca', createdAt: Date.parse('2025-01-01T10:00:00Z') }], 'Un libro ausente'),
  )
  return dir
}

test('pestaña Subrayados: libros, citas, búsqueda y "Ir al texto"', async () => {
  test.setTimeout(90_000)
  const app = await launchApp({ MYREADER_FAKE_DROPBOX: await seed() })
  const page = await app.firstWindow()

  if (process.env.MYREADER_SHOT_LIB) {
    await page.getByTestId('book-card').first().waitFor()
    await page.screenshot({ path: process.env.MYREADER_SHOT_LIB })
  }
  await page.getByTestId('tab-subrayados').click()
  await expect(page.getByTestId('tab-subrayados')).toHaveAttribute('aria-selected', 'true')
  const books = page.getByTestId('hl-book')
  await expect(books).toHaveCount(2)
  // El más reciente primero; el ausente, con el título que guarda Moon+.
  await expect(books.first()).toContainText('El molino callado')
  await expect(books.nth(1)).toContainText('Un libro ausente')

  await expect(page.getByTestId('hl-detail-title')).toHaveText('El molino callado')
  const quotes = page.getByTestId('quote')
  await expect(quotes).toHaveCount(3)
  await expect(page.getByTestId('quote-note')).toContainText('Volver a leer esto')
  // Orden del libro: párrafos 6, 13 y 31.
  await expect(quotes.first()).toContainText('Párrafo 6 del')
  await expect(quotes.nth(1)).toContainText('Párrafo 13 del')

  // Búsqueda en notas (sin acentos): deja solo esa cita y la resalta.
  await page.getByTestId('highlights-search').fill('volver a LEER')
  await expect(quotes).toHaveCount(1)
  await expect(quotes.first().locator('mark')).toHaveText('Volver a leer')
  if (process.env.MYREADER_SHOT) {
    await page.getByTestId('highlights-search').fill('')
    await page.waitForTimeout(300)
    await page.screenshot({ path: process.env.MYREADER_SHOT })
    await page.getByTestId('highlights-search').fill('volver a LEER')
  }

  // "Ir al texto": abre el libro justo en esa cita (aunque su offset no sea exacto).
  await quotes.first().getByTestId('quote-open').click()
  const reader = page.getByTestId('reader')
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  await expect(reader).toHaveAttribute('data-section', '5')
  await expect.poll(() => visibleContains(page, offsetDe(12)), { timeout: 10_000 }).toBe(true)
  await expect(page.getByTestId('remote-position-notice')).toHaveCount(0)
  await expect(page.getByTestId('btn-back')).toContainText('Subrayados')

  // Volver lleva a la pestaña Subrayados.
  await page.getByTestId('btn-back').click()
  await expect(page.getByTestId('highlights')).toBeVisible()

  // Un libro que no está en ningún sitio: aviso claro.
  await page.getByTestId('highlights-search').fill('')
  await books.nth(1).click()
  await quotes.first().getByTestId('quote-open').click()
  await expect(page.getByRole('alert')).toContainText('No encuentro')
  await app.close()
})

test('pestaña Subrayados: incluye el .an junto a un libro abierto desde disco', async () => {
  const dir = makeUserDataDir()
  const libro = join(dir, 'El molino callado.epub')
  writeFileSync(libro, await makeBook())
  writeFileSync(join(dir, 'el molino callado.epub.an'), anFile([{ off: offsetDe(2), text: PARRAFOS[2]!.slice(0, 40) }]))

  const app = await launchApp({ MYREADER_E2E_OPEN_FILE: libro })
  const page = await app.firstWindow()
  await page.getByTestId('btn-open-local').click()
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  await page.getByTestId('btn-back').click()

  await page.getByTestId('tab-subrayados').click()
  await expect(page.getByTestId('hl-book')).toHaveCount(1)
  await expect(page.getByTestId('quote')).toHaveCount(1)
  await expect(page.getByTestId('quote').first()).toHaveAttribute('data-source', 'moon')

  // Atajos de teclado entre pestañas.
  await page.keyboard.press('Control+1')
  await expect(page.getByTestId('library')).toBeVisible()
  await page.keyboard.press('Control+2')
  await expect(page.getByTestId('highlights')).toBeVisible()
  await app.close()
})
