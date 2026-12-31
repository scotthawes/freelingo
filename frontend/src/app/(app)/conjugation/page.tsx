'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { apiFetch } from '@/lib/api'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import Link from 'next/link'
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
interface VerbOption {
  infinitive: string
  group: string
  reflexive?: boolean
  display?: string
}

interface MasteryEntry {
  infinitive: string
  tense: string
  person: number
  correct: number
  total: number
}

interface ProgressSummary {
  recent_accuracy: number | null
  previous_accuracy: number | null
  recent_attempts: number
  by_tense: { tense: string; correct: number; total: number }[]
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

type AidStage = 0 | 1 | 2 | 3

function initialStage(entry: MasteryEntry | undefined): AidStage {
  if (!entry || entry.total === 0) return 2
  if (entry.correct / entry.total < 0.5) return 1
  return 0
}

function randomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]
}

export default function ConjugationPage() {
  const t = useTranslations('conjugation')
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [verbs, setVerbs] = useState<VerbOption[] | null>(null)
  const [mastery, setMastery] = useState<MasteryEntry[]>([])
  const [progress, setProgress] = useState<ProgressSummary | null>(null)
  const [failed, setFailed] = useState(false)
  const [phase, setPhase] = useState<Phase>('setup')
  const [focusedTense, setFocusedTense] = useState<Tense | null>(null)
  const [focusedPerson, setFocusedPerson] = useState<number | null>(null)
  const [focusedVerb, setFocusedVerb] = useState<string | null>(null)
  const SESSION_LENGTH = 10
  const [prompt, setPrompt] = useState<{ infinitive: string; tense: Tense; person: number; negative: boolean } | null>(null)
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<CheckResult | null>(null)
  const [checking, setChecking] = useState(false)
  const [score, setScore] = useState({ correct: 0, total: 0 })
  const [deepLinked, setDeepLinked] = useState(false)
  const [stage, setStage] = useState<AidStage>(0)
  const [options, setOptions] = useState<string[]>([])
  const [stemHintText, setStemHintText] = useState<string | null>(null)
  const [wrongOptions, setWrongOptions] = useState<string[]>([])
  const [recorded, setRecorded] = useState(false)
  const [mcqDone, setMcqDone] = useState(false)
  const [startedAtMcq, setStartedAtMcq] = useState(false)
  const [finePointer, setFinePointer] = useState(false)

  const loadProgress = async () => {
    try {
      const res = await apiFetch('/api/lessons/conjugation/progress')
      if (res.ok) setProgress((await res.json()) as ProgressSummary)
    } catch {
      // Progress presentation is best-effort; the drill works without it.
    }
  }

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
      setFocusedTense(tenseParam as Tense)
    }
    if (verbParam) setFocusedVerb(verbParam)
    const personParam = params.get('person')
    if (personParam !== null) {
      const parsed = Number.parseInt(personParam, 10)
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 5) {
        setFocusedPerson(parsed)
      }
    }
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
    void loadProgress()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const masteryFor = (infinitive: string, tenseValue: string, person?: number) => {
    const matches = mastery.filter(
      (m) =>
        m.infinitive === infinitive &&
        m.tense === tenseValue &&
        (person === undefined || m.person === person)
    )
    if (person !== undefined) return matches[0]
    if (matches.length === 0) return undefined
    return matches.reduce(
      (acc, m) => ({
        infinitive: acc.infinitive,
        tense: acc.tense,
        person: acc.person,
        correct: acc.correct + m.correct,
        total: acc.total + m.total,
      }),
      matches[0]
    )
  }

  const pickCombo = (): {
    infinitive: string
    tense: Tense
    person: number
    negative: boolean
  } | null => {
    if (!verbs?.length) return null
    const verbPool = focusedVerb
      ? verbs.filter((v) => v.infinitive === focusedVerb)
      : verbs
    const tensePool: Tense[] = focusedTense ? [focusedTense] : [...TENSES]
    const weightFor = (infinitive: string, tenseValue: Tense) => {
      const entry = masteryFor(infinitive, tenseValue)
      if (!entry || entry.total === 0) return 3
      const failures = entry.total - entry.correct
      const pct = entry.correct / entry.total
      if (pct >= 0.8 && entry.total >= 5) return 0.3
      return 1 + failures * 2
    }
    let totalWeight = 0
    for (const verb of verbPool) {
      for (const tenseValue of tensePool) {
        totalWeight += weightFor(verb.infinitive, tenseValue)
      }
    }
    let ticket = Math.random() * totalWeight
    for (const verb of verbPool) {
      for (const tenseValue of tensePool) {
        ticket -= weightFor(verb.infinitive, tenseValue)
        if (ticket <= 0) {
          return {
            infinitive: verb.infinitive,
            tense: tenseValue,
            person:
              focusedPerson !== null &&
              allowedPersons(tenseValue).includes(focusedPerson)
                ? focusedPerson
                : randomItem(allowedPersons(tenseValue)),
            negative: Math.random() < 0.25,
          }
        }
      }
    }
    const verb = randomItem(verbPool)
    const tenseValue = randomItem(tensePool)
    return {
      infinitive: verb.infinitive,
      tense: tenseValue,
      person:
              focusedPerson !== null &&
              allowedPersons(tenseValue).includes(focusedPerson)
                ? focusedPerson
                : randomItem(allowedPersons(tenseValue)),
      negative: Math.random() < 0.25,
    }
  }

  const fetchAidMaterial = async (target: typeof prompt) => {
    if (!target) return
    try {
      const res = await apiFetch('/api/lessons/conjugation/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          infinitive: target.infinitive,
          tense: target.tense,
          person: target.person,
          negative: target.negative,
        }),
      })
      if (!res.ok) throw new Error(`${res.status}`)
      const data = (await res.json()) as { options: string[]; stem_hint: string | null }
      setOptions(data.options)
      setStemHintText(data.stem_hint)
    } catch {
      // Aids are best-effort: fall back to typed production with no aid
      // material rather than stranding the learner on an empty MCQ grid.
      setStage((prev) => (prev === 2 ? 1 : prev))
    }
  }

  const nextPrompt = () => {
    const combo = pickCombo()
    if (!combo) return
    setPrompt(combo)
    setAnswer('')
    setResult(null)
    setRecorded(false)
    setMcqDone(false)
    setWrongOptions([])
    setOptions([])
    setStemHintText(null)
    const startStage = initialStage(
      masteryFor(combo.infinitive, combo.tense, combo.person)
    )
    setStartedAtMcq(startStage === 2)
    setStage(startStage)
    if (startStage >= 1) void fetchAidMaterial(combo)
  }

  useEffect(() => {
    const mq = window.matchMedia('(pointer: fine)')
    const update = () => setFinePointer(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  // Desktop: keys 1-4 answer MCQ options directly.
  useEffect(() => {
    if (!finePointer || stage !== 2 || !prompt || phase !== 'drill') return
    const handler = (event: KeyboardEvent) => {
      const index = [
        'Digit1',
        'Digit2',
        'Digit3',
        'Digit4',
        'Numpad1',
        'Numpad2',
        'Numpad3',
        'Numpad4',
      ].indexOf(event.code) % 4
      if (index < 0) return
      const option = options[index]
      if (!option || wrongOptions.includes(option) || checking) return
      event.preventDefault()
      void check(option, true)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })

  // Drilling starts when entering the drill phase (or arrives deep-linked).
  useEffect(() => {
    if (phase === 'drill' && verbs?.length && !prompt) nextPrompt()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, verbs, prompt])

  const startSession = () => {
    setScore({ correct: 0, total: 0 })
    setPrompt(null)
    setPhase('drill')
  }

  const finishSession = () => {
    setPhase('summary')
    void loadMastery()
    void loadProgress()
  }

  const check = async (answerText?: string, fromMcq = false) => {
    if (!prompt || checking) return
    const typed = (answerText ?? answer).trim()
    if (!typed) return
    setChecking(true)
    const record = !recorded
    try {
      const res = await apiFetch('/api/lessons/conjugation/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          infinitive: prompt.infinitive,
          tense: prompt.tense,
          person: prompt.person,
          answer: typed,
          negative: prompt.negative,
          record,
        }),
      })
      if (!res.ok) throw new Error(`${res.status}`)
      const data = (await res.json()) as CheckResult
      setRecorded(true)
      if (data.correct) {
        if (record) {
          setScore((prev) => ({ correct: prev.correct + 1, total: prev.total }))
          void loadMastery()
        }
        if (fromMcq && startedAtMcq) {
          // First encounter: recognition completes the prompt. Typed
          // production enters at the stem-aided stage from here on.
          setResult(data)
          setScore((prev) => ({ ...prev, total: prev.total + 1 }))
          return
        }
        if (fromMcq) {
          // Recognition proven after a miss — now produce the form by typing it.
          setMcqDone(true)
          setStage(3)
          setResult(null)
          setAnswer('')
          return
        }
        setResult(data)
        setScore((prev) => ({ ...prev, total: prev.total + 1 }))
        return
      }
      // Miss: escalate aids; the correct form is never shown before correction.
      if (record && !fromMcq) {
        void apiFetch('/api/flashcards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            word: `${prompt.infinitive} — ${prompt.tense} — ${PERSONS[prompt.person]}${prompt.negative ? ' — ne…pas' : ''}`.slice(0, 100),
            definition: TENSE_RULES[prompt.tense],
            example_sentence: data.example_sentence,
            translation: data.expected,
          }),
        })
        void loadMastery()
      }
      setResult(null)
      if (fromMcq) {
        setWrongOptions((prev) => [...prev, typed])
        return
      }
      const nextStage: AidStage = stage === 0 ? 1 : 2
      setStage(nextStage)
      if (nextStage === 2 && options.length === 0) void fetchAidMaterial(prompt)
      setAnswer('')
    } catch {
      setFailed(true)
    } finally {
      setChecking(false)
    }
  }

  const advance = () => {
    if (score.total >= SESSION_LENGTH) {
      finishSession()
      return
    }
    nextPrompt()
  }

  // Desktop: Enter advances once the correct form is showing.
  useEffect(() => {
    if (!result?.correct || phase !== 'drill') return
    const handler = (event: KeyboardEvent) => {
      if (event.code !== 'Enter') return
      // A focused button already activates on Enter natively.
      if ((document.activeElement?.tagName ?? '') === 'BUTTON') return
      event.preventDefault()
      advance()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })



  const [expectedStem, expectedEnding] = result
    ? splitStemEnding(result.expected)
    : ['', '']

  const weakest = [...mastery]
    .filter((m) => m.total > 0 && m.correct / m.total < 0.8)
    .sort(
      (a, b) =>
        a.correct / a.total - b.correct / b.total || b.total - a.total
    )
    .slice(0, 5)

  const GRAMMAR_SLUGS: Partial<Record<Tense, string>> = {
    present: 'verbes-er-present',
    imparfait: 'imparfait',
    passe_compose: 'passe-compose-avoir',
    futur: 'futur-simple',
    conditionnel: 'conditionnel-present',
    subjonctif: 'subjonctif-present',
    imperatif: 'imperatif-affirmatif',
    plus_que_parfait: 'plus-que-parfait',
    futur_anterieur: 'futur-simple',
    conditionnel_passe: 'conditionnel-passe',
    subjonctif_passe: 'subjonctif-passe',
    infinitif_passe: 'passe-compose-avoir',
  }

  const bandFor = (pct: number) =>
    pct >= 0.8 ? t('bandConfident') : pct >= 0.5 ? t('bandBuilding') : t('bandNeedsWork')
  const bandColor = (pct: number) =>
    pct >= 0.8 ? 'bg-fl-success' : pct >= 0.5 ? 'bg-fl-tense-a' : 'bg-fl-error-fg'

  const trendState = (() => {
    const recent = progress?.recent_accuracy
    const previous = progress?.previous_accuracy
    if (recent === null || recent === undefined) return null
    if (previous === null || previous === undefined) return 'flat' as const
    if (recent >= previous + 0.03) return 'up' as const
    if (recent <= previous - 0.03) return 'down' as const
    return 'flat' as const
  })()

  const sessionTargets = (() => {
    const seen = new Set<string>()
    const labels: string[] = []
    for (const entry of weakest) {
      const key = `${entry.tense}-${entry.person}`
      if (seen.has(key)) continue
      seen.add(key)
      const tenseLabel = t(`tense_${entry.tense}`)
      labels.push(
        PERSONLESS_TENSES.includes(entry.tense as Tense)
          ? tenseLabel
          : `${tenseLabel} (${PERSONS[entry.person]})`
      )
      if (labels.length === 2) break
    }
    return labels.join(' · ')
  })()

  const goalLabel =
    focusedTense || focusedVerb
      ? `${focusedTense ? t(`tense_${focusedTense}`) : t('goalAutoTenses')}${
          focusedVerb ? ` · ${focusedVerb}` : ''
        }`
      : t('goalAuto')

  return (
    <div className="mx-auto flex h-full min-h-0 max-w-6xl flex-col gap-4 overflow-hidden p-4 sm:p-6">
      {/* Session frame */}
      <div className="flex shrink-0 items-center justify-between gap-3">
        <p className="text-fl-muted-1 text-sm">
          {t('goal')}: <span className="text-fl-fg font-semibold">{goalLabel}</span>
        </p>
        <div className="flex items-center gap-3">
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
      {failed && (
        <p role="alert" className="text-fl-error-fg shrink-0">
          {t('loadError')}
        </p>
      )}

      {phase === 'setup' && (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          <div className="border-fl-border bg-fl-surface rounded-2xl border p-5 text-center shadow-sm">
            <button
              type="button"
              onClick={() => {
                setScore({ correct: 0, total: 0 })
                setPrompt(null)
                setPhase('drill')
              }}
              disabled={!verbs?.length}
              className="fl-btn-brand min-h-16 w-full rounded-full text-lg disabled:opacity-50"
            >
              {t('startSession')}
            </button>
            <p className="text-fl-muted-1 mx-auto mt-3 max-w-xl text-sm leading-relaxed">
              {sessionTargets
                ? focusedTense || focusedVerb
                  ? t('goalFocused')
                  : t('sessionTargets', { targets: sessionTargets })
                : focusedTense || focusedVerb
                  ? t('goalFocused')
                  : t('goalAuto')}
            </p>
          </div>

          {progress && progress.recent_attempts > 0 && (
            <div className="border-fl-border bg-fl-surface rounded-2xl border p-5 shadow-sm">
              <p className="text-fl-muted-1 text-xs font-semibold tracking-wider uppercase">
                {t('progressTitle')}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span className="text-fl-fg text-2xl font-bold">
                  {trendState === 'up'
                    ? t('progressSteady')
                    : trendState === 'down'
                      ? t('progressKeepGoing')
                      : t('progressBuilding')}
                </span>
                {trendState && (
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-1 text-xs font-bold',
                      trendState === 'up' &&
                        'bg-fl-success/15 text-fl-success',
                      trendState === 'down' &&
                        'bg-fl-error-fg/15 text-fl-error-fg',
                      trendState === 'flat' && 'bg-fl-surface-2 text-fl-muted-1'
                    )}
                  >
                    {trendState === 'up'
                      ? `▲ ${t('trendUp')}`
                      : trendState === 'down'
                        ? `▼ ${t('trendDown')}`
                        : t('trendFlat')}
                  </span>
                )}
              </div>

              <p className="text-fl-muted-1 mt-4 mb-1 text-xs font-semibold tracking-wider uppercase">
                {t('byTenseTitle')}
              </p>
              <div>
                {progress.by_tense
                  .filter((entry) => entry.total > 0)
                  .sort(
                    (a, b) =>
                      a.correct / a.total - b.correct / b.total
                  )
                  .map((entry) => {
                    const pct = entry.correct / entry.total
                    return (
                      <div
                        key={entry.tense}
                        className="grid grid-cols-[110px_1fr_84px] items-center gap-3 py-1.5"
                      >
                        <span className="text-fl-fg-2 text-sm font-medium">
                          {t(`tense_${entry.tense}`)}
                        </span>
                        <div className="bg-fl-surface-2 h-2.5 overflow-hidden rounded-full">
                          <div
                            className={cn('h-full rounded-full', bandColor(pct))}
                            style={{ width: `${Math.round(pct * 100)}%` }}
                          />
                        </div>
                        <span className="text-fl-muted-1 text-right text-xs font-semibold">
                          {bandFor(pct)}
                        </span>
                      </div>
                    )
                  })}
              </div>
            </div>
          )}

          <div className="border-fl-border bg-fl-surface rounded-2xl border p-5 shadow-sm">

          {weakest.length > 0 && (
            <div>
              <p className="text-fl-muted-1 mb-2 text-sm font-medium">
                {t('weakestTitle')}
              </p>
              <div className="space-y-2">
                {weakest.map((entry) => (
                  <div
                    key={`${entry.infinitive}-${entry.tense}-${entry.person}`}
                    className="border-fl-border bg-fl-surface-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2"
                  >
                    <span className="text-fl-fg font-semibold">
                      {verbs?.find((v) => v.infinitive === entry.infinitive)
                        ?.display ?? entry.infinitive}
                    </span>
                    <span className="text-fl-muted-1 text-sm">
                      {t(`tense_${entry.tense}`)} · {PERSONS[entry.person]}
                    </span>
                    <span className="text-fl-error-fg text-sm font-semibold">
                      {entry.total <= 3 ? t('bandJustStarting') : t('bandNeedsWork')}
                    </span>
                    <span className="text-fl-muted-2 w-full text-xs">
                      {TENSE_RULES[entry.tense as Tense]}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-3">
                      <Link
                        href={`/grammar/${GRAMMAR_SLUGS[entry.tense as Tense] ?? ''}`}
                        className="text-fl-accent text-sm underline-offset-4 hover:underline"
                      >
                        {t('grammarLink')}
                      </Link>
                      <Link
                        href={`/conjugation/table?verb=${encodeURIComponent(entry.infinitive)}`}
                        className="text-fl-accent text-sm underline-offset-4 hover:underline"
                      >
                        {t('tableLink')}
                      </Link>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {deepLinked && (
            <p className="text-fl-muted-2 text-xs">{t('deepLinkNote')}</p>
          )}
          </div>
        </div>
      )}

      {phase === 'drill' && prompt && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="border-fl-border bg-fl-surface flex min-h-0 flex-col items-center justify-center gap-4 rounded-2xl border p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <span className="border-fl-accent text-fl-accent rounded-full border px-2.5 py-0.5 text-xs font-semibold">
                {t(`tense_${prompt.tense}`)}
              </span>
              {!PERSONLESS_TENSES.includes(prompt.tense) && (
                <span className="border-fl-tense-b text-fl-tense-b rounded-full border px-2.5 py-0.5 text-xs font-semibold">
                  {PERSONS[prompt.person]}
                </span>
              )}
              {prompt.negative && (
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

            {stage >= 1 && stemHintText && (
              <p role="status" className="text-fl-muted-1 max-w-md text-center text-sm">
                {t('stemHint', { stem: stemHintText })}
              </p>
            )}
            {mcqDone && (
              <p role="status" className="text-fl-success max-w-md text-center text-sm font-semibold">
                {t('mcqTypedNow')}
              </p>
            )}

            {stage === 2 && options.length > 0 && !result ? (
              <div className="grid w-full max-w-md grid-cols-2 gap-2">
                {options.map((option, index) => (
                  <button
                    key={option}
                    type="button"
                    disabled={wrongOptions.includes(option) || checking}
                    onClick={() => void check(option, true)}
                    className={cn(
                      'fl-btn-secondary min-h-14 rounded-2xl px-3 text-lg font-bold disabled:opacity-50',
                      wrongOptions.includes(option) && 'line-through'
                    )}
                  >
                    {finePointer && (
                      <span className="border-fl-border-2 text-fl-muted-1 mr-2 inline-flex h-6 w-6 items-center justify-center rounded-md border align-middle font-mono text-xs">
                        {index + 1}
                      </span>
                    )}
                    {option}
                  </button>
                ))}
              </div>
            ) : !result ? (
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
                <p className="text-fl-muted-2 text-xs">{TENSE_RULES[prompt.tense]}</p>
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
                  {score.total >= SESSION_LENGTH ? t('summaryTitle') : t('next')}
                </button>
              </div>
            )}

          </div>

        </div>
      )}

      {phase === 'summary' && (
        <div className="border-fl-border bg-fl-surface flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto rounded-2xl border p-6 text-center shadow-sm">
          <p className="text-fl-fg text-2xl font-bold">{t('summaryTitle')}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setScore({ correct: 0, total: 0 })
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
