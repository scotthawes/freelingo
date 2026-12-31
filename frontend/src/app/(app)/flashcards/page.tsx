'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import {
  BookOpen,
  Check,
  Clock,
  Layers,
  Mic,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  X,
} from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { AudioPlayer } from '@/components/ui/AudioPlayer'
import { PageLoading } from '@/components/ui/page-loading'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { CEFR_LEVELS } from '@/data/curriculum'
import { trackBrowserEvent } from '@/lib/analytics'
import { useAuthStore } from '@/store/auth'
import {
  FlashcardBoundary,
  FlashcardError,
  useFlashcardScope,
} from '@/components/flashcards/FlashcardBoundary'
import { PremiumResultOffer } from '@/components/billing/PremiumResultOffer'
import {
  useBackPreference,
} from '@/components/flashcards/BackPreference'
import { SpeakingCard } from '@/components/flashcards/SpeakingCard'
import type { Flashcard } from '@/components/flashcards/types'
import NoPlanBanner from '@/components/plan/NoPlanBanner'

interface ReviewResult {
  id: number
  word: string
  quality: number
  xp: number
}

const isNewCard = (card: Flashcard) =>
  card.interval === 0 && card.repetitions === 0

export default function FlashcardsPage() {
  return (
    <FlashcardBoundary>
      {(code) => <FlashcardsContent targetLanguageCode={code} />}
    </FlashcardBoundary>
  )
}

function FlashcardsContent({
  targetLanguageCode,
}: {
  targetLanguageCode: string
}) {
  const t = useTranslations('flashcards')
  const tCommon = useTranslations('common')
  const isCurrent = useFlashcardScope()
  const [cards, setCards] = useState<Flashcard[]>([])
  const [dueCards, setDueCards] = useState<Flashcard[]>([])
  const [stage, setStage] = useState<'setup' | 'review' | 'summary'>('setup')
  const [sessionSize, setSessionSize] = useState('10')
  const [scope, setScope] = useState<'all' | 'new' | 'grammar'>('all')
  const [sessionTotal, setSessionTotal] = useState(0)
  const [completed, setCompleted] = useState<ReviewResult[]>([])
  const [removed, setRemoved] = useState(0)
  const [current, setCurrent] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [loading, setLoading] = useState(true)
  const [total, setTotal] = useState(0)
  const [showGenerate, setShowGenerate] = useState(false)
  const [genTopic, setGenTopic] = useState('')
  const [genCount, setGenCount] = useState(10)
  const [genCefr, setGenCefr] = useState('')
  const genLevelEdited = useRef(false)
  const [generationResult, setGenerationResult] = useState<{
    created: number
    skipped_duplicates: number
    skipped_empty: number
  } | null>(null)
  const [generating, setGenerating] = useState(false)
  const [exportError, setExportError] = useState(false)
  const [genError, setGenError] = useState('')
  const [speakingMode, setSpeakingMode] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const reviewingRef = useRef(false)
  const swipeStartX = useRef<number | null>(null)
  const [dragX, setDragX] = useState(0)
  const dragMovedRef = useRef(false)
  const reviewAttempt = useRef<{
    cardId: number
    word: string
    quality: number
    reviewId: string
  } | null>(null)
  const [reviewCanRefresh, setReviewCanRefresh] = useState(false)
  const sessionRecorded = useRef(false)
  const loadRequest = useRef<AbortController | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [noPlan, setNoPlan] = useState(false)
  const [reviewError, setReviewError] = useState(false)
  const [managing, setManaging] = useState(false)
  const [recording, setRecording] = useState(false)
  const preference = useBackPreference(true)
  const backContent = preference.value
  const generatingRef = useRef(false)

  const loadDue = useCallback(async () => {
    if (!isCurrent()) return
    loadRequest.current?.abort()
    const controller = new AbortController()
    loadRequest.current = controller
    setLoading(true)
    setLoadError(false)
    setReviewError(false)
    try {
      const res = await apiFetch('/api/flashcards/due', {
        signal: controller.signal,
      })
      if (res.status === 404) {
        if (isCurrent() && !controller.signal.aborted) setNoPlan(true)
        return
      }
      if (!res.ok) throw new Error('Could not load flashcards')
      const data = await res.json()
      if (isCurrent() && !controller.signal.aborted) {
        setNoPlan(false)
        setDueCards(data.due)
        setCards([])
        setStage('setup')
        setCompleted([])
        setRemoved(0)
        if (!genLevelEdited.current) setGenCefr(data.cefr_level)
        setTotal(data.total)
        setCurrent(0)
        setFlipped(false)
        sessionRecorded.current = false
      }
    } catch {
      if (isCurrent() && !controller.signal.aborted) setLoadError(true)
    } finally {
      if (isCurrent() && !controller.signal.aborted) setLoading(false)
    }
  }, [isCurrent])

  useEffect(() => {
    void loadDue()
    return () => loadRequest.current?.abort()
  }, [loadDue])

  async function reviewCard(quality: number) {
    if (
      stage !== 'review' ||
      cards.length === 0 ||
      reviewingRef.current ||
      managing ||
      generatingRef.current ||
      !isCurrent()
    )
      return
    reviewingRef.current = true
    setReviewing(true)
    setReviewError(false)
    const card = cards[current]
    const attempt = reviewAttempt.current ?? {
      cardId: card.id,
      word: card.word,
      quality,
      reviewId: crypto.randomUUID(),
    }
    reviewAttempt.current = attempt
    setReviewCanRefresh(false)
    const sessionVersion = useAuthStore.getState().sessionVersion
    try {
      const response = await apiFetch(
        `/api/flashcards/${attempt.cardId}/review`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            quality: attempt.quality,
            review_id: attempt.reviewId,
          }),
        }
      )
      if (!response.ok) {
        if (isCurrent())
          setReviewCanRefresh(
            response.status >= 400 &&
              response.status < 500 &&
              ![408, 429].includes(response.status)
          )
        throw new Error('Could not review flashcard')
      }
      const result = await response.json()
      if (!isCurrent()) return
      reviewAttempt.current = null
      setCompleted((previous) => [
        ...previous,
        {
          id: card.id,
          word: attempt.word,
          quality: attempt.quality,
          xp: result.xp_earned,
        },
      ])
      setDueCards((items) => items.filter((item) => item.id !== card.id))
      if (!sessionRecorded.current)
        sessionRecorded.current = trackBrowserEvent(
          'flashcard_session_started',
          { sessionVersion }
        )
      if (current < cards.length - 1) {
        setCurrent(current + 1)
        setFlipped(false)
      } else {
        setStage('summary')
      }
    } catch {
      if (isCurrent()) setReviewError(true)
    } finally {
      reviewingRef.current = false
      if (isCurrent()) setReviewing(false)
    }
  }

  const scopedDue = dueCards.filter((card) =>
    scope === 'all'
      ? true
      : scope === 'new'
        ? isNewCard(card)
        : card.source === 'grammar_error'
  )

  function startSession() {
    if (!isCurrent() || generatingRef.current || !scopedDue.length) return
    const selected = scopedDue.slice(
      0,
      sessionSize === 'all' ? scopedDue.length : Number(sessionSize)
    )
    setCards(selected)
    setSessionTotal(selected.length)
    setCurrent(0)
    setCompleted([])
    setRemoved(0)
    setFlipped(false)
    setReviewError(false)
    sessionRecorded.current = false
    setStage('review')
    setShowGenerate(false)
  }

  async function generateCards(e: React.FormEvent) {
    e.preventDefault()
    if (
      !genTopic.trim() ||
      !genCefr ||
      stage === 'review' ||
      generatingRef.current ||
      reviewingRef.current ||
      managing ||
      recording ||
      !isCurrent()
    )
      return
    generatingRef.current = true
    setGenerating(true)
    setGenError('')
    setGenerationResult(null)
    try {
      const res = await apiFetch('/api/flashcards/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: genTopic.trim(),
          count: genCount,
          cefr_level: genCefr,
        }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.detail || `Error ${res.status}`)
      }
      const result = await res.json()
      if (!isCurrent()) return
      setGenerationResult(result)
      setShowGenerate(false)
      setGenTopic('')
      await loadDue()
    } catch (err: unknown) {
      if (!isCurrent()) return
      const msg = err instanceof Error ? err.message : ''
      setGenError(
        msg === 'No active study plan found'
          ? tCommon('noActivePlan')
          : tCommon('errorMessage')
      )
    } finally {
      generatingRef.current = false
      if (isCurrent()) setGenerating(false)
    }
  }

  if (loading) {
    return <PageLoading />
  }

  if (loadError) return <FlashcardError onRetry={() => void loadDue()} />
  if (noPlan) return <NoPlanBanner />

  function removeCurrent(deleted: boolean) {
    setManaging(false)
    setReviewError(false)
    setFlipped(false)
    setRemoved((value) => value + 1)
    setDueCards((items) =>
      items.filter((item) => item.id !== cards[current].id)
    )
    if (deleted) setTotal((value) => value - 1)
    if (current >= cards.length - 1) {
      setStage('summary')
    } else {
      setCards((items) => items.filter((item) => item.id !== cards[current].id))
    }
  }

  const sessionProcessed = completed.length + removed

  return (
    <div className="mx-auto flex h-full min-h-0 max-w-4xl flex-col gap-6 overflow-hidden px-4 py-6 font-sans sm:p-6">
      {stage !== 'review' && (
        <>
      {/* Header */}
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-fl-fg flex items-center gap-3 text-2xl font-semibold tracking-tight">
            <Layers
              className="text-fl-accent size-6 shrink-0"
              aria-hidden="true"
            />
            {t('title')}
          </h1>
          <p className="text-fl-muted-2 mt-2 text-sm tabular-nums">
            {total} {t('total')} · {dueCards.length} {t('due')}
          </p>
        </div>
      </div>

        </>
      )}
      {generationResult && (
        <div
          role="status"
          className="border-fl-accent/35 bg-fl-surface text-fl-muted-1 flex items-start gap-3 border p-4 text-sm"
        >
          <Check
            className="text-fl-accent mt-0.5 size-5 shrink-0"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p>
              {t('generationCounts', {
                created: generationResult.created,
                duplicates: generationResult.skipped_duplicates,
              })}
            </p>
            {generationResult.skipped_empty > 0 && (
              <p>
                {t('generationEmpty', {
                  count: generationResult.skipped_empty,
                })}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Generate panel */}
      {showGenerate && (
        <div
          id="flashcard-generate-panel"
          className="border-fl-border bg-fl-surface border"
        >
          <div className="border-fl-border flex items-center gap-2 border-b px-5 py-4">
            <Sparkles className="text-fl-accent size-5" aria-hidden="true" />
            <h2 className="text-fl-fg font-semibold">{t('generate')}</h2>
          </div>
          {genError && (
            <div
              role="alert"
              className="border-fl-error/40 text-fl-error-fg mx-5 mt-4 border px-4 py-3 text-sm"
            >
              ✕ {genError}
            </div>
          )}
          <form onSubmit={generateCards} className="space-y-4 p-5 sm:p-6">
            <div>
              <label
                htmlFor="flashcard-topic"
                className="text-fl-muted-1 mb-2 block text-sm font-medium"
              >
                {t('topic')}
              </label>
              <input
                id="flashcard-topic"
                type="text"
                value={genTopic}
                onChange={(e) => setGenTopic(e.target.value)}
                required
                placeholder={t('topicPlaceholder')}
                className="bg-fl-bg border-fl-border text-fl-fg placeholder:text-fl-muted-2 focus-visible:outline-fl-accent w-full border px-4 py-3 text-base transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="flashcard-count"
                  className="text-fl-muted-1 mb-2 block text-sm font-medium"
                >
                  {t('count')}
                </label>
                <select
                  id="flashcard-count"
                  value={genCount}
                  onChange={(e) => setGenCount(Number(e.target.value))}
                  className="bg-fl-bg border-fl-border text-fl-fg focus-visible:outline-fl-accent min-h-11 w-full border px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  {[5, 10, 15, 20].map((n) => (
                    <option key={n} value={n}>
                      {n} {t('cards')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="flashcard-level"
                  className="text-fl-muted-1 mb-2 block text-sm font-medium"
                >
                  {t('level')}
                </label>
                <select
                  id="flashcard-level"
                  value={genCefr}
                  onChange={(e) => {
                    genLevelEdited.current = true
                    setGenCefr(e.target.value)
                  }}
                  className="bg-fl-bg border-fl-border text-fl-fg focus-visible:outline-fl-accent min-h-11 w-full border px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  {CEFR_LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={
                generating ||
                reviewing ||
                managing ||
                recording ||
                !genTopic.trim() ||
                !genCefr
              }
              className="fl-btn-primary w-full sm:w-auto"
            >
              {generating ? t('generating') : t('submit')}
            </button>
          </form>
        </div>
      )}

      {/* No cards */}
      {stage === 'setup' && dueCards.length === 0 && (
        <div className="border-fl-border bg-fl-surface min-h-0 flex-1 overflow-y-auto border px-6 py-12 text-center">
          {total === 0 ? (
            <Layers
              className="text-fl-accent mx-auto mb-4 size-8"
              aria-hidden="true"
            />
          ) : (
            <Check
              className="text-fl-accent mx-auto mb-4 size-8"
              aria-hidden="true"
            />
          )}
          <h2 className="text-fl-fg text-lg font-semibold">{t('noDue')}</h2>
          {total === 0 && (
            <p className="text-fl-muted-2 mx-auto mt-2 max-w-md text-sm leading-relaxed">
              {t('noCardsHint')}
            </p>
          )}
          <button
            onClick={loadDue}
            disabled={generating}
            className="fl-btn-secondary mt-6"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            {t('refresh')}
          </button>
        </div>
      )}

      {stage === 'setup' && dueCards.length > 0 && (
        <section
          className="border-fl-accent/35 border-l-fl-accent bg-fl-surface space-y-5 border border-l-4 min-h-0 flex-1 overflow-y-auto p-5 sm:p-8"
          aria-labelledby="flashcard-session-title"
        >
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="space-y-2">
              <h2
                id="flashcard-session-title"
                className="text-fl-fg text-xl font-semibold"
              >
                {t('sessionTitle')}
              </h2>
              <p className="text-fl-muted-1 text-sm leading-relaxed">
                {t('sessionComposition', {
                  new: dueCards.filter(isNewCard).length,
                  review: dueCards.filter((card) => !isNewCard(card)).length,
                })}
              </p>
            </div>
            <div className="bg-fl-accent/10 text-fl-accent min-w-24 px-4 py-3 text-center rounded-xl">
              <p className="text-4xl font-bold tabular-nums">
                {scopedDue.length}
              </p>
              <p className="mt-1 text-sm">{t('due')}</p>
            </div>
          </div>

          <fieldset disabled={generating}>
            <legend className="text-fl-muted-1 mb-2 text-sm font-medium">
              {t('sessionScope')}
            </legend>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['all', dueCards.length],
                  ['new', dueCards.filter(isNewCard).length],
                  [
                    'grammar',
                    dueCards.filter((c) => c.source === 'grammar_error').length,
                  ],
                ] as const
              ).map(([value, count]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="flashcard-scope"
                    value={value}
                    checked={scope === value}
                    onChange={() => setScope(value)}
                    className="peer sr-only"
                  />
                  <span className="border-fl-border text-fl-muted-1 peer-checked:border-fl-accent peer-checked:bg-fl-accent/10 peer-checked:text-fl-fg peer-focus-visible:outline-fl-accent hover:bg-fl-surface-2 flex min-h-12 cursor-pointer flex-col items-center justify-center border rounded-xl px-2 py-2 text-center text-sm font-medium transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
                    {t(
                      value === 'all'
                        ? 'sessionScopeAll'
                        : value === 'new'
                          ? 'sessionScopeNew'
                          : 'sessionScopeGrammar'
                    )}
                    <span className="text-xs tabular-nums opacity-70">{count}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset disabled={generating}>
            <legend className="text-fl-muted-1 mb-2 text-sm font-medium">
              {t('sessionSize')}
            </legend>
            <div className="grid grid-cols-4 gap-2">
              {['5', '10', '20', 'all'].map((size) => (
                <label key={size}>
                  <input
                    type="radio"
                    name="flashcard-session-size"
                    value={size}
                    checked={sessionSize === size}
                    onChange={(event) => setSessionSize(event.target.value)}
                    className="peer sr-only"
                  />
                  <span className="border-fl-border text-fl-muted-1 peer-checked:border-fl-accent peer-checked:bg-fl-accent/10 peer-checked:text-fl-fg peer-focus-visible:outline-fl-accent hover:bg-fl-surface-2 flex min-h-12 cursor-pointer items-center justify-center border rounded-xl px-2 py-2 text-center text-sm font-medium transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
                    {size === 'all' ? t('sessionAll') : size}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div
              role="group"
              aria-label={t('reviewMode')}
              className="border-fl-border flex max-w-full flex-wrap gap-1 rounded-full border p-1"
            >
              <button
                aria-pressed={!speakingMode}
                disabled={generating}
                onClick={() => {
                  setSpeakingMode(false)
                  setFlipped(false)
                }}
                className={`focus-visible:outline-fl-accent inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40 ${!speakingMode ? 'bg-fl-fg text-fl-bg' : 'text-fl-muted-1 hover:bg-fl-surface-2 hover:text-fl-fg'}`}
              >
                <BookOpen className="size-4 shrink-0" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">{t('standardMode')}</span>
              </button>
              <button
                aria-pressed={speakingMode}
                disabled={generating}
                onClick={() => {
                  setSpeakingMode(true)
                  setFlipped(false)
                }}
                className={`focus-visible:outline-fl-accent inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40 ${speakingMode ? 'bg-fl-fg text-fl-bg' : 'text-fl-muted-1 hover:bg-fl-surface-2 hover:text-fl-fg'}`}
              >
                <Mic className="size-4 shrink-0" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">{t('speakingMode')}</span>
              </button>
            </div>
            {!speakingMode && (
              <div
                role="group"
                aria-label={t('backPreference')}
                className="border-fl-border flex max-w-full flex-wrap gap-1 rounded-full border p-1"
              >
                {(['translation', 'definition'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={preference.value === value}
                    disabled={preference.loading || !preference.loaded}
                    onClick={() => void preference.save(value)}
                    className={`focus-visible:outline-fl-accent inline-flex min-h-11 items-center justify-center rounded-full px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40 ${preference.value === value ? 'bg-fl-fg text-fl-bg' : 'text-fl-muted-1 hover:bg-fl-surface-2 hover:text-fl-fg'}`}
                  >
                    {t(value === 'translation' ? 'field_translation' : 'field_definition')}
                  </button>
                ))}
              </div>
            )}
          </div>

          {scopedDue.length > 0 ? (
            <div>
              <p className="text-fl-muted-1 mb-2 text-sm font-medium">
                {t('sessionUpNext')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {scopedDue.slice(0, 3).map((card) => (
                  <span
                    key={card.id}
                    className="border-fl-border bg-fl-surface-2 rounded-full border px-3 py-1 text-sm font-medium"
                  >
                    <TargetLanguageText
                      languageCode={targetLanguageCode}
                      className="text-fl-fg"
                    >
                      {card.word}
                    </TargetLanguageText>
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-fl-muted-1 text-sm">{t('sessionScopeEmpty')}</p>
          )}

          <button
            disabled={generating || scopedDue.length === 0}
            onClick={startSession}
            className="fl-btn-primary min-h-14 w-full rounded-full text-base disabled:opacity-50"
          >
            <BookOpen className="size-5 shrink-0" aria-hidden="true" />
            {t('sessionStart')}
          </button>

          <div className="border-fl-border flex flex-wrap gap-2 border-t pt-4">
            <span className="text-fl-muted-2 w-full text-xs font-semibold tracking-widest uppercase">
              {t('deckTools')}
            </span>
            <Link href="/flashcards/vocabulary" className="fl-btn-secondary">
              <BookOpen className="size-4 shrink-0" aria-hidden="true" />
              {t('myVocabularyBtn')}
            </Link>
            <button
              type="button"
              className="fl-btn-secondary"
              onClick={async () => {
                try {
                  const res = await apiFetch('/api/flashcards/anki-export')
                  if (!res.ok) throw new Error(`${res.status}`)
                  const blob = await res.blob()
                  const url = URL.createObjectURL(blob)
                  const anchor = document.createElement('a')
                  anchor.href = url
                  anchor.download = 'ohlala.apkg'
                  anchor.click()
                  URL.revokeObjectURL(url)
                } catch {
                  setExportError(true)
                }
              }}
            >
              {t('exportAnki')}
            </button>
            <button
              disabled={generating}
              onClick={() => setShowGenerate(!showGenerate)}
              aria-expanded={showGenerate}
              aria-controls="flashcard-generate-panel"
              className="fl-btn-secondary"
            >
              {showGenerate ? (
                <Minus className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Plus className="size-4 shrink-0" aria-hidden="true" />
              )}
              {t('generateBtn')}
            </button>
            {exportError && (
              <p role="alert" className="text-fl-error-fg w-full text-sm">
                {t('exportAnkiError')}
              </p>
            )}
          </div>
        </section>
      )}

      {stage === 'summary' && (
        <section
          className="border-fl-border bg-fl-surface space-y-6 border min-h-0 flex-1 overflow-y-auto p-5 sm:p-8"
          aria-labelledby="flashcard-summary-title"
        >
          <h2
            id="flashcard-summary-title"
            className="text-fl-fg flex items-center gap-3 text-xl font-semibold"
          >
            <Check
              className="text-fl-accent size-6 shrink-0"
              aria-hidden="true"
            />
            {t('sessionSummary')}
          </h2>
          <dl className="grid gap-3 sm:grid-cols-3">
            {[
              {
                label: 'sessionReviewed',
                value: completed.length,
                icon: Layers,
              },
              {
                label: 'sessionXp',
                value: completed.reduce((sum, item) => sum + item.xp, 0),
                icon: Sparkles,
              },
              {
                label: 'sessionRemaining',
                value: dueCards.length,
                icon: Clock,
              },
            ].map(({ label, value, icon: Icon }) => (
              <div
                key={label}
                className={`border p-4 sm:p-5 ${label === 'sessionXp' ? 'border-fl-accent/35 bg-fl-accent/10' : 'border-fl-border bg-fl-bg'}`}
              >
                <dt className="text-fl-muted-1 flex items-center gap-2 text-sm">
                  <Icon
                    className="text-fl-accent size-4 shrink-0"
                    aria-hidden="true"
                  />
                  {t(label)}
                </dt>
                <dd className="text-fl-fg mt-3 text-3xl font-semibold tracking-tight tabular-nums">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {removed > 0 && (
            <p className="text-fl-muted-2 text-sm">
              {t('sessionRemoved', { count: removed })}
            </p>
          )}
          {completed.some((item) => item.quality <= 3) && (
            <div className="space-y-2">
              <h3 className="text-fl-fg font-medium">
                {t('sessionDifficult')}
              </h3>
              <ul className="border-fl-border divide-fl-border divide-y border">
                {completed
                  .filter((item) => item.quality <= 3)
                  .map((item) => (
                    <li
                      key={item.id}
                      className="text-fl-muted-1 flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                    >
                      <TargetLanguageText languageCode={targetLanguageCode}>
                        {item.word}
                      </TargetLanguageText>
                      <span className="border-fl-border bg-fl-bg border px-2 py-1 text-xs">
                        {t(item.quality < 3 ? 'again' : 'hard')}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
          <button
            disabled={generating}
            onClick={() => void loadDue()}
            className="fl-btn-primary w-full sm:w-auto"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            {t('sessionReturn')}
          </button>
          {completed.length > 0 && <PremiumResultOffer feature="flashcards" />}
        </section>
      )}

      {/* Card review */}
      {stage === 'review' && cards.length > 0 && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
          <div className="space-y-3">
            <div className="text-fl-muted-1 flex flex-wrap items-center justify-between gap-3 text-sm">
              <span className="tabular-nums">
                {sessionProcessed + 1} / {sessionTotal} ·{' '}
                {t(
                  isNewCard(cards[current]) ? 'newCards' : 'sessionReviewCard'
                )}
              </span>
              <button
                disabled={
                  reviewing ||
                  reviewError ||
                  managing ||
                  recording ||
                  generating
                }
                onClick={() => setStage('summary')}
                aria-label={t('sessionFinish')}
                className="fl-btn-icon shrink-0"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
            <div
              role="progressbar"
              aria-label={t('sessionProgress')}
              aria-valuenow={sessionProcessed}
              aria-valuemin={0}
              aria-valuemax={sessionTotal}
              className="bg-fl-border h-2 overflow-hidden rounded-full"
            >
              <div
                className="bg-fl-accent h-full transition-[width] duration-300 motion-reduce:transition-none"
                style={{
                  width: `${sessionTotal ? Math.min(100, (sessionProcessed / sessionTotal) * 100) : 0}%`,
                }}
              />
            </div>
          </div>
          {/* ── Standard mode ── */}
          {!speakingMode && (
            <>
              <div className="relative mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
                <div
                  aria-hidden="true"
                  className="border-fl-border bg-fl-surface-2 absolute inset-0 translate-y-3 rotate-1 rounded-2xl border"
                />
                <div
                  aria-hidden="true"
                  className="border-fl-border bg-fl-surface-2 absolute inset-0 translate-y-1.5 rotate-[0.5deg] rounded-2xl border"
                />
              <div
                style={{
                  transform: dragX
                    ? `translateX(${dragX}px) rotate(${dragX / 40}deg)`
                    : undefined,
                }}
                className="border-fl-accent/35 bg-fl-surface relative z-10 flex min-h-0 flex-1 cursor-grab flex-col overflow-hidden rounded-2xl border shadow-sm touch-none active:cursor-grabbing"
                onPointerDown={(event) => {
                  swipeStartX.current = event.clientX
                  dragMovedRef.current = false
                }}
                onPointerMove={(event) => {
                  if (swipeStartX.current !== null) {
                    setDragX(event.clientX - swipeStartX.current)
                  }
                }}
                onPointerUp={(event) => {
                  const startX = swipeStartX.current
                  swipeStartX.current = null
                  const delta = startX !== null ? event.clientX - startX : 0
                  dragMovedRef.current = Math.abs(delta) > 10
                  setDragX(0)
                  if (startX === null || reviewing || reviewError) return
                  if (delta < -80 && flipped) void reviewCard(0)
                  else if (delta > 80 && flipped) void reviewCard(4)
                  else if (delta > 60 && !flipped) setFlipped(true)
                }}
                onPointerCancel={() => {
                  swipeStartX.current = null
                  setDragX(0)
                }}
              >
                <div className="border-fl-border flex items-center justify-between gap-3 border-b px-6 py-4">
                  <div className="flex items-center gap-2">
                    <span className="text-fl-muted-1 text-sm font-medium">
                      {flipped
                        ? t(
                            backContent === 'translation' &&
                              cards[current].translation.trim()
                              ? 'field_translation'
                              : 'back'
                          )
                        : t('front')}
                    </span>
                  </div>
                  <AudioPlayer
                    text={cards[current].word}
                    studyPlanId={cards[current].study_plan_id}
                    size="md"
                  />
                </div>

                <button
                  type="button"
                  aria-expanded={flipped}
                  aria-label={flipped ? t('tapToHide') : t('tapToReveal')}
                  disabled={reviewing || reviewError || managing || generating}
                  onClick={() => {
                    if (dragMovedRef.current) {
                      dragMovedRef.current = false
                      return
                    }
                    setFlipped(!flipped)
                  }}
                  className="hover:bg-fl-surface-2 focus-visible:outline-fl-accent animate-in fade-in zoom-in-95 flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-2.5 overflow-hidden p-4 text-center duration-200 motion-reduce:animate-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60 sm:p-8"
                  key={`${cards[current].id}-${flipped}`}
                >
                  {!flipped ? (
                    <TargetLanguageText
                      as="span"
                      key="front"
                      languageCode={targetLanguageCode}
                      className={`text-fl-fg max-w-full font-bold [overflow-wrap:anywhere] break-words ${cards[current].word.length <= 12 ? 'text-4xl sm:text-6xl' : cards[current].word.length <= 30 ? 'text-3xl sm:text-5xl' : cards[current].word.length <= 60 ? 'text-2xl sm:text-4xl' : 'text-xl sm:text-3xl'}`}
                    >
                      {cards[current].word}
                    </TargetLanguageText>
                  ) : (
                    <>
                      {backContent === 'translation' &&
                      cards[current].translation.trim() ? (
                        <span
                          className={`text-fl-fg-2 max-w-full font-sans leading-relaxed [overflow-wrap:anywhere] break-words ${cards[current].translation.length <= 30 ? 'text-xl sm:text-3xl' : cards[current].translation.length <= 80 ? 'text-lg sm:text-2xl' : 'text-base sm:text-xl'}`}
                        >
                          {cards[current].translation}
                        </span>
                      ) : (
                        <TargetLanguageText
                          languageCode={targetLanguageCode}
                          className="text-fl-fg-2 max-w-full text-lg leading-snug [overflow-wrap:anywhere] break-words sm:text-xl"
                        >
                          {cards[current].definition}
                        </TargetLanguageText>
                      )}
                      {backContent === 'translation' &&
                        cards[current].translation.trim() && (
                          <TargetLanguageText
                            languageCode={targetLanguageCode}
                            className="text-fl-muted-1"
                          >
                            {cards[current].definition}
                          </TargetLanguageText>
                        )}
                      {cards[current].example_sentence && (
                        <TargetLanguageText
                          as="span"
                          languageCode={targetLanguageCode}
                          className="text-fl-muted-1 text-sm italic sm:text-base"
                        >
                          {cards[current].example_sentence}
                        </TargetLanguageText>
                      )}
                      {backContent === 'definition' &&
                        cards[current].translation && (
                          <span className="text-fl-muted-1 border-fl-border mt-1 border-t pt-3 font-sans text-sm leading-relaxed">
                            {cards[current].translation}
                          </span>
                        )}
                    </>
                  )}
                  <span className="text-fl-muted-2 mt-3 inline-flex items-center gap-2 text-sm">
                    <RotateCcw className="size-4 shrink-0" aria-hidden="true" />
                    {flipped ? t('tapToHide') : t('tapToReveal')}
                  </span>
                </button>
              </div>
              </div>

              {flipped && (
                <div
                  role="group"
                  aria-labelledby="flashcard-rating-title"
                  aria-describedby="flashcard-rating-help flashcard-rating-again"
                  className="border-fl-border bg-fl-surface space-y-4 border p-4 sm:p-5"
                >
                  <div className="space-y-1">
                    <p
                      id="flashcard-rating-title"
                      className="text-fl-fg font-sans font-medium"
                    >
                      {t('ratingTitle')}
                    </p>
                    <p
                      id="flashcard-rating-help"
                      className="text-fl-muted-1 font-sans text-sm"
                    >
                      {t('ratingHelp')}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      {
                        key: 'again',
                        q: 0,
                        Icon: X,
                        classes:
                          'border-fl-error-fg/60 text-fl-error-fg bg-fl-error-fg/10 hover:bg-fl-error-fg/20',
                      },
                      {
                        key: 'hard',
                        q: 3,
                        Icon: Minus,
                        classes:
                          'border-fl-warning/60 text-fl-warning bg-fl-warning/10 hover:bg-fl-warning/20',
                      },
                      {
                        key: 'good',
                        q: 4,
                        Icon: Check,
                        classes:
                          'border-fl-success/60 text-fl-success bg-fl-success/10 hover:bg-fl-success/20',
                      },
                      {
                        key: 'easy',
                        q: 5,
                        Icon: Star,
                        classes:
                          'border-fl-accent text-fl-accent-fg bg-fl-accent hover:opacity-90',
                      },
                    ].map(({ key, q, classes, Icon }) => (
                      <div key={q} className="space-y-2 text-center">
                        <button
                          disabled={
                            reviewing || reviewError || managing || generating
                          }
                          onClick={() => reviewCard(q)}
                          aria-describedby={`flashcard-rating-${key}-hint`}
                          className={`${classes} focus-visible:outline-fl-accent flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-2xl border px-2 py-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40`}
                        >
                          <Icon className="size-5 shrink-0" aria-hidden="true" />
                          <span className="text-xs font-semibold sm:text-sm">
                            {t(key)}
                          </span>
                        </button>
                        <p
                          id={`flashcard-rating-${key}-hint`}
                          className="text-fl-muted-1 line-clamp-2 text-xs leading-snug hidden sm:block"
                        >
                          {t(`${key}Hint`)}
                        </p>
                      </div>
                    ))}
                  </div>
                  <p
                    id="flashcard-rating-again"
                    className="border-fl-border text-fl-muted-2 border-t pt-3 text-sm leading-relaxed"
                  >
                    {t('againTomorrow')}
                  </p>
                </div>
              )}
            </>
          )}

          {/* ── Speaking mode ── */}
          {speakingMode && (
            <SpeakingCard
              key={JSON.stringify([
                cards[current].id,
                cards[current].word,
                cards[current].definition,
                cards[current].translation,
                cards[current].example_sentence,
              ])}
              card={cards[current]}
              languageCode={targetLanguageCode}
              disabled={reviewing || reviewError || managing || generating}
              onBusyChange={setRecording}
              onReview={reviewCard}
            />
          )}

          {reviewError && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <p role="alert" className="text-fl-error-fg">
                {tCommon('errorMessage')} {t('reviewRetryHint')}
              </p>
              <button
                className="fl-btn-text"
                disabled={reviewing || managing || recording || generating}
                onClick={() =>
                  void reviewCard(reviewAttempt.current?.quality ?? 4)
                }
              >
                {t('retryReview')}
              </button>
              {reviewCanRefresh && (
                <button
                  className="fl-btn-text"
                  disabled={reviewing}
                  onClick={() => {
                    reviewAttempt.current = null
                    void loadDue()
                  }}
                >
                  {t('refresh')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
