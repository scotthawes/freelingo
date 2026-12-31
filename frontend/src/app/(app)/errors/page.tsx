'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { apiFetch } from '@/lib/api'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'

interface ErrorEntry {
  exercise_id: number
  lesson_id: number
  lesson_title: string
  unit_id: string | null
  exercise_type: string
  question: string
  options: string[] | null
  user_answer: string | null
  correct_answer: string
  score: number | null
  explanation: string | null
  feedback: string | null
}

export default function ErrorsPage() {
  const t = useTranslations('errors')
  const router = useRouter()
  const [resettingId, setResettingId] = useState<number | null>(null)
  const [drillFor, setDrillFor] = useState<number | null>(null)
  const [drillAnswer, setDrillAnswer] = useState('')
  const [drillFeedback, setDrillFeedback] = useState<Record<number, string>>({})
  const [drillingId, setDrillingId] = useState<number | null>(null)

  const submitDrill = async (entry: ErrorEntry, answer: string) => {
    setDrillingId(entry.exercise_id)
    try {
      await apiFetch(`/api/lessons/exercises/${entry.exercise_id}/reset`, {
        method: 'POST',
      })
      const res = await apiFetch(`/api/lessons/exercises/${entry.exercise_id}/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer }),
      })
      if (!res.ok) throw new Error(`${res.status}`)
      const data = (await res.json()) as { score: number; feedback?: string | null }
      if (data.score >= 1) {
        // Retired: correct production removes it from the notebook.
        setEntries((prev) => prev?.filter((e) => e.exercise_id !== entry.exercise_id) ?? prev)
        setDrillFor(null)
      } else {
        setDrillFeedback((prev) => ({
          ...prev,
          [entry.exercise_id]: data.feedback ?? '',
        }))
      }
    } catch {
      setDrillFeedback((prev) => ({
        ...prev,
        [entry.exercise_id]: t('drillError'),
      }))
    } finally {
      setDrillingId(null)
    }
  }

  const retryEntry = async (entry: ErrorEntry) => {
    setResettingId(entry.exercise_id)
    try {
      const res = await apiFetch(`/api/lessons/exercises/${entry.exercise_id}/reset`, {
        method: 'POST',
      })
      if (!res.ok) throw new Error(`${res.status}`)
      sessionStorage.setItem('freelingo-lesson-step', '1')
      router.push(`/lesson/${entry.lesson_id}`)
    } catch {
      setResettingId(null)
    }
  }
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [entries, setEntries] = useState<ErrorEntry[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await apiFetch('/api/lessons/errors')
        if (!res.ok) throw new Error(`${res.status}`)
        const data = (await res.json()) as ErrorEntry[]
        if (!cancelled) setEntries(data)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const languageCode = activeLanguage?.code ?? 'en-GB'

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <h1 className="text-fl-fg text-xl font-bold">{t('title')}</h1>
      {failed && (
        <p role="alert" className="text-fl-error-fg">
          {t('loadError')}
        </p>
      )}
      {entries === null && !failed && (
        <p className="text-fl-muted-1">…</p>
      )}
      {entries !== null && entries.length === 0 && (
        <p className="text-fl-muted-1">{t('empty')}</p>
      )}
      {entries?.map((entry) => (
        <article
          key={entry.exercise_id}
          className="border-fl-border bg-fl-surface space-y-2 rounded-xl border p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href={`/lesson/${entry.lesson_id}`}
              className="text-fl-accent text-sm font-semibold hover:underline"
            >
              {entry.lesson_title}
            </Link>
            <span className="text-fl-muted-3 text-xs">{entry.exercise_type}</span>
          </div>
          <TargetLanguageText
            as="p"
            languageCode={languageCode}
            className="text-fl-fg"
          >
            {entry.question}
          </TargetLanguageText>
          {entry.user_answer && (
            <p className="text-sm">
              <span className="text-fl-muted-2 font-semibold">
                {t('yourAnswer')}:{' '}
              </span>
              <span className="text-fl-error-fg line-through">
                {entry.user_answer}
              </span>
            </p>
          )}
          <p className="text-sm">
            <span className="text-fl-muted-2 font-semibold">
              {t('correctAnswer')}:{' '}
            </span>
            <span className="text-fl-success font-semibold">
              {entry.correct_answer}
            </span>
          </p>
          {entry.explanation && (
            <p className="text-fl-muted-1 text-sm leading-relaxed">
              {entry.explanation}
            </p>
          )}
          {entry.exercise_type === 'fill_blank' && (
            <a
              href={`/conjugation${(() => {
                const match = entry.question.match(/\(([^)]+)\)\s*\.?\s*$/)
                const verb = match?.[1]?.trim()
                return verb ? `?verb=${encodeURIComponent(verb)}` : ''
              })()}`}
              className="fl-btn-secondary fl-btn-compact rounded-full"
            >
              {t('drillVerb')}
            </a>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={resettingId === entry.exercise_id}
              onClick={() => retryEntry(entry)}
              className="fl-btn-secondary fl-btn-compact rounded-full disabled:opacity-50"
            >
              {t('retry')}
            </button>
            <button
              type="button"
              onClick={() => {
                setDrillFor(drillFor === entry.exercise_id ? null : entry.exercise_id)
                setDrillAnswer('')
              }}
              className="fl-btn-brand fl-btn-compact rounded-full"
            >
              {t('drill')}
            </button>
          </div>
          {drillFor === entry.exercise_id && (
            <div className="border-fl-border bg-fl-bg space-y-2 rounded-lg border p-3">
              {entry.options && entry.options.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {entry.options.map((option) => (
                    <button
                      key={option}
                      type="button"
                      disabled={drillingId === entry.exercise_id}
                      onClick={() => submitDrill(entry, option)}
                      className="border-fl-border bg-fl-surface-2 rounded-full border px-3 py-1 text-sm disabled:opacity-50"
                    >
                      {option}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    value={drillAnswer}
                    onChange={(event) => setDrillAnswer(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && drillAnswer.trim()) {
                        submitDrill(entry, drillAnswer.trim())
                      }
                    }}
                    className="border-fl-border bg-fl-surface text-fl-fg min-w-0 flex-1 rounded-lg border px-3 py-2"
                    aria-label={t('yourAnswer')}
                  />
                  <button
                    type="button"
                    disabled={!drillAnswer.trim() || drillingId === entry.exercise_id}
                    onClick={() => submitDrill(entry, drillAnswer.trim())}
                    className="fl-btn-brand fl-btn-compact shrink-0 rounded-full disabled:opacity-50"
                  >
                    {t('checkAnswer')}
                  </button>
                </div>
              )}
              {drillFeedback[entry.exercise_id] && (
                <p className="text-fl-muted-1 text-sm">
                  {drillFeedback[entry.exercise_id]}
                </p>
              )}
            </div>
          )}
        </article>
      ))}
    </div>
  )
}
