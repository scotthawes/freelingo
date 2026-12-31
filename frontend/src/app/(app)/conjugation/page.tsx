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

interface MasteryEntry {
  infinitive: string
  tense: string
  correct: number
  total: number
}

interface VerbOption {
  infinitive: string
  group: string
  reflexive?: boolean
  display?: string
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

function randomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]
}

export default function ConjugationPage() {
  const t = useTranslations('conjugation')
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [verbs, setVerbs] = useState<VerbOption[] | null>(null)
  const [mastery, setMastery] = useState<MasteryEntry[]>([])

  const loadMastery = async () => {
    try {
      const res = await apiFetch('/api/lessons/conjugation/mastery')
      if (res.ok) setMastery((await res.json()) as MasteryEntry[])
    } catch {
      // Mastery is supplementary; the drill works without it.
    }
  }
  const [failed, setFailed] = useState(false)
  const [tense, setTense] = useState<Tense>('present')
  const [negative, setNegative] = useState(false)
  const [selectedVerb, setSelectedVerb] = useState<string>('all')
  const [prompt, setPrompt] = useState<{ infinitive: string; person: number } | null>(null)
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<CheckResult | null>(null)
  const [checking, setChecking] = useState(false)
  const [streak, setStreak] = useState(0)
  const [score, setScore] = useState({ correct: 0, total: 0 })

  useEffect(() => {
    void loadMastery()
    const params = new URLSearchParams(window.location.search)
    const verbParam = params.get('verb')
    if (verbParam) setSelectedVerb(verbParam)
    const tenseParam = params.get('tense')
    if (tenseParam && (TENSES as readonly string[]).includes(tenseParam)) {
      setTense(tenseParam as Tense)
    }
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

  const pickVerb = (): string => {
    if (!verbs?.length) return ''
    if (selectedVerb !== 'all') return selectedVerb
    const weightFor = (verb: VerbOption) => {
      const entry = mastery.find(
        (m) => m.infinitive === verb.infinitive && m.tense === tense
      )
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
    const infinitive = pickVerb()
    setPrompt({ infinitive, person: randomItem(allowedPersons(tense)) })
    setAnswer('')
    setResult(null)
  }

  useEffect(() => {
    if (verbs?.length && !prompt) nextPrompt()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verbs, prompt, tense, selectedVerb])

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
      setStreak((prev) => (data.correct ? prev + 1 : 0))
      void loadMastery()
      if (!data.correct) {
        // Misses become SRS grammar cards (fire-and-forget).
        void loadMastery()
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

  return (
    <div className="mx-auto flex h-full min-h-0 max-w-2xl flex-col gap-4 overflow-hidden p-6">
      <div className="shrink-0">
        <h1 className="text-fl-fg text-xl font-bold">{t('title')}</h1>
        <p className="text-fl-muted-1 mt-1 text-sm">{t('howTo')}</p>
      </div>

      <div className="flex shrink-0 flex-wrap gap-1.5" role="group" aria-label={t('tense')}>
        {TENSES.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={tense === value}
            onClick={() => {
              setTense(value)
              setResult(null)
              setPrompt(null)
            }}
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

      <div className="flex shrink-0 flex-wrap gap-1.5">
        <button
          type="button"
          aria-pressed={negative}
          onClick={() => {
            setNegative((value) => !value)
            setResult(null)
          }}
          className={cn(
            'rounded-full border px-3 py-1.5 text-sm font-semibold',
            negative
              ? 'border-fl-error-fg bg-fl-error-fg/10 text-fl-error-fg'
              : 'border-fl-border text-fl-muted-1 hover:text-fl-fg'
          )}
        >
          ne…pas
        </button>
      </div>

      <label className="text-fl-muted-1 flex shrink-0 flex-col gap-1 text-sm">
        {t('verb')}
        <select
          value={selectedVerb}
          onChange={(event) => setSelectedVerb(event.target.value)}
          className="border-fl-border bg-fl-surface text-fl-fg min-h-11 rounded-xl border px-3 py-2"
        >
          <option value="all">{t('allVerbs')}</option>
          {verbs?.map((verb) => (
            <option key={verb.infinitive} value={verb.infinitive}>
              {verb.display ?? verb.infinitive}
            </option>
          ))}
        </select>
      </label>

      {failed && (
        <p role="alert" className="text-fl-error-fg">
          {t('loadError')}
        </p>
      )}

      {prompt && (
        <div className="border-fl-border bg-fl-surface flex min-h-0 flex-1 flex-col rounded-2xl border p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <span className="border-fl-accent text-fl-accent rounded-full border px-2.5 py-0.5 text-xs font-semibold">
              {t(`tense_${tense}`)}
            </span>
            {!PERSONLESS_TENSES.includes(tense) && (
              <span className="border-fl-tense-b text-fl-tense-b rounded-full border px-2.5 py-0.5 text-xs font-semibold">
                {PERSONS[prompt.person]}
              </span>
            )}
          </div>
          <TargetLanguageText
            as="p"
            languageCode={activeLanguage?.code ?? 'fr-FR'}
            className="text-fl-fg py-8 text-center text-4xl font-bold sm:text-5xl"
          >
            {verbs?.find((v) => v.infinitive === prompt.infinitive)?.display ??
              prompt.infinitive}
          </TargetLanguageText>

          {!result ? (
            <form
              className="mx-auto flex w-full max-w-md gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                void check()
              }}
            >
              <input
                autoFocus
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                placeholder={t('placeholder')}
                aria-label={t('placeholder')}
                className="border-fl-border bg-fl-bg text-fl-fg min-w-0 flex-1 rounded-full border px-4 py-3 text-center text-lg"
              />
              <button
                type="submit"
                disabled={!answer.trim() || checking}
                className="fl-btn-brand shrink-0 rounded-full disabled:opacity-50"
              >
                {t('check')}
              </button>
            </form>
          ) : (
            <div className="mx-auto w-full max-w-md space-y-2 text-center">
              <p
                role="status"
                className={cn(
                  'text-lg font-bold',
                  result.correct ? 'text-fl-success' : 'text-fl-error-fg'
                )}
              >
                {result.correct ? `✓ ${result.expected}` : `✗ ${result.expected}`}
              </p>
              <TargetLanguageText
                as="p"
                languageCode={activeLanguage?.code ?? 'fr-FR'}
                className="text-fl-muted-1 italic"
              >
                {result.example_sentence}
              </TargetLanguageText>
              <button
                type="button"
                onClick={nextPrompt}
                className="fl-btn-brand rounded-full"
              >
                {t('next')}
              </button>
            </div>
          )}

          <div className="mt-auto flex items-center justify-between pt-4 text-sm tabular-nums">
            <span className="text-fl-muted-2">
              {t('streak')}: {streak} 🔥
            </span>
            <span className="text-fl-muted-2">
              {t('score')}: {score.correct}/{score.total}
            </span>
          </div>
        </div>
      )}

      {mastery.filter((m) => m.total > 0).length > 0 && (
        <div className="border-fl-border bg-fl-surface shrink-0 space-y-2 rounded-xl border p-4">
          <h2 className="text-fl-fg text-sm font-semibold">{t('weakestTitle')}</h2>
          <ul className="space-y-1.5">
            {[...mastery]
              .sort(
                (a, b) =>
                  a.correct / a.total - b.correct / b.total || b.total - a.total
              )
              .slice(0, 5)
              .map((entry) => (
                <li
                  key={`${entry.infinitive}-${entry.tense}`}
                  className="flex flex-wrap items-center justify-between gap-2 text-sm"
                >
                  <span>
                    <TargetLanguageText
                      languageCode={activeLanguage?.code ?? 'fr-FR'}
                      className="text-fl-fg font-semibold"
                    >
                      {entry.infinitive}
                    </TargetLanguageText>{' '}
                    <span className="text-fl-muted-1">
                      · {t(`tense_${entry.tense}`)} · {entry.correct}/{entry.total}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTense(entry.tense as Tense)
                      setSelectedVerb(entry.infinitive)
                      setPrompt({
                        infinitive: entry.infinitive,
                        person: randomItem(allowedPersons(entry.tense)),
                      })
                      setAnswer('')
                      setResult(null)
                    }}
                    className="fl-btn-secondary fl-btn-compact rounded-full"
                  >
                    {t('practiceThis')}
                  </button>
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  )
}
