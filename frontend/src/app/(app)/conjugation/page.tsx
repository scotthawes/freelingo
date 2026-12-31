'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { apiFetch } from '@/lib/api'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import { cn } from '@/lib/utils'

const PERSONS = ['je', 'tu', 'il', 'nous', 'vous', 'ils'] as const
const TENSES = [
  'present',
  'imparfait',
  'futur',
  'conditionnel',
  'passe_compose',
  'subjonctif',
  'imperatif',
  'plus_que_parfait',
  'futur_anterieur',
  'conditionnel_passe',
  'subjonctif_passe',
  'infinitif_passe',
  'passe_simple',
  'participe_present',
] as const

const PERSONLESS_TENSES: string[] = ['infinitif_passe', 'participe_present']

function allowedPersons(tense: string): number[] {
  if (tense === 'imperatif') return [1, 3, 4]
  if (PERSONLESS_TENSES.includes(tense)) return [0]
  return [0, 1, 2, 3, 4, 5]
}

type Tense = (typeof TENSES)[number]
type Phase = 'setup' | 'drill' | 'summary'
type AidLevel = 'aided' | 'hint' | 'unaided'

interface VerbOption {
  infinitive: string
  group: string
  reflexive?: boolean
  display?: string
}

interface MasteryEntry {
  infinitive: string
  tense: string
  correct: number
  total: number
}

interface CheckResult {
  correct: boolean
  expected: string
  example_sentence: string
  person_label: string
}

const TENSE_RULES: Record<Tense, string> = {
  present: 'présent : racine + terminaisons -e, -es, -e, -ons, -ez, -ent (irréguliers à apprendre)',
  imparfait: 'imparfait : racine de « nous » au présent + -ais, -ait, -ions, -iez, -aient (être seul irrégulier : ét-)',
  futur: 'futur simple : infinitif (ou radical irrégulier) + -ai, -as, -a, -ons, -ez, -ont',
  conditionnel: 'conditionnel présent : radical du futur + terminaisons de l’imparfait',
  passe_compose: 'passé composé : auxiliaire avoir/être au présent + participe passé',
  subjonctif: 'subjonctif présent : radical des formes « ils » au présent + -e, -es, -e, -ent (nous/vous sur le radical « nous »)',
  imperatif: 'impératif : présent tu (sans -s pour les -ER), nous et vous',
  plus_que_parfait: 'plus-que-parfait : auxiliaire à l’imparfait + participe passé',
  futur_anterieur: 'futur antérieur : auxiliaire au futur + participe passé',
  conditionnel_passe: 'conditionnel passé : auxiliaire au conditionnel + participe passé',
  subjonctif_passe: 'subjonctif passé : auxiliaire au subjonctif + participe passé',
  infinitif_passe: 'infinitif passé : avoir/être + participe passé',
  passe_simple: 'passé simple (écrit/littéraire) : -ai/-as/-a/-âmes/-âtes/-èrent pour les -ER',
  participe_present: 'participe présent : radical de « nous » + -ant (en parlant)',
}

// Longest-first suffix candidates used to split stem/ending for hints & feedback.
const ENDING_CANDIDATES = [
  'issions', 'issez', 'issent', 'issions', 'assions', 'assiez',
  'ions', 'iez', 'ais', 'ait', 'ons', 'ez', 'ent', 'ai', 'as', 'a',
  'es', 'e', 'is', 'it', 's', 't',
]

function splitStemEnding(form: string): [string, string] {
  const clean = form.trim()
  const lastSpace = clean.lastIndexOf(' ')
  const head = lastSpace >= 0 ? clean.slice(0, lastSpace + 1) : ''
  const word = lastSpace >= 0 ? clean.slice(lastSpace + 1) : clean
  for (const ending of ENDING_CANDIDATES) {
    if (word.length > ending.length + 1 && word.endsWith(ending)) {
      return [head + word.slice(0, -ending.length), ending]
    }
  }
  return [head + word.slice(0, Math.max(1, word.length - 2)), word.slice(-2)]
}

function aidLevelFor(entry: MasteryEntry | undefined): AidLevel {
  if (!entry || entry.total === 0) return 'aided'
  const pct = entry.correct / entry.total
  if (pct >= 0.8 && entry.total >= 5) return 'unaided'
  if (pct < 0.5) return 'aided'
  return 'hint'
}

function randomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]
}

export default function ConjugationPage() {
  const t = useTranslations('conjugation')
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [verbs, setVerbs] = useState<VerbOption[] | null>(null)
  const [mastery, setMastery] = useState<MasteryEntry[]>([])
  const [failed, setFailed] = useState(false)
  const [phase, setPhase] = useState<Phase>('setup')
  const [tense, setTense] = useState<Tense>('imparfait')
  const [selectedVerb, setSelectedVerb] = useState<string>('all')
  const [negative, setNegative] = useState(false)
  const [sessionLength, setSessionLength] = useState(10)
  const [prompt, setPrompt] = useState<{ infinitive: string; person: number } | null>(null)
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<CheckResult | null>(null)
  const [checking, setChecking] = useState(false)
  const [streak, setStreak] = useState(0)
  const [bestStreak, setBestStreak] = useState(0)
  const [score, setScore] = useState({ correct: 0, total: 0 })
  const [showHint, setShowHint] = useState(false)
  const [deepLinked, setDeepLinked] = useState(false)

  const loadMastery = async () => {
    try {
      const res = await apiFetch('/api/lessons/conjugation/mastery')
      if (res.ok) setMastery((await res.json()) as MasteryEntry[])
    } catch {
      // Mastery is supplementary; the drill works without it.
    }
  }

  useEffect(() => {
    void loadMastery()
    const params = new URLSearchParams(window.location.search)
    const verbParam = params.get('verb')
    const tenseParam = params.get('tense')
    if (tenseParam && (TENSES as readonly string[]).includes(tenseParam)) {
      setTense(tenseParam as Tense)
    }
    if (verbParam) setSelectedVerb(verbParam)
    if (verbParam || tenseParam) setDeepLinked(true)
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await apiFetch('/api/lessons/conjugation/verbs')
        if (!res.ok) throw new Error(`${res.status}`)
        const data = (await res.json()) as VerbOption[]
        if (!cancelled) setVerbs(data)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const masteryFor = (infinitive: string, tenseValue: string) =>
    mastery.find((m) => m.infinitive === infinitive && m.tense === tenseValue)

  const pickVerb = (): string => {
    if (!verbs?.length) return ''
    if (selectedVerb !== 'all') return selectedVerb
    const weightFor = (verb: VerbOption) => {
      const entry = masteryFor(verb.infinitive, tense)
      if (!entry) return 2
      return 1 + (entry.total - entry.correct) * 2
    }
    const totalWeight = verbs.reduce((sum, v) => sum + weightFor(v), 0)
    let ticket = Math.random() * totalWeight
    for (const verb of verbs) {
      ticket -= weightFor(verb)
      if (ticket <= 0) return verb.infinitive
    }
    return randomItem(verbs).infinitive
  }

  const nextPrompt = () => {
    if (!verbs?.length) return
    setPrompt({
      infinitive: pickVerb(),
      person: randomItem(allowedPersons(tense)),
    })
    setAnswer('')
    setResult(null)
    setShowHint(false)
  }

  // Drilling starts when entering the drill phase (or arrives deep-linked).
  useEffect(() => {
    if (phase === 'drill' && verbs?.length && !prompt) nextPrompt()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, verbs, prompt])

  const startSession = () => {
    setScore({ correct: 0, total: 0 })
    setStreak(0)
    setBestStreak(0)
    setPrompt(null)
    setPhase('drill')
  }

  const finishSession = () => {
    setPhase('summary')
    void loadMastery()
  }

  const check = async () => {
    if (!prompt || checking || !answer.trim()) return
    setChecking(true)
    try {
      const res = await apiFetch('/api/lessons/conjugation/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          infinitive: prompt.infinitive,
          tense,
          person: prompt.person,
          answer: answer.trim(),
          negative,
        }),
      })
      if (!res.ok) throw new Error(`${res.status}`)
      const data = (await res.json()) as CheckResult
      setResult(data)
      setScore((prev) => ({
        correct: prev.correct + (data.correct ? 1 : 0),
        total: prev.total + 1,
      }))
      setStreak((prev) => {
        const nextStreak = data.correct ? prev + 1 : 0
        setBestStreak((best) => Math.max(best, nextStreak))
        return nextStreak
      })
      void loadMastery()
      if (!data.correct) {
        void apiFetch('/api/flashcards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            word: `${prompt.infinitive} — ${tense} — ${PERSONS[prompt.person]}${negative ? ' — ne…pas' : ''}`.slice(0, 100),
            definition: TENSE_RULES[tense],
            example_sentence: data.example_sentence,
            translation: data.expected,
          }),
        })
      }
    } catch {
      setFailed(true)
    } finally {
      setChecking(false)
    }
  }

  const advance = () => {
    if (score.total >= sessionLength) {
      finishSession()
      return
    }
    nextPrompt()
  }

  const weakest = [...mastery]
    .filter((m) => m.total > 0)
    .sort((a, b) => a.correct / a.total - b.correct / b.total || b.total - a.total)
    .slice(0, 5)

  const practiceCombo = (entry: MasteryEntry) => {
    setTense(entry.tense as Tense)
    setSelectedVerb(entry.infinitive)
    setPrompt(null)
    setPhase('drill')
  }

  const promptAid: AidLevel | null = prompt
    ? aidLevelFor(masteryFor(prompt.infinitive, tense))
    : null
  const [expectedStem, expectedEnding] = result
    ? splitStemEnding(result.expected)
    : ['', '']
  const stemHint = prompt
    ? (() => {
        // Preview the stem from the infinitive group rules (imparfait/futur stems).
        const verb = verbs?.find((v) => v.infinitive === prompt.infinitive)
        void verb
        return TENSE_RULES[tense]
      })()
    : ''

  const goalLabel =
    selectedVerb === 'all'
      ? `${t(`tense_${tense}`)} · ${t('allVerbs')}`
      : `${t(`tense_${tense}`)} · ${selectedVerb}`

  return (
    <div className="mx-auto flex h-full min-h-0 max-w-6xl flex-col gap-4 overflow-hidden p-4 sm:p-6">
      {/* Session frame */}
      <div className="flex shrink-0 items-center justify-between gap-3">
        <p className="text-fl-muted-1 text-sm">
          {t('goal')}: <span className="text-fl-fg font-semibold">{goalLabel}</span>
        </p>
        <div className="flex items-center gap-3">
          <span className="text-fl-muted-2 text-sm tabular-nums">
            🔥 {streak}
          </span>
          {phase === 'drill' && (
            <button
              type="button"
              aria-label={t('backToSetup')}
              onClick={() => setPhase('setup')}
              className="fl-btn-icon fl-btn-compact rounded-full text-base"
            >
              ✕
            </button>
          )}
        </div>
      </div>
      <div className="bg-fl-border h-1.5 shrink-0 overflow-hidden rounded-full">
        <div
          className="bg-fl-accent h-full transition-all"
          style={{
            width: `${Math.min(100, (score.total / Math.max(1, sessionLength)) * 100)}%`,
          }}
        />
      </div>

      {failed && (
        <p role="alert" className="text-fl-error-fg shrink-0">
          {t('loadError')}
        </p>
      )}

      {phase === 'setup' && (
        <div className="border-fl-border bg-fl-surface min-h-0 flex-1 space-y-5 overflow-y-auto rounded-2xl border p-5 shadow-sm">
          <div>
            <p className="text-fl-muted-1 mb-2 text-sm font-medium">{t('tense')}</p>
            <div className="flex flex-wrap gap-1.5">
              {TENSES.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={tense === value}
                  onClick={() => setTense(value)}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-sm font-semibold',
                    tense === value
                      ? 'border-fl-accent bg-fl-accent text-fl-accent-fg'
                      : 'border-fl-border text-fl-muted-1 hover:text-fl-fg'
                  )}
                >
                  {t(`tense_${value}`)}
                </button>
              ))}
            </div>
          </div>

          <label className="text-fl-muted-1 flex flex-col gap-1 text-sm">
            {t('verb')}
            <select
              value={selectedVerb}
              onChange={(event) => setSelectedVerb(event.target.value)}
              className="border-fl-border bg-fl-surface-2 text-fl-fg min-h-11 rounded-xl border px-3 py-2"
            >
              <option value="all">{t('allVerbs')}</option>
              {verbs?.map((verb) => (
                <option key={verb.infinitive} value={verb.infinitive}>
                  {verb.display ?? verb.infinitive}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={negative}
              onClick={() => setNegative((value) => !value)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-sm font-semibold',
                negative
                  ? 'border-fl-error-fg bg-fl-error-fg/10 text-fl-error-fg'
                  : 'border-fl-border text-fl-muted-1 hover:text-fl-fg'
              )}
            >
              ne…pas
            </button>
            <div className="flex gap-1.5" role="group" aria-label={t('sessionLength')}>
              {[5, 10, 20].map((length) => (
                <button
                  key={length}
                  type="button"
                  aria-pressed={sessionLength === length}
                  onClick={() => setSessionLength(length)}
                  className={cn(
                    'min-h-11 rounded-full border px-3.5 py-1.5 text-sm font-semibold tabular-nums',
                    sessionLength === length
                      ? 'border-fl-accent bg-fl-accent text-fl-accent-fg'
                      : 'border-fl-border text-fl-muted-1 hover:text-fl-fg'
                  )}
                >
                  {length}
                </button>
              ))}
            </div>
          </div>

          {weakest.length > 0 && (
            <div>
              <p className="text-fl-muted-1 mb-2 text-sm font-medium">
                {t('weakestTitle')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {weakest.map((entry) => (
                  <button
                    key={`${entry.infinitive}-${entry.tense}`}
                    type="button"
                    onClick={() => practiceCombo(entry)}
                    className="border-fl-border bg-fl-surface-2 rounded-full border px-3 py-1.5 text-sm"
                  >
                    <span className="text-fl-fg font-semibold">{entry.infinitive}</span>{' '}
                    <span className="text-fl-muted-1">
                      {t(`tense_${entry.tense}`)} · {entry.correct}/{entry.total}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setScore({ correct: 0, total: 0 })
              setStreak(0)
              setBestStreak(0)
              setPrompt(null)
              setPhase('drill')
            }}
            disabled={!verbs?.length}
            className="fl-btn-brand min-h-14 w-full rounded-full text-base disabled:opacity-50"
          >
            {t('startSession')}
          </button>
          {deepLinked && (
            <p className="text-fl-muted-2 text-xs">{t('deepLinkNote')}</p>
          )}
        </div>
      )}

      {phase === 'drill' && prompt && (
        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[1fr_300px]">
          <div className="border-fl-border bg-fl-surface flex min-h-0 flex-col items-center justify-center gap-4 rounded-2xl border p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <span className="border-fl-accent text-fl-accent rounded-full border px-2.5 py-0.5 text-xs font-semibold">
                {t(`tense_${tense}`)}
              </span>
              {!PERSONLESS_TENSES.includes(tense) && (
                <span className="border-fl-tense-b text-fl-tense-b rounded-full border px-2.5 py-0.5 text-xs font-semibold">
                  {PERSONS[prompt.person]}
                </span>
              )}
              {negative && (
                <span className="border-fl-error-fg text-fl-error-fg rounded-full border px-2.5 py-0.5 text-xs font-semibold">
                  ne…pas
                </span>
              )}
            </div>

            <TargetLanguageText
              as="p"
              languageCode={activeLanguage?.code ?? 'fr-FR'}
              className="text-fl-fg text-center text-4xl font-bold sm:text-6xl"
            >
              {verbs?.find((v) => v.infinitive === prompt.infinitive)?.display ??
                prompt.infinitive}
            </TargetLanguageText>

            {promptAid === 'aided' && (
              <p className="text-fl-muted-1 max-w-md text-center text-sm">
                {PERSONS[prompt.person]} ___ · {stemHint}
              </p>
            )}

            {!result ? (
              <form
                className="flex w-full max-w-md gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void check()
                }}
              >
                <input
                  autoFocus
                  value={answer}
                  onChange={(event) => setAnswer(event.target.value)}
                  placeholder={`${PERSONS[prompt.person]} …`}
                  aria-label={t('placeholder')}
                  className="border-fl-border bg-fl-bg text-fl-fg min-w-0 flex-1 rounded-full border px-4 py-3 text-center text-lg"
                />
                <button
                  type="submit"
                  disabled={!answer.trim() || checking}
                  className="fl-btn-brand min-h-14 shrink-0 rounded-full px-5 disabled:opacity-50"
                >
                  {t('check')}
                </button>
              </form>
            ) : (
              <div className="w-full max-w-md space-y-2 text-center">
                <p
                  role="status"
                  className={cn(
                    'text-lg font-bold',
                    result.correct ? 'text-fl-success' : 'text-fl-error-fg'
                  )}
                >
                  {result.correct ? `✓ ${result.expected}` : `✗ ${result.expected}`}
                </p>
                <p className="text-fl-fg-2">
                  <span className="text-fl-tense-a font-semibold">{expectedStem}</span>
                  <span className="text-fl-tense-b font-semibold">{expectedEnding}</span>
                </p>
                <TargetLanguageText
                  as="p"
                  languageCode={activeLanguage?.code ?? 'fr-FR'}
                  className="text-fl-muted-1 italic"
                >
                  {result.example_sentence}
                </TargetLanguageText>
                <p className="text-fl-muted-2 text-xs">{TENSE_RULES[tense]}</p>
                {!result.correct && (
                  <p className="text-fl-tense-b text-xs font-semibold">
                    {t('addedCard')}
                  </p>
                )}
                <button
                  type="button"
                  onClick={advance}
                  className="fl-btn-brand min-h-12 rounded-full px-6"
                >
                  {score.total >= sessionLength ? t('summaryTitle') : t('next')}
                </button>
              </div>
            )}

            {promptAid === 'hint' && result && !result.correct && (
              <p className="text-fl-muted-1 max-w-md text-center text-sm">
                {stemHint}
              </p>
            )}
            {promptAid === 'aided' && !result && (
              <button
                type="button"
                onClick={() => setShowHint((value) => !value)}
                className="fl-btn-text text-sm"
              >
                {showHint ? t('hideHint') : t('showHint')}
              </button>
            )}
            {promptAid === 'aided' && showHint && (
              <p className="text-fl-muted-1 max-w-md text-center text-sm">
                {TENSE_RULES[tense]}
              </p>
            )}
          </div>

          <aside className="border-fl-border bg-fl-surface hidden min-h-0 overflow-y-auto rounded-2xl border p-4 lg:block">
            <h2 className="text-fl-label text-fl-muted-2 mb-3 font-mono tracking-widest uppercase">
              {t('weakestTitle')}
            </h2>
            <div className="space-y-1.5">
              {weakest.map((entry) => {
                const pct = Math.round((entry.correct / entry.total) * 100)
                return (
                  <button
                    key={`${entry.infinitive}-${entry.tense}`}
                    type="button"
                    onClick={() => practiceCombo(entry)}
                    className="border-fl-border bg-fl-surface-2 flex w-full items-center justify-between rounded-xl border px-3 py-2 text-sm"
                  >
                    <span>
                      <span className="text-fl-fg font-semibold">{entry.infinitive}</span>{' '}
                      <span className="text-fl-muted-1">{t(`tense_${entry.tense}`)}</span>
                    </span>
                    <span
                      className={cn(
                        'font-bold tabular-nums',
                        pct >= 80
                          ? 'text-fl-success'
                          : pct >= 50
                            ? 'text-fl-warning'
                            : 'text-fl-error-fg'
                      )}
                    >
                      {entry.correct}/{entry.total}
                    </span>
                  </button>
                )
              })}
              {weakest.length === 0 && (
                <p className="text-fl-muted-1 text-sm">{t('noMasteryYet')}</p>
              )}
            </div>
          </aside>
        </div>
      )}

      {phase === 'summary' && (
        <div className="border-fl-border bg-fl-surface flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto rounded-2xl border p-6 text-center shadow-sm">
          <p className="text-fl-fg text-3xl font-bold">
            {score.total ? Math.round((score.correct / score.total) * 100) : 0}%
          </p>
          <p className="text-fl-muted-1 text-sm">
            {score.correct}/{score.total} · 🔥 {bestStreak}
          </p>
          {weakest.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1.5">
              {weakest.slice(0, 3).map((entry) => (
                <button
                  key={`${entry.infinitive}-${entry.tense}`}
                  type="button"
                  onClick={() => practiceCombo(entry)}
                  className="border-fl-border bg-fl-surface-2 rounded-full border px-3 py-1.5 text-sm"
                >
                  {entry.infinitive} · {t(`tense_${entry.tense}`)}
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setScore({ correct: 0, total: 0 })
                setStreak(0)
                setBestStreak(0)
                setPrompt(null)
                setPhase('drill')
              }}
              className="fl-btn-brand rounded-full"
            >
              {t('again')}
            </button>
            <button
              type="button"
              onClick={() => setPhase('setup')}
              className="fl-btn-secondary rounded-full"
            >
              {t('backToSetup')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
