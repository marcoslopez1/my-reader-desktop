import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Tokens de Dropbox guardados en disco (cifrados). */
export interface StoredTokens {
  accessToken: string
  refreshToken: string
  /** Caducidad del access token, ms desde epoch. */
  expiresAt: number
  accountId?: string
  /** Nombre de la cuenta para mostrar sin conexión. */
  accountName?: string
}

/** Subconjunto de `electron.safeStorage` (inyectable para tests). */
export interface SecretBox {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Buffer
  decryptString(encrypted: Buffer): string
}

/**
 * Guarda los tokens cifrados con `safeStorage` (DPAPI en Windows) en un fichero de
 * `userData`. Si el cifrado no está disponible, los tokens solo viven en memoria: nunca se
 * escriben en claro.
 */
export class TokenStore {
  private memoryOnly: StoredTokens | null = null

  constructor(
    private readonly filePath: string,
    private readonly box: SecretBox,
  ) {}

  async load(): Promise<StoredTokens | null> {
    if (!this.box.isEncryptionAvailable()) return this.memoryOnly
    let enc: Buffer
    try {
      enc = await readFile(this.filePath)
    } catch {
      return null
    }
    try {
      const t = JSON.parse(this.box.decryptString(enc)) as StoredTokens
      return t.accessToken && t.refreshToken ? t : null
    } catch {
      // Fichero corrupto o cifrado por otro usuario de Windows: como si no hubiera sesión.
      return null
    }
  }

  async save(tokens: StoredTokens): Promise<void> {
    if (!this.box.isEncryptionAvailable()) {
      this.memoryOnly = tokens
      return
    }
    await mkdir(dirname(this.filePath), { recursive: true })
    await writeFile(this.filePath, this.box.encryptString(JSON.stringify(tokens)))
  }

  async clear(): Promise<void> {
    this.memoryOnly = null
    await rm(this.filePath, { force: true })
  }

  /**
   * Cierra sesión: revoca el token en Dropbox (`/2/auth/token/revoke`, lo que invalida también
   * el refresh token) y borra los tokens locales. Si la revocación falla (sin conexión), los
   * tokens locales se borran igualmente y se devuelve el error para registrarlo.
   */
  async signOut(revoke: (accessToken: string) => Promise<void>, accessToken?: string): Promise<Error | null> {
    const token = accessToken ?? (await this.load())?.accessToken
    let error: Error | null = null
    if (token) {
      try {
        await revoke(token)
      } catch (err) {
        error = err instanceof Error ? err : new Error(String(err))
      }
    }
    await this.clear()
    return error
  }
}
