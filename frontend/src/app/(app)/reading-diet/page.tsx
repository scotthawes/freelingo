'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { apiFetch } from '@/lib/api'

interface ReadingEntry {
  id: string
  title: string
  kind: string
  cefr_min: string
  cefr_max: string
  url: string | null
  keywords: string[]
  blurb: string
  known_pct: number
  matched_words: string[]
}

export default function ReadingDietPage() {
  const t = useTranslations('readingDiet')
  const [entries, setEntries] = useState<ReadingEntry[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await apiFetch('/api/lessons/reading-diet')
        if (!res.ok) throw new Error(`${res.status}`)
        const data = (await res.json()) as ReadingEntry[]
        if (!cancelled) setEntries(data)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <h1 className="text-fl-fg text-xl font-bold">{t('title')}</h1>
      <p className="text-fl-muted-1 text-sm">{t('instruction')}</p>
      {failed && (
        <p role="alert" className="text-fl-error-fg">
          {t('loadError')}
        </p>
      )}
      {entries === null && !failed && <p className="text-fl-muted-1">…</p>}
      {entries?.map((entry) => (
        <article
          key={entry.id}
          className="border-fl-border bg-fl-surface space-y-2 rounded-xl border p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="text-fl-fg font-semibold">{entry.title}</h2>
            <span className="border-fl-accent text-fl-accent rounded-full border px-2 py-0.5 text-xs font-semibold">
              {entry.cefr_min}–{entry.cefr_max}
            </span>
          </div>
          <p className="text-fl-muted-1 text-sm leading-relaxed">{entry.blurb}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-fl-muted-2 text-sm font-semibold">
              {t('knownWords')} {entry.known_pct}%
            </span>
            {entry.matched_words.length > 0 && (
              <span className="text-fl-muted-2 text-sm">
                {entry.matched_words.join(', ')}
              </span>
            )}
          </div>
          {entry.url && (
            <a
              href={entry.url}
              target="_blank"
              rel="noopener noreferrer"
              className="fl-btn-brand fl-btn-compact inline-flex rounded-full"
            >
              {t('open')}
            </a>
          )}
        </article>
      ))}
    </div>
  )
}
