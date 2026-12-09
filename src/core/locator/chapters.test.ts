import { buildChapterMap } from './chapters'

describe('buildChapterMap (capítulo de Moon+ = entrada del índice)', () => {
  it('forma del EPUB real: el capítulo 3 es la entrada 3, que apunta a la sección 5', () => {
    const map = buildChapterMap([0, 3, 4, 5, 6, 7, 7, 8, 9], 10)
    expect(map.count).toBe(9)
    expect(map.locate(3)).toEqual({ section: 5, entry: 3 })
    // Dos entradas en la misma sección son dos capítulos distintos.
    expect(map.locate(5)).toEqual({ section: 7, entry: 5 })
    expect(map.locate(6)).toEqual({ section: 7, entry: 6 })
    expect(map.locate(7)).toEqual({ section: 8, entry: 7 })
  })

  it('forma del MOBI real: varias entradas por sección', () => {
    const toc = [0, 1, 2, 3, 4, 4, 4, 4, 5, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7, 7, 8, 8, 8, 8, 8, 8, 8, 8, 8]
    const map = buildChapterMap(toc, 55)
    expect(map.locate(22)).toEqual({ section: 8, entry: 22 })
    expect(map.locate(25)).toEqual({ section: 8, entry: 25 })
  })

  it('portada fuera del índice: las secciones antes de la primera entrada son capítulos propios', () => {
    // Forma del EPUB real (09/12/2026): spine = portada, portadilla, …; el índice empieza en la
    // sección 1. El capítulo 70 de Moon+ es la entrada 69, que apunta a la sección 72.
    const toc = [1, ...Array.from({ length: 106 }, (_, i) => i + 4)]
    const map = buildChapterMap(toc, 111)
    expect(map.leading).toBe(1)
    expect(map.count).toBe(108)
    expect(map.locate(0)).toEqual({ section: 0, entry: null })
    expect(map.locate(1)).toEqual({ section: 1, entry: 0 })
    expect(map.locate(70)).toEqual({ section: 72, entry: 69 })
    expect(map.locate(107)).toEqual({ section: 109, entry: 106 })
    expect(map.locate(108)).toBeNull()
  })

  it('con secciones iniciales, toChapter y locate siguen siendo inversos', () => {
    const map = buildChapterMap([2, 3, 3, 5], 6)
    const at = (e: number) => (e === 2 ? 50 : 0)
    expect(map.toChapter(0, 7, at)).toEqual({ chapter: 0, offset: 7, exact: true })
    expect(map.toChapter(1, 7, at)).toEqual({ chapter: 1, offset: 7, exact: true })
    expect(map.toChapter(2, 7, at)).toEqual({ chapter: 2, offset: 7, exact: true })
    expect(map.toChapter(3, 60, at)).toEqual({ chapter: 4, offset: 10, exact: true })
    for (const [section, off] of [[0, 3], [1, 0], [2, 9], [3, 10], [3, 70], [5, 1]] as const) {
      const { chapter, offset } = map.toChapter(section, off, at)
      const hit = map.locate(chapter)!
      expect(hit.section).toBe(section)
      expect((hit.entry == null ? 0 : at(hit.entry)) + offset).toBe(off)
    }
  })

  it('capítulos fuera de rango o entradas sin sección → null', () => {
    const map = buildChapterMap([0, null, 2], 3)
    expect(map.locate(3)).toBeNull()
    expect(map.locate(-1)).toBeNull()
    expect(map.locate(1.5)).toBeNull()
    expect(map.locate(1)).toBeNull()
    expect(map.locate(2)).toEqual({ section: 2, entry: 2 })
  })

  it('sin índice: capítulo = sección y el offset cuenta desde el principio', () => {
    const map = buildChapterMap([], 4)
    expect(map.fromToc).toBe(false)
    expect(map.count).toBe(4)
    expect(map.locate(2)).toEqual({ section: 2, entry: null })
    expect(map.toChapter(3, 120, () => 0)).toEqual({ chapter: 3, offset: 120, exact: true })
  })

  it('un índice que no resuelve nada se trata como si no hubiera índice', () => {
    expect(buildChapterMap([null, 99, -1], 3).fromToc).toBe(false)
  })

  describe('toChapter (camino inverso, para escribir el .po)', () => {
    // Sección 8 con tres entradas: anclas en 0, 20 y 16830.
    const toc = [0, 8, 8, 8, 9]
    const anchors: Record<number, number> = { 1: 0, 2: 20, 3: 16830 }
    const map = buildChapterMap(toc, 10)
    const at = (e: number) => anchors[e] ?? 0

    it('elige la última entrada cuya ancla está antes del punto', () => {
      expect(map.toChapter(8, 10, at)).toEqual({ chapter: 1, offset: 10, exact: true })
      expect(map.toChapter(8, 215, at)).toEqual({ chapter: 2, offset: 195, exact: true })
      expect(map.toChapter(8, 20454, at)).toEqual({ chapter: 3, offset: 3624, exact: true })
    })

    it('ida y vuelta: locate(toChapter(...)) vuelve a la misma sección', () => {
      for (const off of [0, 19, 20, 5000, 16830, 40000]) {
        const { chapter, offset } = map.toChapter(8, off, at)
        expect(map.locate(chapter)!.section).toBe(8)
        expect(at(chapter) + offset).toBe(off)
      }
    })

    it('texto antes de la primera ancla de la sección → primera entrada, no exacto', () => {
      const m = buildChapterMap([0, 3, 3], 5)
      expect(m.toChapter(3, 5, (e) => (e === 1 ? 100 : 200))).toEqual({ chapter: 1, offset: 0, exact: false })
    })

    it('sección fuera del índice → última entrada anterior, no exacto', () => {
      const m = buildChapterMap([0, 3, 4], 5)
      expect(m.toChapter(2, 50, () => 0)).toEqual({ chapter: 0, offset: 0, exact: false })
    })
  })
})
