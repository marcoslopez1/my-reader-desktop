import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp, makeUserDataDir } from './helpers'
import { makeBook, offsetDe, OBJETIVO, visibleContains } from './molino'

test('Explorar Dropbox: navega hasta un libro de otra carpeta y lo abre en la posición de Moon+', async () => {
  test.setTimeout(90_000)
  // Libro fuera de /Apps/Books; su .po está, como siempre, en la caché de Moon+.
  const dir = makeUserDataDir()
  mkdirSync(join(dir, 'Libros', 'Ensayo'), { recursive: true })
  mkdirSync(join(dir, 'Apps', 'Books', '.Moon+', 'Cache'), { recursive: true })
  writeFileSync(join(dir, 'Libros', 'Ensayo', 'El molino callado.epub'), await makeBook())
  writeFileSync(join(dir, 'Libros', 'notas.txt'), 'no es un libro')
  writeFileSync(join(dir, 'Apps', 'Books', '.Moon+', 'Cache', 'el molino callado.epub.po'), `1700000000002*3@0#${offsetDe(OBJETIVO)}:71.3%`)

  const app = await launchApp({ MYREADER_FAKE_DROPBOX: dir })
  const page = await app.firstWindow()
  await page.getByTestId('tab-explorar').click()
  await expect(page.getByTestId('explore')).toBeVisible()
  // Empieza en la biblioteca de Moon+ (vacía de libros aquí).
  await expect(page.locator('.breadcrumbs [aria-current="page"]')).toHaveText('Books')

  // Raíz → Libros → Ensayo.
  await page.getByTestId('crumb').first().click()
  const rows = page.getByTestId('file-row')
  await rows.filter({ hasText: 'Libros' }).click()
  await expect(rows.filter({ hasText: 'notas.txt' })).toHaveCount(0) // solo libros y carpetas
  await rows.filter({ hasText: 'Ensayo' }).click()
  await expect(page.locator('.breadcrumbs [aria-current="page"]')).toHaveText('Ensayo')
  if (process.env.MYREADER_SHOT) await page.screenshot({ path: process.env.MYREADER_SHOT })

  await rows.filter({ hasText: 'El molino callado.epub' }).click()
  const reader = page.getByTestId('reader')
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  await expect(page.getByTestId('remote-position-notice')).toHaveAttribute('data-mode', 'jumped')
  await expect(reader).toHaveAttribute('data-section', '5')
  await expect.poll(() => visibleContains(page, offsetDe(OBJETIVO))).toBe(true)

  // Al volver sigue en la misma carpeta; y el libro aparece en "Seguir leyendo".
  await expect(page.getByTestId('btn-back')).toContainText('Explorar')
  await page.getByTestId('btn-back').click()
  await expect(page.locator('.breadcrumbs [aria-current="page"]')).toHaveText('Ensayo')
  await page.keyboard.press('Backspace')
  await expect(page.locator('.breadcrumbs [aria-current="page"]')).toHaveText('Libros')
  await page.getByTestId('tab-biblioteca').click()
  await expect(page.getByTestId('continue-reading')).toContainText('El molino callado')
  await app.close()
})
