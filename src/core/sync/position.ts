/**
 * Decisión de qué posición de lectura usar al abrir un libro o al sincronizar: la local
 * (guardada por la app) o la remota (el `.po` de Dropbox).
 */
import type { MoonPosition } from '../moonplus/types'

/** Posición guardada localmente por la app de escritorio. */
export interface LocalPositionState {
  position: MoonPosition
  /** Momento (ms desde epoch, reloj local) en que se movió por última vez la posición local. */
  updatedAt: number
  /** ID de dispositivo de esta instalación de Windows. */
  deviceId: string
}

/** Posición leída del `.po` de Dropbox. */
export interface RemotePositionState {
  position: MoonPosition
  /** `server_modified` del fichero en Dropbox (ISO 8601, reloj del servidor). */
  serverModified: string
  /** ID del dispositivo que escribió el `.po` (normalmente `position.deviceId`). */
  deviceId: string
}

/**
 * - `use-remote`: saltar a la posición del `.po` remoto.
 * - `keep-local`: quedarse con la local (y, si procede, subirla).
 * - `same`: las dos apuntan al mismo sitio; no hay nada que hacer.
 */
export type PositionDecision = 'use-remote' | 'keep-local' | 'same'

/** Margen por defecto para el desfase de reloj entre este PC y Dropbox. */
export const DEFAULT_OWN_DEVICE_SKEW_MS = 60_000

export interface DecidePositionOptions {
  /**
   * Margen (ms) que se tolera cuando el `.po` remoto lo escribió este mismo dispositivo: si el
   * remoto es más nuevo que la posición local por menos de este margen, se considera un eco de
   * nuestra propia subida (desfase entre el reloj local y el de Dropbox) y se mantiene la local.
   * Por defecto 60 s (`DEFAULT_OWN_DEVICE_SKEW_MS`); 0 = regla estricta.
   */
  ownDeviceSkewMs?: number
}

/** `true` si las dos posiciones apuntan al mismo capítulo, subdivisión y offset. */
export function samePosition(a: MoonPosition, b: MoonPosition): boolean {
  return a.chapter === b.chapter && a.subChapter === b.subChapter && a.offset === b.offset
}

/**
 * Decide qué posición usar. Reglas, en este orden:
 * 1. Sin remota → `keep-local`; sin local → `use-remote`; sin ninguna → `same`.
 * 2. Mismo capítulo, subdivisión y offset → `same` (se ignoran porcentaje y dispositivo).
 * 3. Remota escrita por nuestro propio `deviceId` y no más nueva que la local
 *    (con el margen `ownDeviceSkewMs`) → `keep-local`.
 * 4. Gana la más reciente: `serverModified` > `updatedAt` → `use-remote`; si no (incluido el
 *    empate) → `keep-local`.
 *
 * @throws RangeError si `serverModified` no es una fecha válida.
 */
export function decidePosition(
  local: LocalPositionState | null | undefined,
  remote: RemotePositionState | null | undefined,
  options: DecidePositionOptions = {},
): PositionDecision {
  if (!remote) return local ? 'keep-local' : 'same'
  if (!local) return 'use-remote'
  if (samePosition(local.position, remote.position)) return 'same'

  const remoteTime = Date.parse(remote.serverModified)
  if (Number.isNaN(remoteTime)) throw new RangeError('serverModified no es una fecha ISO válida')

  if (remote.deviceId === local.deviceId) {
    const skew = Math.max(0, options.ownDeviceSkewMs ?? DEFAULT_OWN_DEVICE_SKEW_MS)
    if (remoteTime <= local.updatedAt + skew) return 'keep-local'
  }
  return remoteTime > local.updatedAt ? 'use-remote' : 'keep-local'
}
