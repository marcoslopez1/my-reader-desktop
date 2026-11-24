/**
 * Acceso a `localStorage` con prefijo y JSON. Nunca lanza: si el valor guardado está corrupto
 * o el almacenamiento no está disponible, devuelve el valor por defecto.
 */
const PREFIX = 'myreader:'

/** Claves guardadas (sin el prefijo de la app) que empiezan por `prefix`. */
export function keysWithPrefix(prefix: string): string[] {
  const out: string[] = []
  const ls = globalThis.localStorage
  if (!ls) return out
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i)
    if (k?.startsWith(PREFIX + prefix)) out.push(k.slice(PREFIX.length))
  }
  return out
}

export function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(PREFIX + key)
    if (raw == null) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function writeJSON(key: string, value: unknown): void {
  try {
    globalThis.localStorage?.setItem(PREFIX + key, JSON.stringify(value))
  } catch (e) {
    console.warn(`No se pudo guardar "${key}" en localStorage`, e)
  }
}

export function removeKey(key: string): void {
  try {
    globalThis.localStorage?.removeItem(PREFIX + key)
  } catch {
    /* sin almacenamiento: nada que borrar */
  }
}

/** Mensaje legible de un error de IPC (Electron antepone "Error invoking remote method…"). */
export function errorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
