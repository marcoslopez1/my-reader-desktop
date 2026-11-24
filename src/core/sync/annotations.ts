/**
 * Fusión a tres vías de las anotaciones de un `.an`.
 *
 * - `base`: los registros de la última sincronización correcta (lo que ambos lados conocían).
 * - `local`: lo que hay ahora en la app de escritorio.
 * - `remote`: lo que hay ahora en el `.an` de Dropbox (escrito por Moon+).
 *
 * ## Identidad de un registro
 *
 * El ID de Moon+ (línea 0) es un contador del dispositivo, así que el escritorio y el móvil
 * pueden asignar el mismo ID a anotaciones distintas creadas a la vez. Por eso la identidad
 * (`annotationKey`) es la combinación de:
 *
 *   id + createdAt + chapter + subChapter + offset
 *
 * Dos anotaciones distintas con el mismo ID casi nunca coinciden además en el milisegundo de
 * creación y en la posición. Si un lado cambiara alguno de esos campos al editar (no lo hemos
 * visto en Moon+), la fusión lo trata como borrado + alta: no se pierde nada, como mucho se
 * reporta un conflicto o aparece duplicada. Si un mismo lado contiene dos registros con la misma
 * identidad, se distinguen por su orden de aparición.
 *
 * ## Reglas
 *
 * | base | local | remoto | resultado |
 * |---|---|---|---|
 * | – | A | – | alta local: A |
 * | – | – | B | alta remota: B |
 * | – | A | B | iguales → B; distintos → B + conflicto `added-both` |
 * | X | X | – | borrado remoto: se borra |
 * | X | A≠X | – | se conserva A + conflicto `deleted-remote-modified-local` |
 * | X | – | X | borrado local: se borra |
 * | X | – | B≠X | se conserva B + conflicto `deleted-local-modified-remote` |
 * | X | – | – | se borra |
 * | X | A | B | campo a campo: gana el lado que cambió; si ambos cambiaron el mismo campo de forma distinta, gana el remoto + conflicto `modified-both` |
 *
 * ## Orden y estabilidad
 *
 * - Si un lado no cambió respecto a `base`, el resultado es exactamente el otro lado.
 * - Si no, se sigue el orden del remoto (el fichero de Moon+) y se añaden al final, en orden
 *   local, los registros que solo vienen del lado local.
 * - Los registros sin cambios se devuelven como el mismo objeto de entrada (no copias), así que
 *   al volver a serializar el fichero no cambia.
 * - Las altas locales cuyo ID coincide con el de una alta remota se renumeran con
 *   `allocateAnnotationId` (se informa en `renumbered`).
 */
import type { AnRecord } from '../moonplus/types'

/** Campos con contenido de un registro (todo menos los metadatos de formato). */
export const ANNOTATION_FIELDS = [
  'id',
  'bookTitle',
  'devicePath',
  'devicePathLower',
  'chapter',
  'subChapter',
  'offset',
  'length',
  'color',
  'createdAt',
  'bookmarkField',
  'note',
  'text',
  'flags',
] as const satisfies readonly (keyof AnRecord)[]

export type AnnotationField = (typeof ANNOTATION_FIELDS)[number]

export type AnnotationConflictKind =
  /** Ambos lados modificaron el mismo registro de forma distinta. Gana el remoto en los campos en disputa. */
  | 'modified-both'
  /** Se borró en local pero se modificó en remoto. Se conserva la versión remota. */
  | 'deleted-local-modified-remote'
  /** Se borró en remoto pero se modificó en local. Se conserva la versión local. */
  | 'deleted-remote-modified-local'
  /** Ambos lados añadieron un registro con la misma identidad y contenido distinto. Gana el remoto. */
  | 'added-both'

export interface AnnotationConflict {
  kind: AnnotationConflictKind
  /** Identidad del registro (ver `annotationKey`). */
  key: string
  base?: AnRecord
  local?: AnRecord
  remote?: AnRecord
  /** Registro que quedó en `merged`. */
  resolved: AnRecord
  /** Campos en los que ambos lados discrepaban (solo `modified-both` y `added-both`). */
  fields?: AnnotationField[]
}

export interface AnnotationRenumber {
  /** ID original de la alta local. */
  from: string
  /** ID nuevo asignado. */
  to: string
  /** Registro ya renumerado (el que está en `merged`). */
  record: AnRecord
}

export interface MergeAnnotationsResult {
  merged: AnRecord[]
  conflicts: AnnotationConflict[]
  renumbered: AnnotationRenumber[]
}

/** Identidad base de un registro: id + createdAt + chapter + subChapter + offset. */
export function annotationKey(rec: AnRecord): string {
  return [rec.id, rec.createdAt, rec.chapter, rec.subChapter, rec.offset].join('\u0000')
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => x === b[i])
  return Object.is(a, b) || a === b
}

function sameRaw(a: AnRecord, b: AnRecord): boolean {
  const ra = a.rawNumeric ?? {}
  const rb = b.rawNumeric ?? {}
  const keys = new Set([...Object.keys(ra), ...Object.keys(rb)]) as Set<keyof typeof ra>
  for (const k of keys) if (ra[k] !== rb[k]) return false
  return true
}

/** `true` si dos registros tienen el mismo contenido (se serializarían igual). */
export function sameAnnotation(a: AnRecord, b: AnRecord): boolean {
  if (a === b) return true
  return ANNOTATION_FIELDS.every((f) => sameValue(a[f], b[f])) && sameRaw(a, b)
}

/**
 * Claves únicas de una lista, en el mismo orden: `annotationKey` y, si esa identidad ya apareció
 * antes en la lista, un sufijo con su nº de aparición.
 */
export function annotationKeys(list: AnRecord[]): string[] {
  const counts = new Map<string, number>()
  return list.map((rec) => {
    const base = annotationKey(rec)
    const n = counts.get(base) ?? 0
    counts.set(base, n + 1)
    return n === 0 ? base : `${base}\u0000#${n}`
  })
}

function keyed(list: AnRecord[]): Map<string, AnRecord> {
  const keys = annotationKeys(list)
  return new Map(list.map((rec, i) => [keys[i]!, rec]))
}

function sameList(a: AnRecord[], b: AnRecord[]): boolean {
  return a.length === b.length && a.every((r, i) => sameAnnotation(r, b[i]!))
}

/** Fusión campo a campo de un registro modificado en ambos lados. */
function mergeFields(base: AnRecord, local: AnRecord, remote: AnRecord): { rec: AnRecord; disputed: AnnotationField[] } {
  const disputed: AnnotationField[] = []
  const rec: AnRecord = { ...remote }
  for (const f of ANNOTATION_FIELDS) {
    const lChanged = !sameValue(base[f], local[f])
    const rChanged = !sameValue(base[f], remote[f])
    if (lChanged && !rChanged) (rec as unknown as Record<string, unknown>)[f] = local[f]
    else if (lChanged && rChanged && !sameValue(local[f], remote[f])) disputed.push(f)
  }
  // rawNumeric acompaña al valor numérico del lado del que se tomó.
  const raw: NonNullable<AnRecord['rawNumeric']> = {}
  for (const f of ['chapter', 'subChapter', 'offset', 'length', 'color', 'createdAt'] as const) {
    const src = sameValue(rec[f], remote[f]) ? remote : local
    const v = src.rawNumeric?.[f]
    if (v !== undefined) raw[f] = v
  }
  delete rec.rawNumeric
  if (Object.keys(raw).length > 0) rec.rawNumeric = raw
  if (sameAnnotation(rec, remote)) return { rec: remote, disputed }
  if (sameAnnotation(rec, local)) return { rec: local, disputed }
  return { rec, disputed }
}

function differingFields(a: AnRecord, b: AnRecord): AnnotationField[] {
  return ANNOTATION_FIELDS.filter((f) => !sameValue(a[f], b[f]))
}

/**
 * Fusiona las anotaciones de tres versiones de un `.an`. Ver las reglas en la cabecera del módulo.
 */
export function mergeAnnotations(base: AnRecord[], local: AnRecord[], remote: AnRecord[]): MergeAnnotationsResult {
  if (sameList(base, local)) return { merged: [...remote], conflicts: [], renumbered: [] }
  if (sameList(base, remote)) return { merged: [...local], conflicts: [], renumbered: [] }

  const B = keyed(base)
  const L = keyed(local)
  const R = keyed(remote)
  const conflicts: AnnotationConflict[] = []
  const merged: AnRecord[] = []

  // 1) En el orden del remoto.
  for (const [key, r] of R) {
    const b = B.get(key)
    const l = L.get(key)
    if (b === undefined) {
      if (l === undefined || sameAnnotation(l, r)) merged.push(r)
      else {
        merged.push(r)
        conflicts.push({ kind: 'added-both', key, local: l, remote: r, resolved: r, fields: differingFields(l, r) })
      }
      continue
    }
    if (l === undefined) {
      if (!sameAnnotation(b, r)) {
        merged.push(r)
        conflicts.push({ kind: 'deleted-local-modified-remote', key, base: b, remote: r, resolved: r })
      }
      continue
    }
    const lChanged = !sameAnnotation(b, l)
    const rChanged = !sameAnnotation(b, r)
    if (!lChanged) merged.push(r)
    else if (!rChanged) merged.push(l)
    else if (sameAnnotation(l, r)) merged.push(r)
    else {
      const { rec, disputed } = mergeFields(b, l, r)
      merged.push(rec)
      if (disputed.length > 0) {
        conflicts.push({ kind: 'modified-both', key, base: b, local: l, remote: r, resolved: rec, fields: disputed })
      }
    }
  }

  // 2) Lo que solo está en local, en orden local.
  const localOnly: AnRecord[] = []
  for (const [key, l] of L) {
    if (R.has(key)) continue
    const b = B.get(key)
    if (b === undefined) localOnly.push(l)
    else if (!sameAnnotation(b, l)) {
      merged.push(l)
      conflicts.push({ kind: 'deleted-remote-modified-local', key, base: b, local: l, resolved: l })
    }
  }

  // 3) Renumerar altas locales cuyo ID choque con una alta remota.
  const remoteAddedIds = new Set<string>()
  for (const [key, r] of R) if (!B.has(key)) remoteAddedIds.add(r.id)
  const renumbered: AnnotationRenumber[] = []
  const all = [...merged, ...localOnly]
  for (const l of localOnly) {
    if (remoteAddedIds.has(l.id)) {
      const to = allocateAnnotationId(all)
      const record: AnRecord = { ...l, id: to }
      all.push(record)
      renumbered.push({ from: l.id, to, record })
      merged.push(record)
    } else merged.push(l)
  }

  return { merged, conflicts, renumbered }
}

export interface AllocateIdOptions {
  /**
   * ID mínimo a devolver. Útil para pasar el mayor ID visto en todos los `.an` de la biblioteca,
   * ya que en Moon+ los IDs parecen un contador global (de su base de datos), no por libro.
   */
  minId?: number | string | bigint
}

/**
 * Devuelve un ID nuevo para una anotación: el mayor ID numérico existente + 1 (o `minId` si es
 * mayor). Los IDs no numéricos se ignoran; sin ninguno, devuelve `"1"`. Usa `BigInt`, así que
 * funciona con IDs mayores que 2^53.
 */
export function allocateAnnotationId(existing: AnRecord[], options: AllocateIdOptions = {}): string {
  let max = 0n
  for (const rec of existing) {
    if (/^\d+$/.test(rec.id)) {
      const n = BigInt(rec.id)
      if (n > max) max = n
    }
  }
  let next = max + 1n
  if (options.minId !== undefined) {
    const min = BigInt(options.minId)
    if (min > next) next = min
  }
  return next.toString()
}
