/**
 * Utilidades de bajo nivel compartidas por los parsers: zlib (fflate) y UTF-8.
 * Sin dependencias de Node ni de Electron: funciona en el proceso principal, en el renderer
 * y en los tests.
 */
import { unzlibSync, zlibSync } from 'fflate'
import { MoonFormatError, type MoonFileKind } from './errors'

const encoder = new TextEncoder()

/** Descomprime un flujo zlib (cabecera `78 xx`). Lanza `MoonFormatError` si no es zlib válido. */
export function inflateZlib(bytes: Uint8Array, file: MoonFileKind): Uint8Array {
  if (bytes.length < 2 || (bytes[0]! & 0x0f) !== 8 || ((bytes[0]! << 8) | bytes[1]!) % 31 !== 0) {
    throw new MoonFormatError(file, 'no es un flujo zlib válido (cabecera incorrecta)')
  }
  try {
    return unzlibSync(bytes)
  } catch (cause) {
    throw new MoonFormatError(file, 'datos zlib corruptos', { cause })
  }
}

/**
 * Comprime con zlib, nivel 6: la cabecera resultante es `78 9C`, igual que la de Moon+
 * (`java.util.zip.Deflater` por defecto). Los bytes comprimidos no son idénticos a los de
 * Moon+ (otro compresor), pero el contenido descomprimido sí.
 */
export function deflateZlib(bytes: Uint8Array): Uint8Array {
  return zlibSync(bytes, { level: 6 })
}

/** Decodifica UTF-8 estricto, sin quitar el BOM (para que el round-trip sea exacto). */
export function decodeUtf8(bytes: Uint8Array, file: MoonFileKind): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch (cause) {
    throw new MoonFormatError(file, 'el contenido no es UTF-8 válido', { cause })
  }
}

export function encodeUtf8(text: string): Uint8Array {
  return encoder.encode(text)
}
