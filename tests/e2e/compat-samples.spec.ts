import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, utimesSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { unzlibSync, strFromU8 } from 'fflate'
import { launchApp, makeUserDataDir } from './helpers'

/**
 * Libros REALES de `samples/` (privados; si no hay, los tests se omiten). Cada libro se copia a un
 * Dropbox simulado temporal con su `.po` real y se comprueba que la app abre en esa posición y que
 * los subrayados del `.an` (la verdad: capítulo, offset y texto) caen donde dice Moon+.
 * Solo se comparan números y booleanos: nunca se imprime texto de los libros.
 */
const SAMPLES = resolve(import.meta.dirname, '../../samples')
const files = existsSync(SAMPLES) ? readdirSync(SAMPLES) : []
const BOOK_EXT = /\.(epub|mobi|azw3?|fb2|fbz)$/i
const books = files
  .filter((f) => BOOK_EXT.test(f) && files.includes(`${f.toLowerCase()}.po`))
  .map((f, i) => ({
    file: f,
    po: `${f.toLowerCase()}.po`,
    an: files.find((x) => x === `${f.toLowerCase()}.an`),
    label: `libro ${i + 1} (${f.split('.').pop()})`,
  }))

const readPo = (po: string) => {
  const m = /^\d+\*(\d+)@(\d+)#(\d+):/.exec(readFileSync(join(SAMPLES, po), 'utf8').trim())!
  return { chapter: Number(m[1]), sub: Number(m[2]), offset: Number(m[3]) }
}

const readAn = (an: string) => {
  const lines = strFromU8(unzlibSync(readFileSync(join(SAMPLES, an)))).split('\n')
  const recs: { chapter: number; offset: number; text: string }[] = []
  let cur: string[] | null = null
  const push = () => {
    if (cur && cur.length >= 13) recs.push({ chapter: Number(cur[4]), offset: Number(cur[6]), text: cur[12]!.replaceAll('<BR>', '\n') })
  }
  for (const l of lines.slice(1)) {
    if (l === '#') {
      push()
      cur = []
    } else cur?.push(l)
  }
  push()
  return recs
}

/** Dropbox simulado con un solo libro y su `.po`; `poAgeMs` = antigüedad de la "subida" del .po. */
function seedBook(book: (typeof books)[number], poAgeMs = 0) {
  const seed = makeUserDataDir()
  const dir = join(seed, 'Apps', 'Books')
  mkdirSync(join(dir, '.Moon+', 'Cache'), { recursive: true })
  copyFileSync(join(SAMPLES, book.file), join(dir, book.file))
  const po = join(dir, '.Moon+', 'Cache', book.po)
  copyFileSync(join(SAMPLES, book.po), po)
  const when = new Date(Date.now() - poAgeMs)
  utimesSync(po, when, when)
  return seed
}

async function openFirstBook(page: Page) {
  await page.getByTestId('book-card').first().getByRole('button').first().click()
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 60_000 })
}

type Located = { section: number; start: number; text: string } | null
/** Resuelve una posición de Moon+ con el mismo código que usa la app al abrir (ver ReaderView). */
const locate = (page: Page, ch: number, off: number, len: number): Promise<Located> =>
  page.evaluate(
    ([c, o, l]) =>
      (window as unknown as { __myreaderMoonLocate: (c: number, o: number, l: number) => Promise<Located> }).__myreaderMoonLocate(c!, o!, l!),
    [ch, off, len],
  )

test.skip(books.length === 0, 'Sin libros reales en samples/')

for (const book of books) {
  test(`${book.label}: abre en la posición del .po de Moon+`, async () => {
    test.setTimeout(120_000)
    const po = readPo(book.po)
    const app = await launchApp({ MYREADER_FAKE_DROPBOX: seedBook(book) })
    const page = await app.firstWindow()
    await openFirstBook(page)
    await expect(page.getByTestId('remote-position-notice')).toBeVisible()

    const target = await locate(page, po.chapter, po.offset, 1)
    expect(target).not.toBeNull()
    const reader = page.getByTestId('reader')
    await expect(reader).toHaveAttribute('data-section', String(target!.section))
    await expect
      .poll(
        async () => {
          const start = Number(await reader.getAttribute('data-start'))
          const end = Number(await reader.getAttribute('data-end'))
          return start <= target!.start && target!.start <= end
        },
        { timeout: 15_000 },
      )
      .toBe(true)
    await app.close()
  })

  test(`${book.label}: los subrayados del .an caen a ≤ 15 caracteres de su texto`, async () => {
    test.skip(!book.an, 'sin .an')
    test.setTimeout(120_000)
    const recs = readAn(book.an!)
    const app = await launchApp({ MYREADER_FAKE_DROPBOX: seedBook(book) })
    const page = await app.firstWindow()
    await openFirstBook(page)
    const SLACK = 15
    const norm = (s: string) => s.replace(/\s+/g, '') // los saltos del DOM y de Moon+ no coinciden
    let found = 0
    for (const r of recs) {
      const probe = r.text.slice(0, 30)
      const got = await locate(page, r.chapter, r.offset - SLACK, probe.length + 2 * SLACK)
      if (got && norm(got.text).includes(norm(probe))) found++
    }
    expect(found).toBe(recs.length)
    await app.close()
  })
}

test('libro real: si después se lee en el PC, al reabrir se queda en la posición del PC', async () => {
  test.setTimeout(120_000)
  const book = books[0]!
  const seed = seedBook(book, 3_600_000) // el .po "se subió" hace una hora
  const userDataDir = makeUserDataDir()

  // 1) Primera vez: posición del móvil; se avanzan unas páginas en el PC.
  let app = await launchApp({ MYREADER_FAKE_DROPBOX: seed }, { userDataDir })
  let page = await app.firstWindow()
  await openFirstBook(page)
  await expect(page.getByTestId('remote-position-notice')).toBeVisible()
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(400)
  }
  const pcCfi = await page.getByTestId('reader').getAttribute('data-cfi')
  expect(pcCfi).toBeTruthy()
  await page.waitForTimeout(500)
  await app.close()

  // 2) Reabrir: el PC es más reciente que el .po → en la página del PC, y se ofrece la de Moon+.
  app = await launchApp({ MYREADER_FAKE_DROPBOX: seed }, { userDataDir })
  page = await app.firstWindow()
  const reader = page.getByTestId('reader')
  // La app reabre sola el último libro (restaura la vista); si no, se abre desde la biblioteca.
  await page.locator('[data-testid="reader"], [data-testid="book-card"]').first().waitFor()
  await page.waitForTimeout(1500)
  if (!(await reader.count())) await openFirstBook(page)
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 60_000 })
  await expect.poll(async () => reader.getAttribute('data-cfi'), { timeout: 15_000 }).toBe(pcCfi)
  await expect(page.getByTestId('remote-position-notice')).toHaveAttribute('data-mode', 'offer')
  await app.close()
})

for (const book of books) {
  test(`${book.label}: "Abrir fichero local…" directamente desde samples/ abre en la posición del .po`, async () => {
    test.setTimeout(120_000)
    const po = readPo(book.po)
    // El flujo del usuario: sin Dropbox, abrir el fichero de samples/ (con su .po al lado).
    const app = await launchApp({ MYREADER_E2E_OPEN_FILE: join(SAMPLES, book.file) })
    const page = await app.firstWindow()
    await page.getByTestId('btn-open-local').click()
    await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 60_000 })
    await expect(page.getByTestId('remote-position-notice')).toHaveAttribute('data-mode', 'jumped')
    const target = await locate(page, po.chapter, po.offset, 1)
    const reader = page.getByTestId('reader')
    await expect(reader).toHaveAttribute('data-section', String(target!.section))
    await expect
      .poll(async () => {
        const start = Number(await reader.getAttribute('data-start'))
        const end = Number(await reader.getAttribute('data-end'))
        return start <= target!.start && target!.start <= end
      }, { timeout: 15_000 })
      .toBe(true)
    await app.close()
  })
}
for (const book of books.filter((b) => b.an)) {
  test(`${book.label}: dibuja todos los subrayados del .an anclados por su texto`, async () => {
    test.setTimeout(120_000)
    const expected = readAn(book.an!).filter((r) => r.text.trim()).length
    const app = await launchApp({ MYREADER_E2E_OPEN_FILE: join(SAMPLES, book.file) })
    const page = await app.firstWindow()
    await page.getByTestId('btn-open-local').click()
    const reader = page.getByTestId('reader')
    await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 60_000 })
    await expect(reader).toHaveAttribute('data-moon-highlights', String(expected), { timeout: 30_000 })
    await expect(reader).toHaveAttribute('data-moon-unanchored', '0')
    await app.close()
  })
}