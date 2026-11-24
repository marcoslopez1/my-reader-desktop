import { expect, test } from '@playwright/test'
import { launchApp } from './helpers'

test('la app arranca y muestra la ventana principal', async () => {
  const app = await launchApp()
  const win = await app.firstWindow()
  await expect(win).toHaveTitle('My Reader')
  await app.close()
})
