/**
 * Colores de subrayado de Moon+ Reader. Moon+ guarda el color como un entero ARGB de 32 bits
 * **con signo** (un `int` de Java): `-28160` = `0xFFFF9200` (naranja). Aquí se guardan igual,
 * para que la sincronización no tenga que convertir nada.
 */
export interface HighlightColor {
  /** Clave del nombre en `i18n/messages.ts` (`colors`). */
  id: 'naranja' | 'amarillo' | 'verde' | 'azul' | 'rosa'
  name: string
  /** ARGB con signo, como lo escribe Moon+. */
  argb: number
}

/** Convierte `0xAARRGGBB` (sin signo) al entero con signo que usa Moon+. */
export const toSignedArgb = (unsigned: number): number => unsigned | 0
/** Convierte el entero con signo de Moon+ a `0xAARRGGBB` sin signo. */
export const toUnsignedArgb = (signed: number): number => signed >>> 0

export const MOON_COLORS: readonly HighlightColor[] = [
  // Ojo: -28160 es 0xFFFF9200 (no 0xFFFF9100, que sería -28416). Se usa el valor real de Moon+.
  { id: 'naranja', name: 'Naranja', argb: -28160 }, // 0xFFFF9200, el predeterminado de Moon+
  { id: 'amarillo', name: 'Amarillo', argb: toSignedArgb(0xffffeb3b) },
  { id: 'verde', name: 'Verde', argb: toSignedArgb(0xff8bc34a) },
  { id: 'azul', name: 'Azul', argb: toSignedArgb(0xff42a5f5) },
  { id: 'rosa', name: 'Rosa', argb: toSignedArgb(0xffec407a) },
]

export const DEFAULT_COLOR = MOON_COLORS[0]!.argb

/** `rgba(r, g, b, a)` para CSS/SVG a partir del ARGB con signo. */
export function argbToCss(signed: number): string {
  const u = toUnsignedArgb(signed)
  const a = ((u >>> 24) & 0xff) / 255
  const r = (u >>> 16) & 0xff
  const g = (u >>> 8) & 0xff
  const b = u & 0xff
  return `rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})`
}

export function colorName(signed: number): string {
  return MOON_COLORS.find((c) => c.argb === signed)?.name ?? 'Personalizado'
}
