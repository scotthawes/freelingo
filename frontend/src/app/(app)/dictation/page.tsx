'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { apiFetch } from '@/lib/api'
import { AudioPlayer } from '@/components/ui/AudioPlayer'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import { cn } from '@/lib/utils'

interface SentenceEntry {
  text: string
  lesson_title?: string
}

function tokenize(text: string): string[] {
  return text
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/[.,!?;:»««"]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

/** Word-level LCS alignment: which expected words appear, in order, in the typed text. */
function matchedWords(expected: string[], typed: string[]): boolean[] {
  const m = expected.length
  const n = typed.length
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array.from({ length: n + 1 }, () => 0)
  )
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] =
        expected[i] === typed[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const matched = new Array<boolean>(m).fill(false)
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (expected[i] === typed[j]) {
      matched[i] = true
      i += 1
      j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i += 1
    } else {
      j += 1
    }
  }
  return matched
}

export default function DictationPage() {
  const t = useTranslations('dictation')
  const activePlan = useLanguageStore(
    (state) => state.userLanguages.find((l) => l.is_active)?.plan
  )
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [sentences, setSentences] = useState<SentenceEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [mode, setMode] = useState<'dictation' | 'dictogloss'>('dictation')
  const [index, setIndex] = useState(0)
  const [typed, setTyped] = useState('')
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await apiFetch('/api/lessons/shadowing-sentences?limit=18')
        if (!res.ok) throw new Error(`${res.status}`)
        const data = (await res.json()) as SentenceEntry[]
        if (!cancelled) setSentences(data)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const passage = useMemo(() => {
    if (!sentences?.length) return null
    const firstTitle = sentences[0].lesson_title
    const sameLesson = sentences.filter((s) => s.lesson_title === firstTitle)
    const group = sameLesson.length >= 2 ? sameLesson : sentences
    return group.slice(0, 3)
  }, [sentences])

  const dictationTarget = sentences?.[index]?.text ?? null
  const expectedText =
    mode === 'dictation'
      ? dictationTarget
      : (passage?.map((s) => s.text).join(' ') ?? null)

  const expectedTokens = useMemo(
    () => (expectedText ? tokenize(expectedText) : []),
    [expectedText]
  )
  const typedTokens = useMemo(() => tokenize(typed), [typed])
  const matched = useMemo(
    () => matchedWords(expectedTokens, typedTokens),
    [expectedTokens, typedTokens]
  )
  const score =
    expectedTokens.length > 0
      ? Math.round((matched.filter(Boolean).length / expectedTokens.length) * 100)
      : 0

  const advance = () => {
    setTyped('')
    setChecked(false)
    if (mode === 'dictation') {
      setIndex((value) => Math.min(value + 1, (sentences?.length ?? 1) - 1))
    }
  }

  const switchMode = (next: 'dictation' | 'dictogloss') => {
    setMode(next)
    setTyped('')
    setChecked(false)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <h1 className="text-fl-fg text-xl font-bold">{t('title')}</h1>
      <div className="border-fl-border bg-fl-surface flex rounded-xl border p-1">
        {(['dictation', 'dictogloss'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => switchMode(m)}
            className={cn(
              'flex-1 rounded-lg px-3 py-2 text-sm font-semibold',
              mode === m
                ? 'bg-fl-accent text-fl-accent-fg'
                : 'text-fl-muted-1 hover:text-fl-fg'
            )}
          >
            {m === 'dictation' ? t('modeDictation') : t('modeDictogloss')}
          </button>
        ))}
      </div>
      <p className="text-fl-muted-1 text-sm">
        {mode === 'dictation' ? t('dictationHowTo') : t('dictoglossHowTo')}
      </p>

      {failed && (
        <p role="alert" className="text-fl-error-fg">
          {t('loadError')}
        </p>
      )}
      {sentences !== null && sentences.length === 0 && (
        <p className="text-fl-muted-1">{t('empty')}</p>
      )}

      {expectedText && (
        <div className="border-fl-border bg-fl-surface space-y-4 rounded-xl border p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="text-fl-muted-2 text-sm tabular-nums">
              {mode === 'dictation'
                ? `${index + 1} / ${sentences?.length ?? 0}`
                : `${passage?.length ?? 0}`}
            </span>
            {activePlan && (
              <AudioPlayer
                text={expectedText}
                studyPlanId={activePlan.id}
                size="md"
              />
            )}
          </div>

          <textarea
            value={typed}
            disabled={checked}
            onChange={(event) => setTyped(event.target.value)}
            rows={mode === 'dictogloss' ? 5 : 2}
            placeholder={t('typeWhatYouHear')}
            aria-label={t('typeWhatYouHear')}
            className="border-fl-border bg-fl-bg text-fl-fg w-full resize-y rounded-lg border px-3 py-2"
          />

          {!checked ? (
            <button
              type="button"
              disabled={!typed.trim()}
              onClick={() => setChecked(true)}
              className="fl-btn-brand rounded-full disabled:opacity-50"
            >
              {t('check')}
            </button>
          ) : (
            <div className="space-y-3">
              <p
                role="status"
                className={cn(
                  'font-semibold',
                  score >= 80
                    ? 'text-fl-success'
                    : score >= 50
                      ? 'text-fl-warning'
                      : 'text-fl-error-fg'
                )}
              >
                {t('score')} {score}%
              </p>
              <TargetLanguageText
                as="p"
                languageCode={activeLanguage?.code ?? 'fr-FR'}
                className="leading-relaxed"
              >
                {expectedText.split(/\s+/).map((word, i) => {
                  // Map display words back to token indices when punctuation differs.
                  const tokenIndex = tokenize(expectedText.slice(0, expectedText.split(/\s+/).slice(0, i + 1).join(' ').length)).length - 1
                  const clean = tokenize(word)[0]
                  const isMatched =
                    tokenIndex >= 0 &&
                    expectedTokens[tokenIndex] === clean &&
                    matched[tokenIndex]
                  return (
                    <span
                      key={i}
                      className={cn(
                        isMatched ? 'text-fl-fg-2' : 'text-fl-error-fg font-semibold'
                      )}
                    >
                      {word}{' '}
                    </span>
                  )
                })}
              </TargetLanguageText>
              {mode === 'dictation' && (
                <button
                  type="button"
                  disabled={index >= (sentences?.length ?? 1) - 1}
                  onClick={advance}
                  className="fl-btn-brand fl-btn-compact rounded-full disabled:opacity-50"
                >
                  {t('next')}
                </button>
              )}
              {mode === 'dictogloss' && (
                <button
                  type="button"
                  onClick={() => {
                    setTyped('')
                    setChecked(false)
                  }}
                  className="fl-btn-secondary fl-btn-compact rounded-full"
                >
                  {t('tryAgain')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
