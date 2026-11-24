import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { anRecordArb, smallRecordArb } from '../../../tests/unit/helpers/arbitraries'
import { parseAnText, serializeAnText } from '../moonplus/an'
import type { AnRecord } from '../moonplus/types'
import { allocateAnnotationId, annotationKey, annotationKeys, mergeAnnotations, sameAnnotation } from './annotations'

let seq = 0
function rec(over: Partial<AnRecord> = {}): AnRecord {
  seq++
  return {
    id: String(1000 + seq),
    bookTitle: 'La huerta del molino',
    devicePath: '/sdcard/Books/huerta.epub',
    devicePathLower: '/sdcard/books/huerta.epub',
    chapter: 1,
    subChapter: 0,
    offset: seq * 10,
    length: 5,
    color: -28160,
    createdAt: 1700000000000 + seq,
    bookmarkField: '',
    note: '',
    text: `texto ${seq}`,
    flags: ['0', '0', '0'],
    ...over,
  }
}

describe('mergeAnnotations: casos básicos', () => {
  const a = rec()
  const b = rec()
  const c = rec()

  it('sin cambios devuelve los mismos objetos', () => {
    const { merged, conflicts } = mergeAnnotations([a, b], [a, b], [a, b])
    expect(merged).toEqual([a, b])
    expect(merged[0]).toBe(a)
    expect(conflicts).toEqual([])
  })

  it('alta en local', () => {
    const n = rec()
    expect(mergeAnnotations([a], [a, n], [a]).merged).toEqual([a, n])
  })

  it('alta en remoto', () => {
    const n = rec()
    expect(mergeAnnotations([a], [a], [a, n]).merged).toEqual([a, n])
  })

  it('altas en ambos lados: orden remoto y las locales al final', () => {
    const nl = rec()
    const nr = rec()
    const r = mergeAnnotations([a, b], [a, b, nl], [a, nr, b])
    expect(r.merged).toEqual([a, nr, b, nl])
    expect(r.conflicts).toEqual([])
  })

  it('borrado en local', () => {
    expect(mergeAnnotations([a, b, c], [a, c], [a, b, c]).merged).toEqual([a, c])
  })

  it('borrado en remoto', () => {
    expect(mergeAnnotations([a, b, c], [a, b, c], [b, c]).merged).toEqual([b, c])
  })

  it('borrado en ambos', () => {
    const r = mergeAnnotations([a, b, c], [a, c], [a, c, rec({ id: '7' })])
    expect(r.merged.map((x) => x.id)).toEqual([a.id, c.id, '7'])
  })

  it('borrado local + modificado en remoto → se conserva el remoto con conflicto', () => {
    const b2 = { ...b, note: 'nota del móvil' }
    const r = mergeAnnotations([a, b], [a, rec()], [a, b2])
    expect(r.merged).toContain(b2)
    expect(r.conflicts).toEqual([expect.objectContaining({ kind: 'deleted-local-modified-remote', remote: b2, resolved: b2 })])
  })

  it('borrado remoto + modificado en local → se conserva el local con conflicto', () => {
    const b2 = { ...b, color: -256 }
    const r = mergeAnnotations([a, b], [a, b2], [a, rec()])
    expect(r.merged).toContain(b2)
    expect(r.conflicts).toEqual([expect.objectContaining({ kind: 'deleted-remote-modified-local', local: b2 })])
  })

  it('modificado solo en local', () => {
    const a2 = { ...a, note: 'nota del escritorio' }
    const r = mergeAnnotations([a, b], [a2, b], [a, b, c])
    expect(r.merged).toEqual([a2, b, c])
    expect(r.merged[0]).toBe(a2)
  })

  it('modificado solo en remoto', () => {
    const a2 = { ...a, note: 'nota del móvil' }
    const r = mergeAnnotations([a, b], [a, b, c], [a2, b])
    expect(r.merged).toEqual([a2, b, c])
  })

  it('modificado en ambos, campos distintos → se combinan sin conflicto', () => {
    const al = { ...a, color: -256 }
    const ar = { ...a, note: 'nota del móvil' }
    const r = mergeAnnotations([a, b], [al, b, c], [ar, b])
    expect(r.merged[0]).toEqual({ ...a, color: -256, note: 'nota del móvil' })
    expect(r.conflicts).toEqual([])
  })

  it('modificado en ambos el mismo campo → gana el remoto y se informa', () => {
    const al = { ...a, note: 'escritorio', color: -256 }
    const ar = { ...a, note: 'móvil' }
    const r = mergeAnnotations([a, b], [al, b, c], [ar, b])
    expect(r.merged[0]).toEqual({ ...a, note: 'móvil', color: -256 })
    expect(r.conflicts).toHaveLength(1)
    expect(r.conflicts[0]).toMatchObject({ kind: 'modified-both', fields: ['note'], local: al, remote: ar })
  })

  it('modificado en ambos igual → sin conflicto', () => {
    const a2 = { ...a, note: 'igual' }
    const r = mergeAnnotations([a, b], [{ ...a2 }, b, c], [a2, b])
    expect(r.merged[0]).toBe(a2)
    expect(r.conflicts).toEqual([])
  })

  it('misma alta en ambos con contenido distinto → gana remoto + conflicto added-both', () => {
    const n = rec()
    const nl = { ...n, note: 'local' }
    const nr = { ...n, note: 'remota' }
    const r = mergeAnnotations([a], [a, nl, b], [a, nr])
    expect(r.merged).toEqual([a, nr, b])
    expect(r.conflicts[0]).toMatchObject({ kind: 'added-both', fields: ['note'] })
  })
})

describe('mergeAnnotations: IDs que chocan entre dispositivos', () => {
  const a = rec({ id: '50' })

  it('mismo ID con distinta fecha de creación son anotaciones distintas', () => {
    const desk = rec({ id: '51', offset: 5, createdAt: 1 })
    const phone = rec({ id: '51', offset: 900, createdAt: 2 })
    expect(annotationKey(desk)).not.toBe(annotationKey(phone))
    const r = mergeAnnotations([a], [a, desk], [a, phone])
    expect(r.merged).toHaveLength(3)
    expect(r.merged[1]).toBe(phone)
    // La alta local se renumera para no repetir el ID del móvil.
    expect(r.renumbered).toEqual([{ from: '51', to: '52', record: { ...desk, id: '52' } }])
    expect(r.merged[2]).toEqual({ ...desk, id: '52' })
  })

  it('no renumera si el choque no es con una alta remota', () => {
    const desk = rec({ id: '50', createdAt: 99 })
    const r = mergeAnnotations([a], [a, desk], [a, rec({ id: '60' })])
    expect(r.renumbered).toEqual([])
  })

  it('duplicados exactos dentro de un mismo lado se distinguen por orden', () => {
    const r = mergeAnnotations([a], [a, a], [a])
    expect(r.merged).toEqual([a, a])
  })
})

describe('mergeAnnotations: estabilidad de la serialización', () => {
  it('un .an sin cambios se vuelve a escribir idéntico tras la fusión', () => {
    const records = [rec(), rec(), rec()]
    const text = serializeAnText({ header: '1', settings: ['indent:false'], records })
    const file = parseAnText(text)
    const extra = rec()
    const r = mergeAnnotations(file.records, [...file.records, extra], file.records)
    const out = serializeAnText({ ...file, records: r.merged })
    expect(out.startsWith(text.slice(0, -1))).toBe(true)
    expect(serializeAnText({ ...file, records: mergeAnnotations(file.records, file.records, file.records).merged })).toBe(text)
  })

  it('rawNumeric viaja con el valor del lado elegido', () => {
    const base = { ...rec(), length: 7, rawNumeric: { length: '007' } }
    const local = { ...base, note: 'n' }
    const remote = { ...base, color: -256 }
    const r = mergeAnnotations([base], [local], [remote])
    expect(r.merged[0]).toEqual({ ...base, note: 'n', color: -256 })
  })
})

describe('allocateAnnotationId', () => {
  it('máximo + 1, ignorando IDs no numéricos', () => {
    expect(allocateAnnotationId([rec({ id: '1775' }), rec({ id: '1813' }), rec({ id: 'x' })])).toBe('1814')
  })
  it('lista vacía → "1"', () => {
    expect(allocateAnnotationId([])).toBe('1')
  })
  it('minId si es mayor', () => {
    expect(allocateAnnotationId([rec({ id: '5' })], { minId: 2000 })).toBe('2000')
    expect(allocateAnnotationId([rec({ id: '5000' })], { minId: '2000' })).toBe('5001')
  })
  it('IDs mayores que 2^53', () => {
    expect(allocateAnnotationId([rec({ id: '9007199254740993' })])).toBe('9007199254740994')
  })
})

// ---------- Propiedades ----------

const listArb = fc.array(smallRecordArb, { maxLength: 8 })

/** Deriva una versión de `base` con borrados, cambios y altas. */
function derived(base: AnRecord[]): fc.Arbitrary<AnRecord[]> {
  return fc
    .tuple(
      fc.array(fc.constantFrom<'keep' | 'drop' | 'edit'>('keep', 'drop', 'edit'), { minLength: base.length, maxLength: base.length }),
      fc.array(fc.constantFrom('', 'nota', 'otra nota', 'cambio'), { minLength: base.length, maxLength: base.length }),
      fc.array(smallRecordArb, { maxLength: 3 }),
    )
    .map(([ops, notes, adds]) => {
      const out: AnRecord[] = []
      base.forEach((r, i) => {
        if (ops[i] === 'keep') out.push(r)
        else if (ops[i] === 'edit') out.push({ ...r, note: notes[i]! })
      })
      return [...out, ...adds]
    })
}

const scenarioArb = listArb.chain((base) => fc.tuple(fc.constant(base), derived(base), derived(base)))

describe('mergeAnnotations (propiedades)', () => {
  it('base == local → resultado = remoto', () => {
    fc.assert(
      fc.property(listArb, listArb, (base, remote) => {
        const r = mergeAnnotations(base, [...base], remote)
        expect(r.merged).toEqual(remote)
        expect(r.conflicts).toEqual([])
      }),
    )
  })

  it('base == remoto → resultado = local', () => {
    fc.assert(
      fc.property(listArb, listArb, (base, local) => {
        expect(mergeAnnotations(base, local, [...base]).merged).toEqual(local)
      }),
    )
  })

  it('idempotente: merge(b, x, x) == x', () => {
    fc.assert(
      fc.property(listArb, listArb, (base, x) => {
        const r = mergeAnnotations(base, x, x)
        expect(r.merged).toEqual(x)
        expect(r.conflicts).toEqual([])
      }),
    )
  })

  it('también con registros arbitrarios (unicode, enteros grandes)', () => {
    fc.assert(
      fc.property(fc.array(anRecordArb, { maxLength: 4 }), fc.array(anRecordArb, { maxLength: 4 }), (base, x) => {
        expect(mergeAnnotations(base, x, x).merged).toEqual(x)
        expect(mergeAnnotations(base, base, x).merged).toEqual(x)
      }),
    )
  })

  it('no se pierde nada en silencio', () => {
    fc.assert(
      fc.property(scenarioArb, ([base, local, remote]) => {
        const r = mergeAnnotations(base, local, remote)
        const byKey = (list: AnRecord[]): Map<string, AnRecord> => {
          const keys = annotationKeys(list)
          return new Map(list.map((x, i) => [keys[i]!, x]))
        }
        const B = byKey(base)
        const mergedIdentities = new Set(r.merged.map(annotationKey))
        const renumberedIdentities = new Set(r.renumbered.map((x) => annotationKey({ ...x.record, id: x.from })))
        const conflictRecs = new Set(r.conflicts.flatMap((c) => [c.local, c.remote].filter(Boolean)))
        const check = (side: AnRecord[], other: AnRecord[]): void => {
          const O = byKey(other)
          for (const [k, x] of byKey(side)) {
            const id = annotationKey(x)
            if (mergedIdentities.has(id) || renumberedIdentities.has(id) || conflictRecs.has(x)) continue
            // Si no está, solo puede ser un borrado legítimo: estaba en base, el otro lado lo
            // borró y este lado no lo modificó.
            const b = B.get(k)
            expect(b).toBeDefined()
            expect(O.has(k)).toBe(false)
            expect(sameAnnotation(b!, x)).toBe(true)
          }
        }
        check(local, remote)
        check(remote, local)
      }),
      { numRuns: 300 },
    )
  })

  it('todo registro del resultado viene de local o remoto (salvo fusiones campo a campo y renumerados)', () => {
    fc.assert(
      fc.property(scenarioArb, ([base, local, remote]) => {
        const r = mergeAnnotations(base, local, remote)
        const known = new Set([...local, ...remote, ...r.renumbered.map((x) => x.record)])
        for (const m of r.merged) {
          if (known.has(m)) continue
          // Fusión campo a campo: tiene que compartir identidad con algo de ambos lados.
          expect(local.some((l) => annotationKey(l) === annotationKey(m))).toBe(true)
          expect(remote.some((x) => annotationKey(x) === annotationKey(m))).toBe(true)
        }
      }),
      { numRuns: 300 },
    )
  })

  it('el resultado no tiene IDs repetidos entre altas locales y remotas', () => {
    fc.assert(
      fc.property(scenarioArb, ([base, local, remote]) => {
        const r = mergeAnnotations(base, local, remote)
        const baseKeys = new Set(base.map(annotationKey))
        const remoteAdded = new Set(remote.filter((x) => !baseKeys.has(annotationKey(x))).map((x) => x.id))
        const remoteKeys = new Set(remote.map(annotationKey))
        const localAdded = r.merged.filter((m) => !remoteKeys.has(annotationKey(m)) && !baseKeys.has(annotationKey(m)))
        for (const m of localAdded) expect(remoteAdded.has(m.id)).toBe(false)
      }),
      { numRuns: 300 },
    )
  })
})
