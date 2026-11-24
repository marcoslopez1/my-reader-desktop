import { describe, expect, it } from 'vitest'
import * as moon from './index'
import { MoonFormatError } from './errors'
import { cacheFileName, cacheFilePath, parseBooksId } from './paths'

describe('cacheFileName', () => {
  it('pasa a minúsculas y añade la extensión', () => {
    expect(cacheFileName('La Huerta del Molino - Tomás Herrera.epub', 'po')).toBe('la huerta del molino - tomás herrera.epub.po')
    expect(cacheFileName('CUENTOS DEL FARO.MOBI', 'an')).toBe('cuentos del faro.mobi.an')
  })

  it('usa solo el nombre si se pasa una ruta', () => {
    expect(cacheFileName('/Apps/Books/Sub/Libro.EPUB', 'po')).toBe('libro.epub.po')
    expect(cacheFileName('C:\\libros\\Libro.epub', 'an')).toBe('libro.epub.an')
  })

  it('acentos y eñes en mayúscula', () => {
    expect(cacheFileName('ÁRBOLES Y NIÑOS.epub', 'po')).toBe('árboles y niños.epub.po')
  })

  it('nombre vacío lanza error', () => {
    expect(() => cacheFileName('', 'po')).toThrow(MoonFormatError)
    expect(() => cacheFileName('/Apps/Books/', 'po')).toThrow(MoonFormatError)
  })

  it('cacheFilePath', () => {
    expect(cacheFilePath('Libro.epub', 'an')).toBe('/Apps/Books/.Moon+/Cache/libro.epub.an')
  })
})

describe('parseBooksId', () => {
  it('lee el ID y quita espacios', () => {
    expect(parseBooksId('1700000000001\n')).toBe('1700000000001')
  })
  it('rechaza contenido no numérico', () => {
    expect(() => parseBooksId('abc')).toThrow(MoonFormatError)
    expect(() => parseBooksId('')).toThrow(MoonFormatError)
  })
})

describe('index', () => {
  it('reexporta el contrato público', () => {
    for (const name of ['parsePo', 'serializePo', 'parseAn', 'serializeAn', 'parseBooksSync', 'serializeBooksSync', 'cacheFileName', 'MoonFormatError']) {
      expect(typeof (moon as Record<string, unknown>)[name]).toBe('function')
    }
  })
})
