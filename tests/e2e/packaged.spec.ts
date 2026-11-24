import { existsSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'
import { makeUserDataDir } from './helpers'
import { makeBook } from './molino'

/**
 * Prueba de humo del ejecutable empaquetado (npm run dist → release/win-unpacked/My Reader.exe).
 * Se omite si no se ha empaquetado.
 */
const EXE = resolve(import.meta.dirname, '../../release/win-unpacked/My Reader.exe')

test.skip(!existsSync(EXE), 'Sin ejecutable empaquetado (npm run dist)')

test('el ejecutable empaquetado arranca, abre un libro y muestra las pestañas', async () => {
  test.setTimeout(90_000)
  const dir = makeUserDataDir()
  const libro = join(dir, 'El molino callado.epub')
  writeFileSync(libro, await makeBook())

  const app = await electron.launch({
    executablePath: EXE,
    args: [`--user-data-dir=${makeUserDataDir()}`],
    env: { ...process.env, MYREADER_E2E_OPEN_FILE: libro } as Record<string, string>,
  })
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('My Reader')
  expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true)

  for (const tab of ['subrayados', 'explorar', 'biblioteca']) {
    await page.getByTestId(`tab-${tab}`).click()
    await expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute('aria-selected', 'true')
  }
  await page.getByTestId('btn-open-local').click()
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 30_000 })
  await app.close()
})
