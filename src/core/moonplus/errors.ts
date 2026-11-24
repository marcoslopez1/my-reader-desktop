/** Fichero de Moon+ al que se refiere un error de formato. */
export type MoonFileKind = 'po' | 'an' | 'books.sync' | 'books.id'

/**
 * Error de formato al leer o escribir un fichero de Moon+.
 *
 * Los mensajes nunca incluyen el contenido del fichero (puede contener datos personales del
 * usuario): solo el tipo de fichero y, si se conoce, el número de línea.
 */
export class MoonFormatError extends Error {
  override readonly name = 'MoonFormatError'
  readonly file: MoonFileKind
  /** Línea (empezando en 1) del texto descomprimido donde se detectó el problema. */
  readonly line: number | undefined

  constructor(file: MoonFileKind, message: string, options?: { line?: number; cause?: unknown }) {
    const where = options?.line !== undefined ? ` (línea ${options.line})` : ''
    super(`${file}: ${message}${where}`, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.file = file
    this.line = options?.line
  }
}
