import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Ajustes locales del proceso principal (`userData/settings.json`). */
export interface Settings {
  /**
   * "Permitir escritura en Moon+": si es `false` (por defecto) la app NUNCA escribe en Dropbox.
   * Ver docs/plan.md, "Seguridad de datos".
   */
  allowWrite: boolean
}

export const DEFAULT_SETTINGS: Settings = { allowWrite: false }

export class SettingsStore {
  private cache: Settings | null = null

  constructor(private readonly filePath: string) {}

  async get(): Promise<Settings> {
    if (this.cache) return this.cache
    try {
      const raw = JSON.parse(await readFile(this.filePath, 'utf8')) as Partial<Settings>
      // Solo `true` explícito activa la escritura.
      this.cache = { ...DEFAULT_SETTINGS, allowWrite: raw.allowWrite === true }
    } catch {
      this.cache = { ...DEFAULT_SETTINGS }
    }
    return this.cache
  }

  async update(patch: Partial<Settings>): Promise<Settings> {
    const next = { ...(await this.get()), ...patch }
    await mkdir(dirname(this.filePath), { recursive: true })
    await writeFile(this.filePath, JSON.stringify(next, null, 2), 'utf8')
    this.cache = next
    return next
  }
}
