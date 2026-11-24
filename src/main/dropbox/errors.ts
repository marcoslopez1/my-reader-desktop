/** Errores tipados del cliente de Dropbox. Los mensajes son para el usuario (español). */

export class DropboxError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'DropboxError'
  }
}

/** Error devuelto por la API (normalmente HTTP 409) con su `error_summary`. */
export class DropboxApiError extends DropboxError {
  constructor(
    readonly status: number,
    readonly endpoint: string,
    readonly summary: string,
    readonly body?: unknown,
  ) {
    super(`Error de Dropbox en ${endpoint} (${status}): ${summary}`)
    this.name = 'DropboxApiError'
  }
}

/** La subida no se hizo porque el fichero cambió en Dropbox (el `rev` no coincide). */
export class DropboxConflictError extends DropboxError {
  constructor(
    readonly path: string,
    readonly expectedRev: string,
    readonly summary = 'path/conflict',
  ) {
    super(`El fichero ${path} cambió en Dropbox desde la última lectura (conflicto de versión)`)
    this.name = 'DropboxConflictError'
  }
}

/** Sesión no iniciada, token revocado o caducado sin posibilidad de renovarlo. */
export class DropboxAuthError extends DropboxError {
  constructor(message = 'La sesión de Dropbox no es válida: vuelve a iniciar sesión') {
    super(message)
    this.name = 'DropboxAuthError'
  }
}

/** Sin conexión o fallo de red (fetch lanzó excepción). */
export class DropboxNetworkError extends DropboxError {
  constructor(cause?: unknown) {
    super('No se pudo conectar con Dropbox (¿sin conexión?)', { cause })
    this.name = 'DropboxNetworkError'
  }
}

/** Demasiadas peticiones o servicio no disponible tras agotar los reintentos. */
export class DropboxRateLimitError extends DropboxError {
  constructor(readonly status: number) {
    super(`Dropbox está limitando las peticiones (${status}); inténtalo más tarde`)
    this.name = 'DropboxRateLimitError'
  }
}

/** Se intentó escribir en Dropbox con "Permitir escritura" desactivado. */
export class WriteDisabledError extends DropboxError {
  constructor(path: string) {
    super(`Escritura en Dropbox desactivada en Ajustes: no se modificó ${path}`)
    this.name = 'WriteDisabledError'
  }
}
