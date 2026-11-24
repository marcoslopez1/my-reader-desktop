import { _electron as electron, type ElectronApplication, type Frame, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export const FIXTURES = resolve(import.meta.dirname, '../../fixtures/books')
export const fixture = (name: string) => join(FIXTURES, name)

/** Carpeta `userData` nueva y vacía (para no tocar los datos reales de la app). */
export const makeUserDataDir = () => mkdtempSync(join(tmpdir(), 'myreader-e2e-'))

export interface LaunchOptions {
  /** `userData` a usar; por defecto, una carpeta temporal nueva en cada lanzamiento. */
  userDataDir?: string
}

/** Lanza la app compilada (`npm run build`) con variables de entorno de test. */
export async function launchApp(
  env: Record<string, string> = {},
  opts: LaunchOptions = {},
): Promise<ElectronApplication> {
  const userDataDir = opts.userDataDir ?? makeUserDataDir()
  return electron.launch({
    // Idioma fijo: la interfaz sigue al del sistema la primera vez (ver i18n.tsx).
    args: [resolve(import.meta.dirname, '../../out/main/index.js'), `--user-data-dir=${userDataDir}`, '--lang=es-ES'],
    env: { ...process.env, NODE_ENV: 'test', ...env } as Record<string, string>,
  })
}

/** Iframe de foliate-js con el contenido de la sección visible (sus URL son `blob:`). */
export async function bookFrame(page: Page, timeout = 15_000): Promise<Frame> {
  const start = Date.now()
  for (;;) {
    const frames = page.frames().filter((f) => f.url().startsWith('blob:'))
    for (const f of frames) {
      try {
        const len = await f.evaluate(() => document.body?.textContent?.length ?? 0)
        if (len > 0) return f
      } catch {
        /* el frame se está descargando */
      }
    }
    if (Date.now() - start > timeout) throw new Error('No aparece el iframe del libro')
    await page.waitForTimeout(100)
  }
}

/** Abre un libro de `fixtures/books` desde la biblioteca y espera a que esté listo. */
export async function openFixture(page: Page) {
  await page.getByTestId('btn-open-local').click()
  await page.locator('[data-testid="reader"][data-ready="true"]').waitFor({ timeout: 20_000 })
  await page.waitForFunction(() => document.querySelector('[data-testid="reader"]')?.getAttribute('data-cfi'))
}

/** CFI de la posición actual (lo publica el lector en `data-cfi`). */
export const currentCfi = (page: Page) => page.getByTestId('reader').getAttribute('data-cfi')
export const currentFraction = async (page: Page) =>
  Number(await page.getByTestId('reader').getAttribute('data-fraction'))
