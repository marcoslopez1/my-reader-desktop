import type { FoliateBook } from 'foliate-js/view.js'

/** Los metadatos de foliate pueden venir como cadena o como mapa idioma → texto. */
export function formatLanguageMap(x: unknown): string {
  if (!x) return ''
  if (typeof x === 'string') return x
  if (typeof x === 'object') {
    const values = Object.values(x as Record<string, unknown>)
    return typeof values[0] === 'string' ? values[0] : ''
  }
  return ''
}

function formatOne(c: unknown): string {
  if (typeof c === 'string') return c
  if (c && typeof c === 'object' && 'name' in c) return formatLanguageMap((c as { name: unknown }).name)
  return ''
}

export function formatContributor(c: unknown): string {
  if (Array.isArray(c)) {
    const names = c.map(formatOne).filter(Boolean)
    return new Intl.ListFormat('es', { style: 'long', type: 'conjunction' }).format(names)
  }
  return formatOne(c)
}

export function bookTitle(book: FoliateBook, fallback: string): string {
  return formatLanguageMap(book.metadata?.title) || fallback
}

export function bookAuthor(book: FoliateBook): string {
  return formatContributor(book.metadata?.author)
}

/** Portada reducida (máx. 240 px de alto) como `data:` URL JPEG, o `undefined`. */
export async function coverDataUrl(book: FoliateBook, maxHeight = 240): Promise<string | undefined> {
  try {
    const blob = await book.getCover?.()
    if (!blob) return undefined
    const url = URL.createObjectURL(blob)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      const scale = Math.min(1, maxHeight / (img.naturalHeight || maxHeight))
      const w = Math.max(1, Math.round((img.naturalWidth || maxHeight * 0.66) * scale))
      const h = Math.max(1, Math.round((img.naturalHeight || maxHeight) * scale))
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return undefined
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      return canvas.toDataURL('image/jpeg', 0.8)
    } finally {
      URL.revokeObjectURL(url)
    }
  } catch {
    return undefined
  }
}
