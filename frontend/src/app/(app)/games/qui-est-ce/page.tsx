'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AudioPlayer } from '@/components/ui/AudioPlayer'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import { cn } from '@/lib/utils'

type Gender = 'm' | 'f'

interface Character {
  id: number
  name: string
  gender: Gender
  tall: boolean
  hair: 'roux' | 'noirs' | 'blonds' | 'bruns' | 'chauve'
  glasses: boolean
  beard: boolean
  hat: boolean
  shirt: string
}

const MALE_NAMES = ['Hugo', 'Lucas', 'Louis', 'Raphaël', 'Adam', 'Jules']
const FEMALE_NAMES = ['Léa', 'Chloé', 'Manon', 'Emma', 'Jade', 'Lina']
const SHIRTS = ['rouge', 'bleue', 'verte', 'noire', 'blanche', 'jaune']
const HAIR_MALE = ['roux', 'noirs', 'blonds', 'bruns', 'chauve'] as const
const HAIR_FEMALE = ['roux', 'noirs', 'blonds', 'bruns'] as const

const HAIR_COLORS: Record<string, string> = {
  roux: '#b45309',
  noirs: '#1f2937',
  blonds: '#eab308',
  bruns: '#78350f',
  chauve: '#d6d3d1',
}
const SHIRT_COLORS: Record<string, string> = {
  rouge: '#dc2626',
  bleue: '#2563eb',
  verte: '#16a34a',
  noire: '#111827',
  blanche: '#f8fafc',
  jaune: '#facc15',
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]
}

function dealCharacters(): Character[] {
  const used = new Set<string>()
  const make = (name: string, gender: Gender, id: number): Character => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const character: Character = {
        id,
        name,
        gender,
        tall: Math.random() > 0.5,
        hair: gender === 'm' ? pick(HAIR_MALE) : pick(HAIR_FEMALE),
        glasses: Math.random() > 0.55,
        beard: gender === 'm' && Math.random() > 0.6,
        hat: Math.random() > 0.7,
        shirt: pick(SHIRTS),
      }
      const signature = [
        character.gender,
        character.tall,
        character.hair,
        character.glasses,
        character.beard,
        character.hat,
        character.shirt,
      ].join('|')
      if (!used.has(signature)) {
        used.add(signature)
        return character
      }
    }
    return {
      id,
      name,
      gender,
      tall: id % 2 === 0,
      hair: 'bruns',
      glasses: false,
      beard: false,
      hat: false,
      shirt: pick(SHIRTS),
    }
  }
  const characters = [
    ...MALE_NAMES.map((name, i) => make(name, 'm', i)),
    ...FEMALE_NAMES.map((name, i) => make(name, 'f', 6 + i)),
  ]
  return characters.sort(() => Math.random() - 0.5)
}

function describe(character: Character): string[] {
  const pronoun = character.gender === 'm' ? 'Il' : 'Elle'
  const sentences: string[] = []
  sentences.push(
    character.tall
      ? `${pronoun} est ${character.gender === 'm' ? 'grand' : 'grande'}.`
      : `${pronoun} est ${character.gender === 'm' ? 'petit' : 'petite'}.`
  )
  if (character.hair === 'chauve') {
    sentences.push(`${pronoun} est chauve.`)
  } else {
    sentences.push(`${pronoun} a les cheveux ${character.hair}.`)
  }
  if (character.glasses) sentences.push(`${pronoun} porte des lunettes.`)
  if (character.beard) sentences.push(`${pronoun} a une barbe.`)
  if (character.hat) sentences.push(`${pronoun} porte un chapeau.`)
  sentences.push(`${pronoun} porte une chemise ${character.shirt}.`)
  return sentences
}

export default function QuiEstCePage() {
  const t = useTranslations('games')
  const activePlan = useLanguageStore(
    (state) => state.userLanguages.find((l) => l.is_active)?.plan
  )
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [game, setGame] = useState(() => {
    const chars = dealCharacters()
    return {
      characters: chars,
      secret: chars[Math.floor(Math.random() * chars.length)],
    }
  })
  const { characters, secret } = game
  const clues = useMemo(() => describe(secret), [secret])
  const [eliminated, setEliminated] = useState<Set<number>>(new Set())
  const [selected, setSelected] = useState<number | null>(null)
  const [guessesLeft, setGuessesLeft] = useState(3)
  const [won, setWon] = useState<boolean | null>(null)

  const newGame = () => {
    const chars = dealCharacters()
    setGame({
      characters: chars,
      secret: chars[Math.floor(Math.random() * chars.length)],
    })
    setEliminated(new Set())
    setSelected(null)
    setGuessesLeft(3)
    setWon(null)
  }

  const guess = () => {
    if (selected === null || won !== null) return
    if (selected === secret.id) {
      setWon(true)
      return
    }
    const remaining = guessesLeft - 1
    setGuessesLeft(remaining)
    if (remaining <= 0) setWon(false)
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-fl-fg text-xl font-bold">{t('quiEstCeTitle')}</h1>
        <button
          type="button"
          onClick={newGame}
          className="fl-btn-secondary fl-btn-compact rounded-full"
        >
          {t('quiEstCeNewGame')}
        </button>
      </div>

      <div className="border-fl-border bg-fl-surface-2 space-y-2 rounded-xl border p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            {clues.map((clue) => (
              <TargetLanguageText
                key={clue}
                as="p"
                languageCode={activeLanguage?.code ?? 'fr-FR'}
                className="text-fl-fg text-base"
              >
                {clue}
              </TargetLanguageText>
            ))}
          </div>
          {activePlan && (
            <AudioPlayer
              text={clues.join(' ')}
              studyPlanId={activePlan.id}
              size="md"
            />
          )}
        </div>
        <p className="text-fl-muted-1 text-sm">{t('quiEstCeHowTo')}</p>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {characters.map((character) => {
          const isEliminated = eliminated.has(character.id)
          const isSelected = selected === character.id
          const isSecret = won !== null && character.id === secret.id
          return (
            <div
              key={character.id}
              className={cn(
                'border-fl-border bg-fl-surface rounded-xl border p-3 text-center transition-opacity',
                isEliminated && 'opacity-35',
                isSelected && 'border-fl-accent ring-fl-accent ring-2',
                isSecret && 'border-fl-success ring-fl-success ring-2'
              )}
            >
              <button
                type="button"
                aria-pressed={isEliminated}
                disabled={won !== null}
                onClick={() => {
                  setEliminated((prev) => {
                    const next = new Set(prev)
                    if (next.has(character.id)) next.delete(character.id)
                    else next.add(character.id)
                    return next
                  })
                }}
                className="w-full"
              >
                <span className="bg-fl-surface-2 mx-auto flex h-12 w-12 items-center justify-center rounded-full text-lg font-bold">
                  {character.name[0]}
                </span>
                <span className="text-fl-fg mt-1 block font-semibold">
                  {character.name}
                </span>
                <span className="mt-1 flex items-center justify-center gap-1.5 text-base">
                  <span
                    title={character.hair}
                    className="inline-block h-3.5 w-3.5 rounded-full border border-black/30"
                    style={{ backgroundColor: HAIR_COLORS[character.hair] }}
                  />
                  <span
                    title={character.shirt}
                    className="inline-block h-3.5 w-3.5 rounded-full border border-black/30"
                    style={{ backgroundColor: SHIRT_COLORS[character.shirt] }}
                  />
                  {character.glasses && <span aria-hidden="true">👓</span>}
                  {character.beard && <span aria-hidden="true">🧔</span>}
                  {character.hat && <span aria-hidden="true">🎩</span>}
                  <span aria-hidden="true">{character.tall ? '↕️' : '↔️'}</span>
                </span>
              </button>
              <button
                type="button"
                disabled={won !== null || isEliminated}
                onClick={() => setSelected(character.id)}
                aria-pressed={isSelected}
                className={cn(
                  'fl-btn-compact mt-2 rounded-full',
                  isSelected ? 'fl-btn-brand' : 'fl-btn-secondary'
                )}
              >
                {t('quiEstCeGuessButton')}
              </button>
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-fl-muted-1 text-sm tabular-nums">
          {t('quiEstCeGuessesLeft')} {guessesLeft}
        </p>
        <button
          type="button"
          onClick={guess}
          disabled={selected === null || won !== null}
          className="fl-btn-brand rounded-full disabled:opacity-50"
        >
          {t('quiEstCeGuess')}
        </button>
      </div>

      {won !== null && (
        <div
          role="status"
          className={cn(
            'rounded-xl border p-4',
            won
              ? 'border-fl-success bg-fl-success/10'
              : 'border-fl-error-fg bg-fl-error-fg/10'
          )}
        >
          <p className="text-fl-fg font-bold">
            {won ? t('quiEstCeWin') : t('quiEstCeLose')}
          </p>
          <p className="text-fl-muted-1 mt-1 text-sm">
            {secret.name} — {clues.join(' ')}
          </p>
        </div>
      )}
    </div>
  )
}
