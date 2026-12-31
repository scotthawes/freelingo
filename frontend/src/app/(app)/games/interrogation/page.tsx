'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { apiFetch } from '@/lib/api'
import { AudioPlayer } from '@/components/ui/AudioPlayer'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import { cn } from '@/lib/utils'

interface Suspect {
  name: string
  description: string
}

interface Scenario {
  title: string
  suspects: Suspect[]
  culprit_index: number
  secret_facts: string
  opening: string
}

interface Turn {
  role: 'learner' | 'host'
  text: string
}

export default function InterrogationPage() {
  const t = useTranslations('games')
  const activePlan = useLanguageStore(
    (state) => state.userLanguages.find((l) => l.is_active)?.plan
  )
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [accusation, setAccusation] = useState<number | null>(null)
  const [solved, setSolved] = useState<boolean | null>(null)

  const start = async () => {
    setBusy(true)
    setFailed(false)
    try {
      const res = await apiFetch('/api/games/interrogation/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      if (!res.ok) throw new Error(`${res.status}`)
      const data = (await res.json()) as Scenario
      setScenario(data)
      setTurns([{ role: 'host', text: data.opening }])
      setQuestion('')
      setAccusation(null)
      setSolved(null)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const ask = async () => {
    const trimmed = question.trim()
    if (!scenario || trimmed.length < 3 || busy) return
    setBusy(true)
    setFailed(false)
    const history = turns.map((turn) => ({ role: turn.role, text: turn.text }))
    setTurns((prev) => [...prev, { role: 'learner', text: trimmed }])
    setQuestion('')
    try {
      const res = await apiFetch('/api/games/interrogation/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario, history, question: trimmed }),
      })
      if (!res.ok) throw new Error(`${res.status}`)
      const data = (await res.json()) as { answer: string }
      setTurns((prev) => [...prev, { role: 'host', text: data.answer }])
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const accuse = () => {
    if (!scenario || accusation === null) return
    setSolved(accusation === scenario.culprit_index)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <h1 className="text-fl-fg text-xl font-bold">{t('interrogationTitle')}</h1>
      <p className="text-fl-muted-1 text-sm">{t('interrogationHowTo')}</p>

      {!scenario && (
        <button
          type="button"
          disabled={busy}
          onClick={start}
          className="fl-btn-brand rounded-full disabled:opacity-50"
        >
          {t('interrogationStart')}
        </button>
      )}
      {failed && (
        <p role="alert" className="text-fl-error-fg text-sm">
          {t('interrogationError')}
        </p>
      )}

      {scenario && (
        <>
          <TargetLanguageText
            as="p"
            languageCode={activeLanguage?.code ?? 'fr-FR'}
            className="text-fl-fg text-lg font-semibold"
          >
            {scenario.title}
          </TargetLanguageText>

          <div className="grid gap-2 sm:grid-cols-3">
            {scenario.suspects.map((suspect, i) => (
              <button
                key={suspect.name + i}
                type="button"
                disabled={solved !== null}
                aria-pressed={accusation === i}
                onClick={() => setAccusation(i)}
                className={cn(
                  'border-fl-border bg-fl-surface rounded-xl border p-3 text-left',
                  accusation === i && 'border-fl-tense-b ring-fl-tense-b ring-2',
                  solved !== null &&
                    i === scenario.culprit_index &&
                    'border-fl-success ring-fl-success ring-2'
                )}
              >
                <span className="text-fl-fg block font-semibold">{suspect.name}</span>
                <span className="text-fl-muted-1 block text-sm">
                  {suspect.description}
                </span>
              </button>
            ))}
          </div>
          {solved === null ? (
            <button
              type="button"
              disabled={accusation === null}
              onClick={accuse}
              className="fl-btn-brand rounded-full disabled:opacity-50"
            >
              {t('interrogationAccuse')}
            </button>
          ) : (
            <div
              role="status"
              className={cn(
                'rounded-xl border p-4',
                solved
                  ? 'border-fl-success bg-fl-success/10'
                  : 'border-fl-error-fg bg-fl-error-fg/10'
              )}
            >
              <p className="text-fl-fg font-bold">
                {solved ? t('interrogationSolved') : t('interrogationNotSolved')}
              </p>
              <p className="text-fl-muted-1 mt-1 text-sm">
                {t('interrogationCulprit')} {scenario.suspects[scenario.culprit_index].name}
              </p>
              <button
                type="button"
                onClick={start}
                disabled={busy}
                className="fl-btn-secondary fl-btn-compact mt-3 rounded-full disabled:opacity-50"
              >
                {t('interrogationAgain')}
              </button>
            </div>
          )}

          <div className="space-y-2">
            {turns.map((turn, i) => (
              <div
                key={i}
                className={cn(
                  'max-w-[85%] rounded-xl border p-3',
                  turn.role === 'learner'
                    ? 'border-fl-accent bg-fl-accent/10 ml-auto'
                    : 'border-fl-border bg-fl-surface mr-auto'
                )}
              >
                {turn.role === 'host' && activePlan ? (
                  <div className="flex items-start justify-between gap-2">
                    <TargetLanguageText
                      as="p"
                      languageCode={activeLanguage?.code ?? 'fr-FR'}
                      className="text-fl-fg-2 text-sm leading-relaxed"
                    >
                      {turn.text}
                    </TargetLanguageText>
                    <AudioPlayer
                      text={turn.text}
                      studyPlanId={activePlan.id}
                      size="sm"
                    />
                  </div>
                ) : (
                  <p className="text-fl-fg-2 text-sm leading-relaxed">{turn.text}</p>
                )}
              </div>
            ))}
          </div>

          {solved === null && (
            <div className="flex gap-2">
              <input
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void ask()
                }}
                placeholder={t('interrogationPlaceholder')}
                disabled={busy}
                className="border-fl-border bg-fl-surface text-fl-fg min-w-0 flex-1 rounded-full border px-4 py-2"
                aria-label={t('interrogationAsk')}
              />
              <button
                type="button"
                disabled={busy || question.trim().length < 3}
                onClick={ask}
                className="fl-btn-brand shrink-0 rounded-full disabled:opacity-50"
              >
                {t('interrogationAsk')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
