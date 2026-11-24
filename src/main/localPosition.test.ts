import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zlibSync, strToU8 } from 'fflate'
import { findLocalAnnotations, findLocalPosition } from './localPosition'
import { moonAnnotationsFromAn } from './moonAnnotations'

const tmp = () => mkdtempSync(join(tmpdir(), 'myreader-po-'))

describe('findLocalPosition', () => {
  it('lee el .po junto al libro (nombre en minúsculas, como Moon+)', async () => {
    const dir = tmp()
    writeFileSync(join(dir, 'El Faro.epub'), 'x')
    writeFileSync(join(dir, 'el faro.epub.po'), '1700000000001*3@0#1520:47.6%')
    const pos = await findLocalPosition(join(dir, 'El Faro.epub'))
    expect(pos?.position).toMatchObject({ chapter: 3, subChapter: 0, offset: 1520, percent: 47.6 })
    expect(pos?.source).toBe('local')
  })

  it('lee el .po de .Moon+/Cache junto al libro (estructura de Dropbox)', async () => {
    const dir = tmp()
    mkdirSync(join(dir, '.Moon+', 'Cache'), { recursive: true })
    writeFileSync(join(dir, '.Moon+', 'Cache', 'libro.mobi.po'), '1700000000001*52@0#0:21.9%')
    expect((await findLocalPosition(join(dir, 'Libro.mobi')))?.position.chapter).toBe(52)
  })

  it('si hay dos, gana el más reciente y su fecha es la de modificación', async () => {
    const dir = tmp()
    mkdirSync(join(dir, '.Moon+', 'Cache'), { recursive: true })
    const a = join(dir, 'libro.epub.po')
    const b = join(dir, '.Moon+', 'Cache', 'libro.epub.po')
    writeFileSync(a, '1*1@0#10:1.0%')
    writeFileSync(b, '1*2@0#20:2.0%')
    const old = new Date('2026-01-01T00:00:00Z')
    const recent = new Date('2026-06-01T00:00:00Z')
    utimesSync(a, old, old)
    utimesSync(b, recent, recent)
    const pos = await findLocalPosition(join(dir, 'libro.epub'))
    expect(pos?.position.chapter).toBe(2)
    expect(pos?.serverModified).toBe(recent.toISOString())
  })

  it('sin .po, o con un .po mal formado → null', async () => {
    const dir = tmp()
    expect(await findLocalPosition(join(dir, 'nada.epub'))).toBeNull()
    writeFileSync(join(dir, 'roto.epub.po'), 'esto no es un po')
    expect(await findLocalPosition(join(dir, 'roto.epub'))).toBeNull()
  })
})

/** `.an` inventado: cabecera, ajustes y registros de 16 líneas separados por `#`. */
function anBytes(records: { ch: number; off: number; text: string; note?: string; color?: number }[]) {
  const lines = ['1234', 'indent:false', 'trim:false']
  records.forEach((r, i) => {
    lines.push('#', String(100 + i), 'Libro', '/sdcard/libro.epub', '/sdcard/libro.epub', String(r.ch), '0', String(r.off),
      String(r.text.replaceAll('<BR>', 'x').length), String(r.color ?? -28160), String(1_700_000_000_000 + i), '', r.note ?? '', r.text, '0', '0', '0')
  })
  return zlibSync(strToU8(lines.join('\n') + '\n'))
}

describe('moonAnnotationsFromAn', () => {
  it('convierte los registros y decodifica <BR> en el texto y la nota', () => {
    const list = moonAnnotationsFromAn(anBytes([{ ch: 3, off: 449, text: 'uno<BR>dos', note: 'mi<BR>nota', color: -256 }]))
    expect(list).toEqual([
      { id: '100', chapter: 3, subChapter: 0, offset: 449, length: 7, color: -256, createdAt: 1_700_000_000_000, text: 'uno\ndos', note: 'mi\nnota' },
    ])
  })

  it('descarta los registros sin texto', () => {
    expect(moonAnnotationsFromAn(anBytes([{ ch: 1, off: 0, text: '' }, { ch: 1, off: 5, text: 'hola' }]))).toHaveLength(1)
  })
})

describe('findLocalAnnotations', () => {
  it('lee el .an junto al libro', async () => {
    const dir = tmp()
    writeFileSync(join(dir, 'libro.epub.an'), anBytes([{ ch: 2, off: 10, text: 'hola' }]))
    const r = await findLocalAnnotations(join(dir, 'Libro.epub'))
    expect(r?.source).toBe('local')
    expect(r?.annotations.map((a) => a.text)).toEqual(['hola'])
  })

  it('sin .an, o con uno roto → null', async () => {
    const dir = tmp()
    expect(await findLocalAnnotations(join(dir, 'nada.epub'))).toBeNull()
    writeFileSync(join(dir, 'roto.epub.an'), 'no es zlib')
    expect(await findLocalAnnotations(join(dir, 'roto.epub'))).toBeNull()
  })
})