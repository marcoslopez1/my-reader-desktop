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
    const toc = [7, 8, 8, 8, 9]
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
      const m = buildChapterMap([3, 3], 5)
      expect(m.toChapter(3, 5, (e) => (e === 0 ? 100 : 200))).toEqual({ chapter: 0, offset: 0, exact: false })
    })

    it('sección fuera del índice → última entrada anterior, no exacto', () => {
      const m = buildChapterMap([0, 3, 4], 5)
      expect(m.toChapter(2, 50, () => 0)).toEqual({ chapter: 0, offset: 0, exact: false })
    })
  })
})
