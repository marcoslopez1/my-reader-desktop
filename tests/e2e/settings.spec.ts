import { expect, test } from '@playwright/test'
import { launchApp } from './helpers'

test('Ajustes desde la cabecera: cambia el idioma de la interfaz y se recuerda', async () => {
  const app = await launchApp({ MYREADER_FAKE_DROPBOX: 'fixtures/dropbox' })
  const page = await app.firstWindow()
  await expect(page.getByTestId('library')).toBeVisible()
  await expect(page.locator('.app-header')).not.toContainText('My Reader')

  await page.getByTestId('btn-app-settings').click()
  const panel = page.getByTestId('panel-ajustes')
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('heading', { name: 'Ajustes' })).toBeVisible()
  if (process.env.MYREADER_SHOT) await page.screenshot({ path: process.env.MYREADER_SHOT.replace('.png', '-es.png') })

  await page.getByTestId('language-select').selectOption('en')
  await expect(page.getByTestId('tab-biblioteca')).toHaveText('Library')
  await expect(panel.getByRole('heading', { name: 'Settings' })).toBeVisible()
  if (process.env.MYREADER_SHOT) await page.screenshot({ path: process.env.MYREADER_SHOT.replace('.png', '-en.png') })

  // Esc cierra el panel; el idioma se conserva al recargar.
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('tab-subrayados')).toHaveText('Highlights')
  await app.close()
})
