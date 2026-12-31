'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AudioPlayer } from '@/components/ui/AudioPlayer'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import { cn } from '@/lib/utils'

interface PlaceObject {
  name: string
  emoji: string
}

const OBJECTS: PlaceObject[] = [
  { name: 'le chat', emoji: '🐱' },
  { name: 'le livre', emoji: '📚' },
  { name: 'le ballon', emoji: '⚽' },
  { name: 'la plante', emoji: '🪴' },
  { name: 'la pomme', emoji: '🍎' },
  { name: "l'ours", emoji: '🧸' },
  { name: 'le chien', emoji: '🐶' },
  { name: 'la lampe', emoji: '💡' },
]

interface Slot {
  cell: number
  phrase: string
  object: PlaceObject
}

const SLOTS: { cell: number; phrase: string }[] = [
  { cell: 1, phrase: 'sur la table' },
  { cell: 7, phrase: 'sous la table' },
  { cell: 3, phrase: 'à gauche de la table' },
  { cell: 5, phrase: 'à droite de la table' },
  { cell: 0, phrase: 'dans le coin en haut à gauche' },
  { cell: 8, phrase: 'dans le coin en bas à droite' },
]

function shuffled<T>(items: T[]): T[] {
  return [...items].sort(() => Math.random() - 0.5)
}

function dealRound(): Slot[] {
  const objects = shuffled(OBJECTS)
  return shuffled(SLOTS)
    .slice(0, 5)
    .map((slot, i) => ({ ...slot, object: objects[i] }))
}

export default function PlaceObjectsPage() {
  const t = useTranslations('games')
  const activePlan = useLanguageStore(
    (state) => state.userLanguages.find((l) => l.is_active)?.plan
  )
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [slots, setSlots] = useState<Slot[]>(() => dealRound())
  const [roundIndex, setRoundIndex] = useState(0)
  const [placed, setPlaced] = useState<Record<number, PlaceObject>>({})
  const [mistakes, setMistakes] = useState(0)
  const [feedback, setFeedback] = useState<'correct' | 'wrong' | null>(null)
  const [finished, setFinished] = useState(false)

  const current = slots[roundIndex]
  const instruction = useMemo(
    () => (current ? `${cap(current.object.name)} est ${current.phrase}.` : ''),
    [current]
  )

  const placeAt = (cell: number) => {
    if (!current || finished) return
    if (cell === current.cell) {
      setPlaced((prev) => ({ ...prev, [cell]: current.object }))
      setFeedback('correct')
      window.setTimeout(() => {
        setFeedback(null)
        if (roundIndex + 1 >= slots.length) {
          setFinished(true)
        } else {
          setRoundIndex((value) => value + 1)
        }
      }, 700)
    } else {
      setMistakes((value) => value + 1)
      setFeedback('wrong')
      window.setTimeout(() => setFeedback(null), 700)
    }
  }

  const newGame = () => {
    setSlots(dealRound())
    setRoundIndex(0)
    setPlaced({})
    setMistakes(0)
    setFeedback(null)
    setFinished(false)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-fl-fg text-xl font-bold">{t('placeTitle')}</h1>
        <button
          type="button"
          onClick={newGame}
          className="fl-btn-secondary fl-btn-compact rounded-full"
        >
          {t('placePlayAgain')}
        </button>
      </div>

      {!finished && current && (
        <div className="border-fl-border bg-fl-surface-2 flex items-start justify-between gap-3 rounded-xl border p-4">
          <div>
            <TargetLanguageText
              as="p"
              languageCode={activeLanguage?.code ?? 'fr-FR'}
              className="text-fl-fg text-lg"
            >
              {instruction}
            </TargetLanguageText>
            <p className="text-fl-muted-1 mt-1 text-sm">{t('placeHowTo')}</p>
          </div>
          {activePlan && (
            <AudioPlayer
              text={instruction}
              studyPlanId={activePlan.id}
              size="md"
            />
          )}
        </div>
      )}

      <div
        className={cn(
          'grid grid-cols-3 gap-2',
          feedback === 'wrong' && 'animate-in shake'
        )}
        role="grid"
        aria-label={t('placeTitle')}
      >
        {Array.from({ length: 9 }, (_, cell) => {
          const isAnchor = cell === 4
          const placedObject = placed[cell]
          return (
            <button
              key={cell}
              type="button"
              disabled={isAnchor || finished}
              onClick={() => placeAt(cell)}
              aria-label={isAnchor ? 'la table' : `cell-${cell + 1}`}
              className={cn(
                'flex aspect-square items-center justify-center rounded-xl border text-4xl',
                isAnchor
                  ? 'border-fl-border bg-fl-surface-2 cursor-default'
                  : 'border-fl-border bg-fl-surface hover:border-fl-accent',
                feedback === 'correct' && placedObject && 'border-fl-success'
              )}
            >
              {isAnchor ? (
                <span className="text-center">
                  <span className="block">🪑</span>
                  <TargetLanguageText
                    as="span"
                    languageCode={activeLanguage?.code ?? 'fr-FR'}
                    className="text-fl-muted-1 block text-xs"
                  >
                    la table
                  </TargetLanguageText>
                </span>
              ) : placedObject ? (
                placedObject.emoji
              ) : (
                <span className="text-fl-muted-4 text-lg">·</span>
              )}
            </button>
          )
        })}
      </div>

      {feedback === 'correct' && (
        <p role="status" className="text-fl-success font-semibold">
          {t('placeCorrect')}
        </p>
      )}
      {feedback === 'wrong' && (
        <p role="status" className="text-fl-error-fg font-semibold">
          {t('placeWrong')}
        </p>
      )}

      {finished && (
        <div className="border-fl-success bg-fl-success/10 space-y-2 rounded-xl border p-4">
          <p className="text-fl-fg font-bold">{t('placeDone')}</p>
          <p className="text-fl-muted-1 text-sm tabular-nums">
            {t('placeMistakes')} {mistakes}
          </p>
          <ul className="space-y-1">
            {slots.map((slot) => (
              <li key={slot.cell}>
                <TargetLanguageText
                  as="span"
                  languageCode={activeLanguage?.code ?? 'fr-FR'}
                  className="text-fl-fg-2 text-sm italic"
                >
                  {cap(slot.object.name)} est {slot.phrase}.
                </TargetLanguageText>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}
