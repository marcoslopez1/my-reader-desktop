import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  bookFrame,
  currentCfi,
  currentFraction,
  fixture,
  launchApp,
  makeUserDataDir,
  openFixture,
} from './helpers'

let app: ElectronApplication | undefined

async function start(book: string, userDataDir?: string): Promise<Page> {
  app = await launchApp({ MYREADER_E2E_OPEN_FILE: fixture(book) }, { userDataDir })
  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')
  return win
}

test.afterEach(async () => {
  await app?.close()
  app = undefined
})

/**
 * foliate-js ignora los pasos de página mientras termina el anterior (~100 ms tras el
 * `relocate`), igual que haría con un usuario que pulsa muy deprisa.
 */
const settle = (page: Page) => page.waitForTimeout(250)

/** Texto visible de la sección cargada. */
const sectionText = async (page: Page) => (await bookFrame(page)).evaluate(() => document.body.textContent ?? '')

/** Selecciona `needle` dentro del iframe del libro como lo haría el ratón. */
async function selectInBook(page: Page, needle: string) {
  const frame = await bookFrame(page)
  await frame.evaluate((needle) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = (n as Text).data.indexOf(needle)
      if (i < 0) continue
      const r = document.createRange()
      r.setStart(n, i)
      r.setEnd(n, i + needle.length)
      const sel = document.getSelection()!
      sel.removeAllRanges()
      sel.addRange(r)
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
      return
    }
    throw new Error(`No está en la página: ${needle}`)
  }, needle)
}

test('abre un libro y muestra el texto en el iframe de foliate', async () => {
  const page = await start('capitulos.epub')
  await expect(page.getByTestId('library-empty')).toBeVisible()
  await openFixture(page)
  expect(await sectionText(page)).toContain('Era la primera vez que Inés llegaba a Valdeolmos')
  await expect(page.locator('.toolbar__title')).toHaveText('Un verano en Valdeolmos')
  await expect(page.getByTestId('chapter-title')).toHaveText('Capítulo 1. La llegada')

  // Al volver, aparece en "Seguir leyendo" y se puede reabrir sin diálogo (caché local).
  await page.getByTestId('btn-back').click()
  await expect(page.getByTestId('continue-reading')).toContainText('Un verano en Valdeolmos')
  await page.getByTestId('continue-reading').getByTestId('book-card').first().locator('button').first().click()
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor()
  expect(await sectionText(page)).toContain('Valdeolmos')
})

test('pasa páginas con teclado, clic en márgenes y rueda', async () => {
  const page = await start('capitulo-largo.epub')
  await openFixture(page)
  const first = await currentCfi(page)

  await page.keyboard.press('ArrowRight')
  await expect.poll(() => currentCfi(page)).not.toBe(first)
  await settle(page)
  const second = await currentCfi(page)
  expect(await currentFraction(page)).toBeGreaterThan(0)

  await page.keyboard.press('PageDown')
  await expect.poll(() => currentCfi(page)).not.toBe(second)
  await settle(page)

  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => currentCfi(page)).toBe(second)
  await settle(page)

  await page.getByTestId('zone-right').click()
  await expect.poll(() => currentCfi(page)).not.toBe(second)
  await settle(page)
  await page.getByTestId('zone-left').click()
  await expect.poll(() => currentCfi(page)).toBe(second)
  await settle(page)

  await page.mouse.move(600, 400)
  await page.mouse.wheel(0, 200)
  await expect.poll(() => currentCfi(page)).not.toBe(second)
  await settle(page)

  await page.keyboard.press('Home')
  await expect.poll(() => currentCfi(page)).toBe(first)
  await settle(page)
  await page.keyboard.press('End')
  await expect(page.getByTestId('chapter-title')).toHaveText('Epílogo')
})

test('salta con el índice (incluida una entrada anidada)', async () => {
  const page = await start('capitulos.epub')
  await openFixture(page)
  await page.getByTestId('btn-toc').click()
  const panel = page.getByTestId('panel-indice')
  await expect(panel.getByTestId('toc-item')).toHaveCount(8)
  await panel.getByRole('button', { name: 'Capítulo 3. El huerto' }).click()
  await expect(panel).toBeHidden()
  await expect(page.getByTestId('chapter-title')).toHaveText('Capítulo 3. El huerto')
  expect(await sectionText(page)).toContain('zarzamora')

  await page.keyboard.press('t')
  await page.getByTestId('panel-indice').getByRole('button', { name: 'Después de la lluvia' }).click()
  await expect(page.getByTestId('chapter-title')).toHaveText('Después de la lluvia')
  await expect(page.getByTestId('reader')).toHaveAttribute('data-section', '3')
})

test('la barra de progreso salta a un porcentaje', async () => {
  const page = await start('capitulo-largo.epub')
  await openFixture(page)
  expect(await currentFraction(page)).toBeLessThan(0.1)
  await page.getByTestId('progress-slider').fill('500')
  await expect.poll(() => currentFraction(page)).toBeGreaterThan(0.4)
  expect(await currentFraction(page)).toBeLessThan(0.6)
  await expect(page.getByTestId('progress-percent')).toContainText(/^(4|5)\d,\d %$/)

  // "Ir a %" escribiendo el número.
  await page.getByTestId('progress-percent').click()
  await page.getByLabel('Ir al porcentaje').fill('90')
  await page.getByLabel('Ir al porcentaje').press('Enter')
  await expect.poll(() => currentFraction(page)).toBeGreaterThan(0.85)
})

test('los ajustes cambian el tema del libro y de la interfaz, y se recuerdan', async () => {
  const userDataDir = makeUserDataDir()
  let page = await start('capitulos.epub', userDataDir)
  await openFixture(page)
  await page.getByTestId('btn-settings').click()
  await page.getByTestId('theme-noche').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'noche')
  const frame = await bookFrame(page)
  await expect
    .poll(() => frame.evaluate(() => getComputedStyle(document.documentElement).backgroundColor))
    .toBe('rgb(22, 24, 28)')
  await page.getByTestId('font-size').fill('26')
  await expect.poll(() => frame.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('26px')

  await page.getByTestId('flow-scrolled').click()
  await expect(page.getByTestId('zone-right')).toBeHidden()

  // Al reiniciar la app se mantienen los ajustes y se vuelve al lector (última vista).
  await app!.close()
  page = await start('capitulos.epub', userDataDir)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'noche')
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  const f2 = await bookFrame(page)
  await expect.poll(() => f2.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('26px')
})

test('busca una palabra y salta al resultado', async () => {
  const page = await start('capitulos.epub')
  await openFixture(page)
  await page.keyboard.press('Control+f')
  const panel = page.getByTestId('panel-buscar')
  await panel.getByTestId('search-input').fill('zarzamora')
  await panel.getByTestId('search-input').press('Enter')
  await expect(panel.getByTestId('search-summary')).toHaveText('2 resultados')
  await panel.getByTestId('search-result').first().click()
  await expect(page.getByTestId('chapter-title')).toHaveText('Capítulo 3. El huerto')

  await panel.getByTestId('search-input').fill('palabrainexistente')
  await panel.getByTestId('search-input').press('Enter')
  await expect(panel.getByTestId('search-summary')).toHaveText('No se ha encontrado «palabrainexistente».')
})

test('subraya con nota y sigue ahí al reabrir la app', async () => {
  const userDataDir = makeUserDataDir()
  let page = await start('capitulos.epub', userDataDir)
  await openFixture(page)

  await selectInBook(page, 'maleta de cartón')
  await expect(page.getByTestId('selection-popup')).toBeVisible()
  await page.getByTestId('color-verde').click()
  await expect(page.getByTestId('selection-popup')).toBeHidden()

  await page.getByTestId('btn-annotations').click()
  const panel = page.getByTestId('panel-anotaciones')
  await expect(panel.getByTestId('annotation-item')).toHaveCount(1)
  await expect(panel.getByTestId('annotation-item')).toContainText('maleta de cartón')
  await panel.getByRole('button', { name: 'Añadir nota' }).click()
  await page.getByTestId('note-text').fill('Detalle importante')
  await page.getByTestId('note-save').click()
  await expect(panel.getByTestId('annotation-note')).toHaveText('Detalle importante')

  // Segundo subrayado con "Nota" directamente desde el popup.
  await page.getByTestId('btn-annotations').click()
  await selectInBook(page, 'geranios rojos')
  await page.getByTestId('popup-note').click()
  await page.getByTestId('note-text').fill('Flores')
  await page.getByTestId('note-save').click()

  // Los offsets de Moon+ se guardan junto al CFI.
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('myreader:annotations:capitulos.epub')!))
  expect(stored).toHaveLength(2)
  expect(stored[0]).toMatchObject({ kind: 'highlight', sectionIndex: 0, length: 'maleta de cartón'.length, color: -7617718 /* verde 0xFF8BC34A */ })
  expect(stored[0].charOffset).toBeGreaterThan(0)

  await app!.close()
  page = await start('capitulos.epub', userDataDir)
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  await page.getByTestId('btn-annotations').click()
  const items = page.getByTestId('panel-anotaciones').getByTestId('annotation-item')
  await expect(items).toHaveCount(2)
  await expect(items.first()).toContainText('Detalle importante')

  // Pulsar el subrayado en el texto abre el popup de edición; se puede borrar.
  await page.getByTestId('panel-anotaciones').getByRole('button', { name: 'Cerrar panel' }).click()
  const frame = await bookFrame(page)
  const pt = await frame.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = (n as Text).data.indexOf('geranios rojos')
      if (i < 0) continue
      const r = document.createRange()
      r.setStart(n, i + 2)
      r.setEnd(n, i + 3)
      const b = r.getBoundingClientRect()
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
    }
    return null
  })
  expect(pt).not.toBeNull()
  await frame.evaluate(({ x, y }) => {
    document.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }))
  }, pt!)
  await expect(page.getByTestId('selection-popup')).toBeVisible()
  await page.getByTestId('popup-delete').click()
  await page.getByTestId('btn-annotations').click()
  await expect(page.getByTestId('panel-anotaciones').getByTestId('annotation-item')).toHaveCount(1)
})

test('marcadores: añadir, saltar y quitar', async () => {
  const page = await start('capitulo-largo.epub')
  await openFixture(page)
  await page.keyboard.press('ArrowRight')
  await settle(page)
  await page.keyboard.press('ArrowRight')
  await settle(page)
  await expect.poll(() => currentFraction(page)).toBeGreaterThan(0)
  const marked = await currentCfi(page)

  const btn = page.getByTestId('btn-bookmark')
  await expect(btn).toHaveAttribute('aria-pressed', 'false')
  await btn.click()
  await expect(btn).toHaveAttribute('aria-pressed', 'true')

  await settle(page)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => currentCfi(page)).not.toBe(marked)
  await expect(btn).toHaveAttribute('aria-pressed', 'false')

  await page.getByTestId('btn-annotations').click()
  const panel = page.getByTestId('panel-anotaciones')
  await panel.getByRole('tab', { name: /Marcadores/ }).click()
  const item = panel.locator('[data-testid="annotation-item"][data-kind="bookmark"]')
  await expect(item).toHaveCount(1)
  await item.locator('button').first().click()
  await expect(btn).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('Control+b')
  await expect(btn).toHaveAttribute('aria-pressed', 'false')
  await expect(item).toHaveCount(0)
})

test('abre libros con imágenes/CSS y con texto RTL', async () => {
  let page = await start('imagenes-css.epub')
  await openFixture(page)
  const frame = await bookFrame(page)
  await expect
    .poll(() => frame.evaluate(() => getComputedStyle(document.querySelector('p.destacado')!).fontStyle))
    .toBe('italic')
  await expect.poll(() => frame.evaluate(() => document.images[0]?.naturalWidth ?? 0)).toBeGreaterThan(0)
  await app!.close()

  page = await start('unicode-rtl.epub')
  await openFixture(page)
  expect(await sectionText(page)).toContain('مرحبا بالعالم')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('chapter-title')).toHaveText('Capítulo en árabe')
})
