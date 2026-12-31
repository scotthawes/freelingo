'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { apiFetch } from '@/lib/api'
import { AudioPlayer } from '@/components/ui/AudioPlayer'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import { cn } from '@/lib/utils'

interface Turn {
  role: 'learner' | 'host'
  text: string
  notes?: string
}

const MAX_TURNS = 6

export default function StoryChainPage() {
  const t = useTranslations('games')
  const activePlan = useLanguageStore(
    (state) => state.userLanguages.find((l) => l.is_active)?.plan
  )
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [turns, setTurns] = useState<Turn[]>([])
  const [sentence, setSentence] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const learnerTurns = turns.filter((turn) => turn.role === 'learner').length
  const finished = learnerTurns >= MAX_TURNS

  const start = async () => {
    setBusy(true)
    setFailed(false)
    try {
      const res = await apiFetch('/api/games/story-chain/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      if (!res.ok) throw new Error(`${res.status}`)
      const data = (await res.json()) as { opening: string }
      setTurns([{ role: 'host', text: data.opening }])
      setSentence('')
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    const trimmed = sentence.trim()
    if (trimmed.length < 3 || busy) return
    setBusy(true)
    setFailed(false)
    const history = turns.map((turn) => ({ role: turn.role, text: turn.text }))
    setTurns((prev) => [...prev, { role: 'learner', text: trimmed }])
    setSentence('')
    try {
      const res = await apiFetch('/api/games/story-chain/continue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ history, sentence: trimmed }),
      })
      if (!res.ok) throw new Error(`${res.status}`)
      const data = (await res.json()) as {
        continuation: string
        grammar_notes: string
      }
      setTurns((prev) => [
        ...prev.map((turn, i) =>
          i === prev.length - 1 ? { ...turn, notes: data.grammar_notes } : turn
        ),
        { role: 'host', text: data.continuation },
      ])
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <h1 className="text-fl-fg text-xl font-bold">{t('storyTitle')}</h1>
      <p className="text-fl-muted-1 text-sm">{t('storyHowTo')}</p>

      {turns.length === 0 && (
        <button
          type="button"
          disabled={busy}
          onClick={start}
          className="fl-btn-brand rounded-full disabled:opacity-50"
        >
          {t('storyStart')}
        </button>
      )}
      {failed && (
        <p role="alert" className="text-fl-error-fg text-sm">
          {t('storyError')}
        </p>
      )}

      {turns.length > 0 && (
        <>
          <div className="space-y-2">
            {turns.map((turn, i) => (
              <div
                key={i}
                className={cn(
                  'max-w-[88%] rounded-xl border p-3',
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
                {turn.notes && (
                  <p className="border-fl-border text-fl-muted-1 mt-2 border-t pt-2 text-xs leading-relaxed">
                    <span className="font-semibold">{t('twoTruthsGrammarNotes')}:</span>{' '}
                    {turn.notes}
                  </p>
                )}
              </div>
            ))}
          </div>

          {!finished ? (
            <div className="flex gap-2">
              <textarea
                value={sentence}
                onChange={(event) => setSentence(event.target.value)}
                placeholder={t('storyPlaceholder')}
                disabled={busy}
                rows={2}
                className="border-fl-border bg-fl-surface text-fl-fg min-w-0 flex-1 resize-y rounded-xl border px-3 py-2"
                aria-label={t('storyYourSentence')}
              />
              <button
                type="button"
                disabled={busy || sentence.trim().length < 3}
                onClick={submit}
                className="fl-btn-brand shrink-0 self-start rounded-full disabled:opacity-50"
              >
                {t('storyContinue')}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <p role="status" className="text-fl-fg font-bold">
                {t('storyDone')}
              </p>
              <div className="border-fl-border bg-fl-surface-2 rounded-xl border p-4">
                <p className="text-fl-label text-fl-muted-2 mb-2 font-mono tracking-widest uppercase">
                  {t('storyFullStory')}
                </p>
                {turns.map((turn, i) => (
                  <TargetLanguageText
                    key={i}
                    as="span"
                    languageCode={activeLanguage?.code ?? 'fr-FR'}
                    className="text-fl-fg-2 text-sm leading-relaxed"
                  >
                    {turn.text}{' '}
                  </TargetLanguageText>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setTurns([])
                  setSentence('')
                  setFailed(false)
                }}
                className="fl-btn-secondary rounded-full"
              >
                {t('storyPlayAgain')}
              </button>
            </div>
          )}
          <p className="text-fl-muted-2 text-sm tabular-nums">
            {learnerTurns} / {MAX_TURNS}
          </p>
        </>
      )}
    </div>
  )
}
