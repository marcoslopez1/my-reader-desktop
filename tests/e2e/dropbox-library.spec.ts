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
