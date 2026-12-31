'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'

interface TwoTruthsResult {
  ai_guess: number
  player_lie_index: number
  ai_caught_lie: boolean
  explanation: string
  grammar_notes: string
}

const STARTERS = [
  "L'été dernier, j'ai visité …",
  'Quand j’étais enfant, je jouais …',
  "Chaque année, nous allions …",
]

export default function TwoTruthsPage() {
  const t = useTranslations('games')
  const [statements, setStatements] = useState(['', '', ''])
  const [lieIndex, setLieIndex] = useState<number | null>(null)
  const [result, setResult] = useState<TwoTruthsResult | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [failed, setFailed] = useState(false)

  const canSubmit =
    lieIndex !== null &&
    statements.every((statement) => statement.trim().length >= 3) &&
    !submitting

  const submit = async () => {
    if (!canSubmit) return
    setSubmitting(true)
    setFailed(false)
    try {
      const res = await apiFetch('/api/games/two-truths/guess', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ statements, lie_index: lieIndex }),
      })
      if (!res.ok) throw new Error(`${res.status}`)
      setResult((await res.json()) as TwoTruthsResult)
    } catch {
      setFailed(true)
    } finally {
      setSubmitting(false)
    }
  }

  const reset = () => {
    setStatements(['', '', ''])
    setLieIndex(null)
    setResult(null)
    setFailed(false)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <h1 className="text-fl-fg text-xl font-bold">{t('twoTruthsTitle')}</h1>
      <p className="text-fl-muted-1 text-sm">{t('twoTruthsHowTo')}</p>

      {statements.map((value, i) => (
        <div
          key={i}
          className={cn(
            'border-fl-border bg-fl-surface space-y-2 rounded-xl border p-4',
            lieIndex === i && 'border-fl-tense-b ring-fl-tense-b ring-2'
          )}
        >
          <textarea
            value={value}
            disabled={result !== null}
            onChange={(event) =>
              setStatements((prev) =>
                prev.map((s, idx) => (idx === i ? event.target.value : s))
              )
            }
            placeholder={STARTERS[i]}
            rows={2}
            className="border-fl-border bg-fl-bg text-fl-fg w-full resize-y rounded-lg border px-3 py-2"
            aria-label={`${t('twoTruthsStatement')} ${i + 1}`}
          />
          <button
            type="button"
            aria-pressed={lieIndex === i}
            disabled={result !== null}
            onClick={() => setLieIndex(i)}
            className={cn(
              'fl-btn-compact rounded-full',
              lieIndex === i ? 'fl-btn-brand' : 'fl-btn-secondary'
            )}
          >
            {t('twoTruthsLieLabel')}
          </button>
        </div>
      ))}

      {failed && (
        <p role="alert" className="text-fl-error-fg text-sm">
          {t('twoTruthsError')}
        </p>
      )}

      {!result ? (
        <button
          type="button"
          disabled={!canSubmit}
          onClick={submit}
          className="fl-btn-brand rounded-full disabled:opacity-50"
        >
          {t('twoTruthsSubmit')}
        </button>
      ) : (
        <div className="space-y-3">
          <div
            role="status"
            className={cn(
              'rounded-xl border p-4',
              result.ai_caught_lie
                ? 'border-fl-error-fg bg-fl-error-fg/10'
                : 'border-fl-success bg-fl-success/10'
            )}
          >
            <p className="text-fl-fg font-bold">
              {result.ai_caught_lie ? t('twoTruthsCaught') : t('twoTruthsWon')}
            </p>
            <p className="text-fl-fg-2 mt-1">
              {t('twoTruthsAiGuessed')} “{statements[result.ai_guess]}”
            </p>
          </div>
          <div className="border-fl-border bg-fl-surface space-y-2 rounded-xl border p-4">
            <p className="text-fl-label text-fl-muted-2 font-mono tracking-widest uppercase">
              {t('twoTruthsExplanation')}
            </p>
            <p className="text-fl-fg-2 text-sm leading-relaxed">
              {result.explanation}
            </p>
          </div>
          <div className="border-fl-border bg-fl-surface space-y-2 rounded-xl border p-4">
            <p className="text-fl-label text-fl-muted-2 font-mono tracking-widest uppercase">
              {t('twoTruthsGrammarNotes')}
            </p>
            <p className="text-fl-fg-2 text-sm leading-relaxed">
              {result.grammar_notes}
            </p>
          </div>
          <button
            type="button"
            onClick={reset}
            className="fl-btn-secondary rounded-full"
          >
            {t('twoTruthsPlayAgain')}
          </button>
        </div>
      )}
    </div>
  )
}
