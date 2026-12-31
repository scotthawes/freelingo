'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { apiFetch } from '@/lib/api'
import { AudioPlayer } from '@/components/ui/AudioPlayer'
import { VoiceRecorder } from '@/components/ui/VoiceRecorder'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

function similarity(expected: string, heard: string): number {
  const a = tokenize(expected)
  const b = tokenize(heard)
  if (!a.length || !b.length) return 0
  const bSet = new Set(b)
  const hits = a.filter((word) => bSet.has(word)).length
  return Math.round((hits / a.length) * 100)
}

export default function ShadowingPage() {
  const t = useTranslations('shadowing')
  const activePlan = useLanguageStore(
    (state) => state.userLanguages.find((l) => l.is_active)?.plan
  )
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [sentences, setSentences] = useState<string[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [index, setIndex] = useState(0)
  const [heard, setHeard] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await apiFetch('/api/lessons/shadowing-sentences?limit=10')
        if (!res.ok) throw new Error(`${res.status}`)
        const data = (await res.json()) as { text: string }[]
        if (!cancelled) setSentences(data.map((entry) => entry.text))
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const current = sentences?.[index]
  const score = current && heard ? similarity(current, heard) : null

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <h1 className="text-fl-fg text-xl font-bold">{t('title')}</h1>
      <p className="text-fl-muted-1 text-sm">{t('instruction')}</p>
      {failed && (
        <p role="alert" className="text-fl-error-fg">
          {t('loadError')}
        </p>
      )}
      {sentences !== null && sentences.length === 0 && (
        <p className="text-fl-muted-1">{t('empty')}</p>
      )}
      {current && (
        <div className="border-fl-border bg-fl-surface space-y-4 rounded-xl border p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <TargetLanguageText
              as="p"
              languageCode={activeLanguage?.code ?? 'en-GB'}
              className="text-fl-fg text-lg leading-relaxed"
            >
              {current}
            </TargetLanguageText>
            {activePlan && (
              <AudioPlayer
                text={current}
                studyPlanId={activePlan.id}
                size="md"
              />
            )}
          </div>
          {activePlan && (
            <VoiceRecorder
              studyPlanId={activePlan.id}
              maxSeconds={10}
              disabled={busy}
              onBusyChange={setBusy}
              onTranscription={(text) => setHeard(text)}
            />
          )}
          {heard !== null && (
            <div className="space-y-1 text-sm">
              <p>
                <span className="text-fl-muted-2 font-semibold">
                  {t('youSaid')}:{' '}
                </span>
                <span className="text-fl-fg-2">{heard}</span>
              </p>
              {score !== null && (
                <p
                  className={
                    score >= 80
                      ? 'text-fl-success font-semibold'
                      : score >= 50
                        ? 'text-fl-warning font-semibold'
                        : 'text-fl-error-fg font-semibold'
                  }
                >
                  {t('match')} {score}%
                </p>
              )}
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-fl-muted-2 text-sm tabular-nums">
              {index + 1} / {sentences.length}
            </span>
            <button
              type="button"
              disabled={index >= sentences.length - 1}
              onClick={() => {
                setIndex((value) => Math.min(value + 1, sentences.length - 1))
                setHeard(null)
              }}
              className="fl-btn-brand fl-btn-compact rounded-full disabled:opacity-50"
            >
              {t('next')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
