import { describe, expect, it } from 'vitest'
import type { MoonPosition } from '../moonplus/types'
import { decidePosition, samePosition, type LocalPositionState, type RemotePositionState } from './position'

const DESKTOP = '9000000000001'
const PHONE = '1700000000001'
const T = Date.parse('2026-11-22T10:00:00Z')

const pos = (chapter: number, offset: number, over: Partial<MoonPosition> = {}): MoonPosition => ({
  deviceId: PHONE,
  chapter,
  subChapter: 0,
  offset,
  percent: 10,
  ...over,
})

const local = (p: MoonPosition, updatedAt: number): LocalPositionState => ({ position: p, updatedAt, deviceId: DESKTOP })
const remote = (p: MoonPosition, at: number, deviceId = PHONE): RemotePositionState => ({
  position: { ...p, deviceId },
  serverModified: new Date(at).toISOString(),
  deviceId,
})

describe('decidePosition', () => {
  it('móvil más reciente → use-remote', () => {
    expect(decidePosition(local(pos(1, 100), T), remote(pos(3, 50), T + 60_000))).toBe('use-remote')
  })

  it('escritorio más reciente → keep-local', () => {
    expect(decidePosition(local(pos(3, 900), T + 60_000), remote(pos(3, 50), T))).toBe('keep-local')
  })

  it('empate de fechas → keep-local', () => {
    expect(decidePosition(local(pos(1, 1), T), remote(pos(2, 2), T))).toBe('keep-local')
  })

  it('misma posición → same, aunque cambien fecha, porcentaje o dispositivo', () => {
    expect(decidePosition(local(pos(3, 50, { percent: 1 }), T), remote(pos(3, 50, { percent: 99 }), T + 1e9))).toBe('same')
  })

  it('distinta subdivisión no es la misma posición', () => {
    expect(decidePosition(local(pos(3, 50), T), remote(pos(3, 50, { subChapter: 1 }), T + 1))).toBe('use-remote')
  })

  it('remoto escrito por nuestro dispositivo y no más nuevo → keep-local', () => {
    expect(decidePosition(local(pos(4, 10), T), remote(pos(3, 10), T - 1, DESKTOP))).toBe('keep-local')
    expect(decidePosition(local(pos(4, 10), T), remote(pos(3, 10), T, DESKTOP))).toBe('keep-local')
  })

  it('remoto de nuestro dispositivo dentro del margen por defecto (60 s) → keep-local', () => {
    expect(decidePosition(local(pos(4, 10), T), remote(pos(3, 10), T + 1000, DESKTOP))).toBe('keep-local')
  })

  it('remoto de nuestro dispositivo más nuevo que el margen → use-remote', () => {
    expect(decidePosition(local(pos(4, 10), T), remote(pos(3, 10), T + 61_000, DESKTOP))).toBe('use-remote')
    expect(
      decidePosition(local(pos(4, 10), T), remote(pos(3, 10), T + 1000, DESKTOP), { ownDeviceSkewMs: 0 }),
    ).toBe('use-remote')
  })

  it('ownDeviceSkewMs tolera el desfase de reloj con nuestro propio eco', () => {
    const l = local(pos(4, 10), T)
    const r = remote(pos(3, 10), T + 30_000, DESKTOP)
    expect(decidePosition(l, r, { ownDeviceSkewMs: 60_000 })).toBe('keep-local')
    expect(decidePosition(l, remote(pos(3, 10), T + 120_000, DESKTOP), { ownDeviceSkewMs: 60_000 })).toBe('use-remote')
    // El margen no se aplica a otros dispositivos.
    expect(decidePosition(l, remote(pos(3, 10), T + 30_000), { ownDeviceSkewMs: 60_000 })).toBe('use-remote')
  })

  it('sin local → use-remote; sin remoto → keep-local; sin ninguno → same', () => {
    expect(decidePosition(null, remote(pos(1, 1), T))).toBe('use-remote')
    expect(decidePosition(local(pos(1, 1), T), null)).toBe('keep-local')
    expect(decidePosition(undefined, undefined)).toBe('same')
  })

  it('fecha remota no válida → RangeError', () => {
    const r = { ...remote(pos(1, 1), T), serverModified: 'ayer' }
    expect(() => decidePosition(local(pos(2, 2), T), r)).toThrow(RangeError)
  })

  it('acepta el formato de Dropbox sin milisegundos', () => {
    const r = { ...remote(pos(1, 1), T), serverModified: '2026-11-22T10:00:01Z' }
    expect(decidePosition(local(pos(2, 2), T), r)).toBe('use-remote')
  })
})

describe('samePosition', () => {
  it('compara capítulo, subdivisión y offset', () => {
    expect(samePosition(pos(1, 2), pos(1, 2, { percent: 50, deviceId: 'x' }))).toBe(true)
    expect(samePosition(pos(1, 2), pos(1, 3))).toBe(false)
  })
})
