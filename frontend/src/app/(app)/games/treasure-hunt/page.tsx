'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AudioPlayer } from '@/components/ui/AudioPlayer'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import { cn } from '@/lib/utils'

const SIZE = 5
const START = 20 // bottom-left (row 4, col 0), row-major from top-left

const NUMBER_WORDS = ['zéro', 'une', 'deux', 'trois', 'quatre']

type Direction = 'right' | 'left' | 'up' | 'down'

const DELTAS: Record<Direction, number> = {
  right: 1,
  left: -1,
  up: -SIZE,
  down: SIZE,
}

interface Instruction {
  direction: Direction
  count: number
  phrase: string
}

function phraseFor(direction: Direction, count: number): string {
  const n = NUMBER_WORDS[count]
  switch (direction) {
    case 'right':
      return `Va à droite de ${n} case${count > 1 ? 's' : ''}.`
    case 'left':
      return `Va à gauche de ${n} case${count > 1 ? 's' : ''}.`
    case 'up':
      return `Monte de ${n} case${count > 1 ? 's' : ''}.`
    case 'down':
      return `Descends de ${n} case${count > 1 ? 's' : ''}.`
  }
}

function dealGame(): { treasure: number; instructions: Instruction[] } {
  let treasure = START
  while (treasure === START) {
    treasure = Math.floor(Math.random() * SIZE * SIZE)
  }
  const startRow = Math.floor(START / SIZE)
  const startCol = START % SIZE
  const goalRow = Math.floor(treasure / SIZE)
  const goalCol = treasure % SIZE
  const moves: Direction[] = []
  const horizontal: Direction = goalCol >= startCol ? 'right' : 'left'
  const vertical: Direction = goalRow <= startRow ? 'up' : 'down'
  // Randomly interleave horizontal/vertical runs for a less predictable path.
  let h = Math.abs(goalCol - startCol)
  let v = Math.abs(goalRow - startRow)
  const segments: Instruction[] = []
  while (h > 0 || v > 0) {
    const doHorizontal = h > 0 && (v === 0 || Math.random() > 0.5)
    const take = doHorizontal ? h : v
    const direction = doHorizontal ? horizontal : vertical
    segments.push({ direction, count: take, phrase: phraseFor(direction, take) })
    if (doHorizontal) h = 0
    else v = 0
    moves.push(direction)
  }
  return { treasure, instructions: segments }
}

export default function TreasureHuntPage() {
  const t = useTranslations('games')
  const activePlan = useLanguageStore(
    (state) => state.userLanguages.find((l) => l.is_active)?.plan
  )
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [game, setGame] = useState(() => dealGame())
  const [position, setPosition] = useState(START)
  const [moves, setMoves] = useState(0)
  const [instructionIndex, setInstructionIndex] = useState(0)
  const [stepsInCurrent, setStepsInCurrent] = useState(0)
  const [finished, setFinished] = useState(false)

  const currentInstruction = game.instructions[instructionIndex]
  const optimal = useMemo(
    () => game.instructions.reduce((sum, i) => sum + i.count, 0),
    [game]
  )

  const move = (direction: Direction) => {
    if (finished) return
    const row = Math.floor(position / SIZE)
    const col = position % SIZE
    let nextRow = row
    let nextCol = col
    if (direction === 'right') nextCol += 1
    if (direction === 'left') nextCol -= 1
    if (direction === 'up') nextRow -= 1
    if (direction === 'down') nextRow += 1
    if (nextRow < 0 || nextRow >= SIZE || nextCol < 0 || nextCol >= SIZE) return
    const next = nextRow * SIZE + nextCol
    setPosition(next)
    setMoves((value) => value + 1)
    if (currentInstruction && direction === currentInstruction.direction) {
      const advanced = stepsInCurrent + 1
      if (advanced >= currentInstruction.count) {
        setStepsInCurrent(0)
        setInstructionIndex((value) => value + 1)
      } else {
        setStepsInCurrent(advanced)
      }
    }
    if (next === game.treasure) setFinished(true)
  }

  const newGame = () => {
    setGame(dealGame())
    setPosition(START)
    setMoves(0)
    setInstructionIndex(0)
    setStepsInCurrent(0)
    setFinished(false)
  }

  const arrowButton =
    'border-fl-border bg-fl-surface-2 hover:border-fl-accent flex h-12 w-12 items-center justify-center rounded-full border text-xl disabled:opacity-40'

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-fl-fg text-xl font-bold">{t('treasureTitle')}</h1>
        <button
          type="button"
          onClick={newGame}
          className="fl-btn-secondary fl-btn-compact rounded-full"
        >
          {t('treasurePlayAgain')}
        </button>
      </div>
      <p className="text-fl-muted-1 text-sm">{t('treasureHowTo')}</p>

      {!finished && currentInstruction && (
        <div className="border-fl-border bg-fl-surface-2 flex items-start justify-between gap-3 rounded-xl border p-4">
          <TargetLanguageText
            as="p"
            languageCode={activeLanguage?.code ?? 'fr-FR'}
            className="text-fl-fg text-lg"
          >
            {currentInstruction.phrase}
          </TargetLanguageText>
          {activePlan && (
            <AudioPlayer
              text={currentInstruction.phrase}
              studyPlanId={activePlan.id}
              size="md"
            />
          )}
        </div>
      )}

      <div className="grid grid-cols-5 gap-1.5" role="grid" aria-label={t('treasureTitle')}>
        {Array.from({ length: SIZE * SIZE }, (_, cell) => {
          const isTreasure = cell === game.treasure
          const isPlayer = cell === position
          const isStart = cell === START
          return (
            <div
              key={cell}
              role="gridcell"
              aria-label={`row ${Math.floor(cell / SIZE) + 1} col ${(cell % SIZE) + 1}`}
              className={cn(
                'flex aspect-square items-center justify-center rounded-lg border text-2xl',
                isTreasure
                  ? 'border-fl-tense-b bg-fl-tense-b/15'
                  : 'border-fl-border bg-fl-surface',
                isStart && 'border-dashed'
              )}
            >
              {isPlayer ? '🏃' : isTreasure && finished ? '🏆' : isTreasure && instructionIndex >= game.instructions.length ? '🏆' : ''}
            </div>
          )
        })}
      </div>

      {!finished && (
        <div className="mx-auto grid w-40 grid-cols-3 gap-1.5">
          <span />
          <button type="button" aria-label="up" className={arrowButton} onClick={() => move('up')}>
            ↑
          </button>
          <span />
          <button type="button" aria-label="left" className={arrowButton} onClick={() => move('left')}>
            ←
          </button>
          <button type="button" aria-label="down" className={arrowButton} onClick={() => move('down')}>
            ↓
          </button>
          <button type="button" aria-label="right" className={arrowButton} onClick={() => move('right')}>
            →
          </button>
        </div>
      )}

      {finished && (
        <div
          role="status"
          className="border-fl-success bg-fl-success/10 space-y-2 rounded-xl border p-4"
        >
          <p className="text-fl-fg font-bold">{t('treasureDone')}</p>
          <p className="text-fl-muted-1 text-sm">
            {t('treasureMoves')} {moves} / {optimal}
          </p>
          <ul className="space-y-1">
            {game.instructions.map((instruction, i) => (
              <li key={i}>
                <TargetLanguageText
                  as="span"
                  languageCode={activeLanguage?.code ?? 'fr-FR'}
                  className="text-fl-fg-2 text-sm italic"
                >
                  {instruction.phrase}
                </TargetLanguageText>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
