'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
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
  user_answer: string | null
  correct_answer: string
  score: number | null
  explanation: string | null
  feedback: string | null
}

export default function ErrorsPage() {
  const t = useTranslations('errors')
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
        </article>
      ))}
    </div>
  )
}
