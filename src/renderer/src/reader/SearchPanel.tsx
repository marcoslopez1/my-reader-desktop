import { useEffect, useRef, useState } from 'react'
import type { SearchExcerpt, View } from 'foliate-js/view.js'
import { SidePanel } from '../components/SidePanel'
import { useI18n } from '../i18n/i18n'

interface Group {
  label: string
  items: { cfi: string; excerpt: SearchExcerpt }[]
}

interface Props {
  view: View | null
  onSelect(cfi: string): void
  onClose(): void
}

export function SearchPanel({ view, onSelect, onClose }: Props) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [groups, setGroups] = useState<Group[]>([])
  const [progress, setProgress] = useState<number | null>(null)
  const [searched, setSearched] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [wholeWords, setWholeWords] = useState(false)
  const token = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    return () => {
      token.current++
      view?.clearSearch()
    }
  }, [view])

  async function run() {
    const q = query.trim()
    if (!view || !q) return
    const my = ++token.current
    setGroups([])
    setSearched(q)
    setProgress(0)
    const found: Group[] = []
    try {
      for await (const r of view.search({ query: q, matchCase, matchWholeWords: wholeWords, matchDiacritics: false })) {
        if (my !== token.current) return
        if (r === 'done') break
        if ('progress' in r) setProgress(r.progress)
        else if ('subitems' in r) {
          found.push({ label: r.label, items: r.subitems })
          setGroups([...found])
        }
      }
    } catch (e) {
      console.error('Error en la búsqueda', e)
    }
    if (my === token.current) setProgress(null)
  }

  const total = groups.reduce((n, g) => n + g.items.length, 0)

  return (
    <SidePanel title={t.search.title} onClose={onClose} testId="panel-buscar">
      <form
        className="search-form"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <input
          ref={inputRef}
          type="search"
          placeholder={t.search.placeholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={t.search.label}
          data-testid="search-input"
        />
        <button type="submit" className="btn" disabled={!query.trim()}>
          {t.search.submit}
        </button>
      </form>
      <div className="search-options">
        <label>
          <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} /> {t.search.matchCase}
        </label>
        <label>
          <input type="checkbox" checked={wholeWords} onChange={(e) => setWholeWords(e.target.checked)} /> {t.search.wholeWords}
        </label>
      </div>
      {progress != null && (
        <p className="muted" aria-live="polite">
          {t.search.searching(Math.round(progress * 100))}
        </p>
      )}
      {progress == null && searched && (
        <p className="muted" aria-live="polite" data-testid="search-summary">
          {total === 0 ? t.search.notFound(searched) : t.search.results(total)}
        </p>
      )}
      {groups.map((g, gi) => (
        <section key={gi} className="search-group">
          <h3>{g.label || t.search.noChapter}</h3>
          <ul>
            {g.items.map((it) => (
              <li key={it.cfi}>
                <button className="search-result" onClick={() => onSelect(it.cfi)} data-testid="search-result">
                  …{it.excerpt.pre}
                  <mark>{it.excerpt.match}</mark>
                  {it.excerpt.post}…
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </SidePanel>
  )
}
