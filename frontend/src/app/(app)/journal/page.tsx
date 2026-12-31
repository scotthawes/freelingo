'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { apiFetch } from '@/lib/api'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import { cn } from '@/lib/utils'

interface Correction {
  original: string
  corrected: string
  explanation?: string
}

interface JournalEntry {
  id: number
  title: string
  text: string
  score: number
  feedback: string
  corrections: Correction[]
  created_at: string | null
}

export default function JournalPage() {
  const t = useTranslations('journal')
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [entries, setEntries] = useState<JournalEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitFailed, setSubmitFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await apiFetch('/api/journal?limit=50')
        if (!res.ok) throw new Error(`${res.status}`)
        const data = (await res.json()) as JournalEntry[]
        if (!cancelled) setEntries(data)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const submit = async () => {
    if (text.trim().length < 10 || submitting) return
    setSubmitting(true)
    setSubmitFailed(false)
    try {
      const res = await apiFetch('/api/journal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim(), text: text.trim() }),
      })
      if (!res.ok) throw new Error(`${res.status}`)
      const entry = (await res.json()) as JournalEntry
      setEntries((prev) => [entry, ...(prev ?? [])])
      setText('')
      setTitle('')
    } catch {
      setSubmitFailed(true)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <div>
        <h1 className="text-fl-fg text-xl font-bold">{t('title')}</h1>
        <p className="text-fl-muted-1 mt-1 text-sm">{t('instruction')}</p>
      </div>

      <div className="border-fl-border bg-fl-surface space-y-3 rounded-xl border p-4 shadow-sm">
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t('entryTitle')}
          aria-label={t('entryTitle')}
          maxLength={200}
          className="border-fl-border bg-fl-bg text-fl-fg w-full rounded-lg border px-3 py-2"
        />
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t('placeholder')}
          aria-label={t('yourText')}
          rows={8}
          maxLength={5000}
          className="border-fl-border bg-fl-bg text-fl-fg w-full resize-y rounded-lg border px-3 py-2"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-fl-muted-2 text-xs tabular-nums">
            {text.trim().split(/\s+/).filter(Boolean).length} {t('words')}
          </span>
          <button
            type="button"
            disabled={text.trim().length < 10 || submitting}
            onClick={submit}
            className="fl-btn-brand rounded-full disabled:opacity-50"
          >
            {t('submit')}
          </button>
        </div>
        {submitFailed && (
          <p role="alert" className="text-fl-error-fg text-sm">
            {t('submitError')}
          </p>
        )}
      </div>

      {failed && (
        <p role="alert" className="text-fl-error-fg">
          {t('loadError')}
        </p>
      )}
      {entries !== null && entries.length === 0 && (
        <p className="text-fl-muted-1">{t('empty')}</p>
      )}

      {entries?.map((entry) => (
        <article
          key={entry.id}
          className="border-fl-border bg-fl-surface space-y-2 rounded-xl border p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-fl-fg font-semibold">
              {entry.title || t('untitled')}
            </h2>
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 text-xs font-semibold',
                entry.score >= 0.8
                  ? 'border-fl-success text-fl-success'
                  : entry.score >= 0.5
                    ? 'border-fl-warning text-fl-warning'
                    : 'border-fl-error-fg text-fl-error-fg'
              )}
            >
              {Math.round(entry.score * 100)}%
            </span>
          </div>
          <TargetLanguageText
            as="p"
            languageCode={activeLanguage?.code ?? 'fr-FR'}
            className="text-fl-fg-2 leading-relaxed whitespace-pre-wrap"
          >
            {entry.text}
          </TargetLanguageText>
          {entry.feedback && (
            <p className="text-fl-muted-1 text-sm leading-relaxed">{entry.feedback}</p>
          )}
          {entry.corrections.length > 0 && (
            <ul className="space-y-1 border-t border-fl-border pt-2">
              {entry.corrections.map((correction, i) => (
                <li key={i} className="text-sm">
                  <del className="text-fl-error-fg decoration-fl-error-fg/70 line-through">
                    {correction.original}
                  </del>{' '}
                  →{' '}
                  <ins className="text-fl-success font-semibold no-underline">
                    {correction.corrected}
                  </ins>
                  {correction.explanation && (
                    <span className="text-fl-muted-1"> — {correction.explanation}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {entry.created_at && (
            <p className="text-fl-muted-3 text-xs tabular-nums">
              {new Date(entry.created_at).toLocaleDateString()}
            </p>
          )}
        </article>
      ))}
    </div>
  )
}
