// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { argbToCss, DEFAULT_COLOR, MOON_COLORS, toSignedArgb, toUnsignedArgb } from './colors'
import { bookKeyOf, LocalAnnotationStore, type NewAnnotation } from './store'

const hl = (over: Partial<NewAnnotation> = {}): NewAnnotation => ({
  kind: 'highlight',
  cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:5)',
  sectionIndex: 1,
  charOffset: 10,
  length: 5,
  text: 'hola!',
  color: DEFAULT_COLOR,
  note: '',
  ...over,
})

describe('colores de Moon+', () => {
  it('naranja es -28160 = 0xFFFF9200 (el valor que escribe Moon+)', () => {
    expect(DEFAULT_COLOR).toBe(-28160)
    expect(toUnsignedArgb(-28160)).toBe(0xffff9200)
    expect(toSignedArgb(0xffff9200)).toBe(-28160)
    expect(toSignedArgb(0xffff9100)).toBe(-28416)
  })
  it('todos son ARGB opacos con signo', () => {
    for (const c of MOON_COLORS) {
      expect(c.argb).toBeLessThan(0)
      expect(toUnsignedArgb(c.argb) >>> 24).toBe(0xff)
    }
  })
  it('convierte a CSS', () => {
    expect(argbToCss(-28160)).toBe('rgba(255, 146, 0, 1)')
    expect(argbToCss(toSignedArgb(0x80112233))).toBe('rgba(17, 34, 51, 0.502)')
  })
})

describe('LocalAnnotationStore', () => {
  beforeEach(() => localStorage.clear())

  it('clave de libro = nombre en minúsculas', () => {
    expect(bookKeyOf('Cartas II.EPUB')).toBe('cartas ii.epub')
  })

  it('añade, lista ordenado, actualiza y borra', async () => {
    let t = 1000
    const store = new LocalAnnotationStore({ now: () => t++ })
    const b = await store.add('libro', hl({ sectionIndex: 2, charOffset: 0 }))
    const a = await store.add('libro', hl({ sectionIndex: 1, charOffset: 50 }))
    const c = await store.add('libro', hl({ sectionIndex: 1, charOffset: 5, kind: 'bookmark', length: 0 }))
    expect((await store.list('libro')).map((x) => x.id)).toEqual([c.id, a.id, b.id])
    expect(a.createdAt).toBe(1001)

    const up = await store.update('libro', a.id, { note: 'mi nota', color: MOON_COLORS[2]!.argb })
    expect(up?.note).toBe('mi nota')
    expect(up?.updatedAt).toBeGreaterThan(up!.createdAt)
    expect(await store.update('libro', 'no-existe', { note: 'x' })).toBeNull()

    expect(await store.remove('libro', b.id)).toBe(true)
    expect(await store.remove('libro', b.id)).toBe(false)
    expect((await store.list('libro')).length).toBe(2)
    expect(await store.list('otro')).toEqual([])
  })

  it('persiste en localStorage por libro', async () => {
    const s1 = new LocalAnnotationStore()
    const a = await s1.add('uno.epub', hl({ note: 'nota' }))
    await s1.add('dos.epub', hl())
    const s2 = new LocalAnnotationStore()
    expect(await s2.list('uno.epub')).toEqual([a])
    expect((await s2.list('dos.epub')).length).toBe(1)
  })

  it('sin persistencia no toca localStorage', async () => {
    const s = new LocalAnnotationStore({ persist: false })
    await s.add('x', hl())
    expect(localStorage.length).toBe(0)
  })

  it('ignora datos corruptos', async () => {
    localStorage.setItem('myreader:annotations:roto', JSON.stringify([{ id: 1 }, null, hl({}) /* sin id */]))
    expect(await new LocalAnnotationStore().list('roto')).toEqual([])
  })

  it('avisa a los suscriptores', async () => {
    const s = new LocalAnnotationStore({ persist: false })
    const fn = vi.fn()
    const off = s.subscribe('x', fn)
    await s.add('x', hl())
    expect(fn).toHaveBeenCalledTimes(1)
    expect(fn.mock.calls[0]![0]).toHaveLength(1)
    await s.add('y', hl())
    expect(fn).toHaveBeenCalledTimes(1)
    off()
    await s.add('x', hl())
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('respeta un id dado (para la sincronización)', async () => {
    const s = new LocalAnnotationStore({ persist: false })
    await s.add('x', hl({ id: '1775', createdAt: 5 }))
    await s.add('x', hl({ id: '1775', createdAt: 5, note: 'nueva' }))
    const list = await s.list('x')
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: '1775', createdAt: 5, note: 'nueva' })
  })
})
