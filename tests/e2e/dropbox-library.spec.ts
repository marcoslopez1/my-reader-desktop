import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { bookFrame, launchApp } from './helpers'

// Dropbox simulado sembrado desde fixtures/dropbox (datos inventados); nunca toca el Dropbox real.
const FAKE = resolve(import.meta.dirname, '../../fixtures/dropbox')

test('lista la biblioteca de Dropbox y abre un libro desde ella', async () => {
  const app = await launchApp({ MYREADER_FAKE_DROPBOX: FAKE })
  const page = await app.firstWindow()

  // Conectado: no se ofrece "Conectar con Dropbox".
  await expect(page.getByTestId('btn-dropbox')).toHaveCount(0)

  // Solo libros de /Apps/Books: sin .txt, sin ocultos y sin subcarpetas.
  const cards = page.getByTestId('book-card')
  await expect(cards).toHaveCount(3)
  await expect(page.getByTestId('library')).not.toContainText('leeme')
  await expect(page.getByTestId('library')).not.toContainText('Dentro de carpeta')

  // El progreso viene de los .po de Moon+.
  await expect(page.locator('.book-card__progress').first()).toBeVisible()

  // Abrir un EPUB descargado del Dropbox simulado.
  await cards.filter({ hasText: /faro/i }).getByRole('button').first().click()
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  const frame = await bookFrame(page)
  expect(await frame.evaluate(() => document.body.textContent?.length ?? 0)).toBeGreaterThan(0)

  await app.close()
})

test('la vista de lista se ve como una tabla: columnas alineadas y fecha de última lectura', async () => {
  const app = await launchApp({ MYREADER_FAKE_DROPBOX: FAKE })
  const page = await app.firstWindow()
  const cards = page.getByTestId('book-card')
  await expect(cards).toHaveCount(3)

  // Abrir un libro y volver, para que tenga fecha de última lectura (y papelera).
  await cards.filter({ hasText: /faro/i }).getByRole('button').first().click()
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  await page.getByTestId('btn-back').click()

  await page.getByRole('button', { name: /^(Lista|List)$/ }).click()
  const list = page.getByTestId('library-list')
  await expect(page.locator('.book-list__header')).toBeVisible()

  const rows = list.getByTestId('book-card')
  await expect(rows).toHaveCount(3)
  // Todas las filas tienen celda de fecha: una con fecha y las demás "Nunca".
  await expect(rows.getByTestId('book-last-opened')).toHaveCount(3)
  await expect(rows.getByTestId('book-last-opened').filter({ hasText: /^(Nunca|Never)$/ })).toHaveCount(2)

  // Misma x para cada columna en todas las filas, con o sin papelera.
  const xs = async (sel: string) => (await list.locator(sel).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left))))
  for (const sel of ['.book-card__author', '.book-card__date', '.book-card__source', '.book-card__actions']) {
    expect(new Set(await xs(sel)).size, sel).toBe(1)
  }
  // La cabecera cuadra con las celdas (autor = 2.ª columna, origen = 5.ª).
  const headerX = async (n: number) =>
    Math.round(await page.locator(`.book-list__header .book-list__cols > span:nth-child(${n})`).evaluate((e) => e.getBoundingClientRect().left))
  for (const [n, sel] of [[1, '.book-card__title'], [2, '.book-card__author'], [5, '.book-card__source']] as const) {
    expect(Math.abs((await headerX(n)) - (await xs(sel))[0]!), sel).toBeLessThanOrEqual(1)
  }
  const progress = await xs('.book-card__progress')
  expect(new Set(progress).size).toBeLessThanOrEqual(1)

  if (process.env.LIST_SCREENSHOT) await page.screenshot({ path: process.env.LIST_SCREENSHOT })

  // Título, filtros y cabecera se quedan arriba al desplazar (ventana baja para que haya scroll).
  await expect(page.getByTestId('all-books').getByRole('heading', { name: /^(Todos los libros|All books)$/ })).toBeVisible()
  await expect(page.getByTestId('library-count')).toHaveText(/^3 (libros|books)$/)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1100, 420))
  const library = page.getByTestId('library')
  await expect.poll(() => library.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await library.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect
    .poll(async () => {
      const [lib, sticky] = await Promise.all([library.boundingBox(), page.getByTestId('library-sticky').boundingBox()])
      return Math.round(sticky!.y - lib!.y)
    })
    .toBe(0)
  await expect(page.locator('.book-list__header')).toBeInViewport()
  if (process.env.LIST_SCREENSHOT) await page.screenshot({ path: process.env.LIST_SCREENSHOT.replace(/\.png$/, '-scrolled.png') })
  await app.close()
})

test('"Seguir leyendo" muestra todos los abiertos y se desplaza en horizontal con flechas', async () => {
  const app = await launchApp({ MYREADER_FAKE_DROPBOX: FAKE })
  const page = await app.firstWindow()
  await expect(page.getByTestId('book-card')).toHaveCount(3)

  // 15 libros abiertos en este equipo (datos inventados), más de los 6 de antes.
  await page.evaluate(() => {
    const books = Array.from({ length: 15 }, (_, n) => ({
      key: `prueba-${n}.epub`,
      filename: `prueba-${n}.epub`,
      title: `Libro de prueba ${n + 1}`,
      author: 'Autora Inventada',
      dropboxPath: null,
      lastOpened: Date.now() - n * 60_000,
      progress: (n * 7) % 101,
    }))
    localStorage.setItem('myreader:recent-books', JSON.stringify(books))
  })
  await page.reload()

  const shelf = page.getByTestId('shelf')
  await expect(shelf.getByTestId('book-card')).toHaveCount(15)
  const scrollLeft = () => shelf.evaluate((el) => el.scrollLeft)

  // Al principio solo hay flecha a la derecha.
  await expect(page.getByTestId('shelf-prev')).toHaveCount(0)
  await expect(page.getByTestId('shelf-next')).toBeVisible()
  if (process.env.LIST_SCREENSHOT) await page.screenshot({ path: process.env.LIST_SCREENSHOT.replace(/\.png$/, '-shelf.png') })

  await page.getByTestId('shelf-next').click()
  await expect.poll(scrollLeft).toBeGreaterThan(0)
  await expect(page.getByTestId('shelf-prev')).toBeVisible()

  // Al final desaparece la flecha derecha.
  await shelf.evaluate((el) => el.scrollTo({ left: el.scrollWidth }))
  await expect(page.getByTestId('shelf-next')).toHaveCount(0)
  if (process.env.LIST_SCREENSHOT) await page.screenshot({ path: process.env.LIST_SCREENSHOT.replace(/\.png$/, '-shelf-end.png') })

  await page.getByTestId('shelf-prev').click()
  await expect(page.getByTestId('shelf-next')).toBeVisible()
  await app.close()
})
