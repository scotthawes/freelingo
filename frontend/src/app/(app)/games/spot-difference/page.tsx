'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import { cn } from '@/lib/utils'

const CELL_COUNT = 12
const DIFFERENCE_COUNT = 5

interface PlaceObject {
  name: string
  emoji: string
}

const OBJECTS: PlaceObject[] = [
  { name: 'le chat', emoji: '🐱' },
  { name: 'le chien', emoji: '🐶' },
  { name: "l'oiseau", emoji: '🐦' },
  { name: 'le poisson', emoji: '🐠' },
  { name: 'la fleur', emoji: '🌸' },
  { name: "l'arbre", emoji: '🌳' },
  { name: 'la maison', emoji: '🏠' },
  { name: 'la voiture', emoji: '🚗' },
  { name: 'le soleil', emoji: '☀️' },
  { name: 'la lune', emoji: '🌙' },
  { name: "l'étoile", emoji: '⭐' },
  { name: 'le livre', emoji: '📚' },
  { name: 'la pomme', emoji: '🍎' },
  { name: 'le ballon', emoji: '⚽' },
  { name: 'le papillon', emoji: '🦋' },
  { name: 'le lapin', emoji: '🐰' },
]

function shuffled<T>(items: T[]): T[] {
  return [...items].sort(() => Math.random() - 0.5)
}

interface Deal {
  left: (PlaceObject | null)[]
  right: (PlaceObject | null)[]
  diffByCell: Map<number, string>
  descriptions: string[]
}

function dealGame(): Deal {
  const cells: (PlaceObject | null)[] = Array.from({ length: CELL_COUNT }, () => null)
  const objects = shuffled(OBJECTS)
  const occupiedCells = shuffled(
    Array.from({ length: CELL_COUNT }, (_, i) => i)
  ).slice(0, 8)
  occupiedCells.forEach((cell, i) => {
    cells[cell] = objects[i]
  })

  const right = [...cells]
  const descriptions: string[] = []
  const diffByCell = new Map<number, string>()
  const usedCells = new Set<number>()

  const pickCell = (predicate: (cell: number) => boolean): number | null => {
    const candidates = Array.from({ length: CELL_COUNT }, (_, i) => i).filter(
      (cell) => !usedCells.has(cell) && predicate(cell)
    )
    if (!candidates.length) return null
    return candidates[Math.floor(Math.random() * candidates.length)]
  }

  const unusedObjects = () =>
    OBJECTS.filter((obj) => !cells.includes(obj) && !right.includes(obj))

  // 1. Missing object.
  const missingCell = pickCell((c) => cells[c] !== null)
  if (missingCell !== null) {
    const description = `Il manque ${cells[missingCell]?.name}.`
    descriptions.push(description)
    diffByCell.set(missingCell, description)
    right[missingCell] = null
    usedCells.add(missingCell)
  }
  // 2. Extra object.
  const extraCell = pickCell((c) => cells[c] === null)
  const spare = unusedObjects()
  if (extraCell !== null && spare.length) {
    const obj = spare[0]
    right[extraCell] = obj
    const description = `Il y a ${obj.name} en plus.`
    descriptions.push(description)
    diffByCell.set(extraCell, description)
    usedCells.add(extraCell)
  }
  // 3. Changed object.
  const changedCell = pickCell((c) => cells[c] !== null)
  const spare2 = unusedObjects()
  if (changedCell !== null && spare2.length) {
    const before = cells[changedCell]
    const after = spare2[0]
    right[changedCell] = after
    if (before) {
      const description = `${cap(before.name)} est devenu ${after.name}.`
      descriptions.push(description)
      diffByCell.set(changedCell, description)
    }
    usedCells.add(changedCell)
  }
  // 4. Moved object.
  const fromCell = pickCell((c) => cells[c] !== null)
  const toCell = pickCell((c) => cells[c] === null && c !== fromCell)
  if (fromCell !== null && toCell !== null) {
    const obj = cells[fromCell]
    right[fromCell] = null
    right[toCell] = obj
    if (obj) {
      const description = `${cap(obj.name)} a changé de place.`
      descriptions.push(description)
      diffByCell.set(fromCell, description)
    }
    usedCells.add(fromCell)
    usedCells.add(toCell)
  }
  // 5. Fill any remaining difference slots with a changed object.
  while (descriptions.length < DIFFERENCE_COUNT) {
    const cell = pickCell((c) => cells[c] !== null)
    const spareN = unusedObjects()
    if (cell === null || !spareN.length) break
    const before = cells[cell]
    const after = spareN[0]
    right[cell] = after
    if (before) {
      const description = `${cap(before.name)} est devenu ${after.name}.`
      descriptions.push(description)
      diffByCell.set(cell, description)
    }
    usedCells.add(cell)
  }

  return {
    left: cells,
    right,
    diffByCell,
    descriptions,
  }
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export default function SpotDifferencePage() {
  const t = useTranslations('games')
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [deal, setDeal] = useState<Deal>(() => dealGame())
  const [found, setFound] = useState<Set<number>>(new Set())
  const [mistakes, setMistakes] = useState(0)

  const foundDescriptions = new Set(
    [...found].map((cell) => deal.diffByCell.get(cell)).filter(Boolean)
  )
  const finished = foundDescriptions.size >= deal.descriptions.length

  const tap = (cell: number) => {
    if (finished) return
    if (deal.diffByCell.has(cell)) {
      setFound((prev) => new Set(prev).add(cell))
    } else {
      setMistakes((value) => value + 1)
    }
  }

  const newGame = () => {
    setDeal(dealGame())
    setFound(new Set())
    setMistakes(0)
  }

  const renderScene = (scene: (PlaceObject | null)[], interactive: boolean) => (
    <div className="grid flex-1 grid-cols-4 gap-1.5">
      {scene.map((obj, cell) => {
        const isFound = interactive && found.has(cell)
        return (
          <button
            key={cell}
            type="button"
            disabled={!interactive || finished}
            onClick={() => interactive && tap(cell)}
            aria-label={obj ? obj.name : `cell-${cell + 1}`}
            className={cn(
              'flex aspect-square items-center justify-center rounded-lg border text-3xl',
              interactive
                ? 'border-fl-border bg-fl-surface hover:border-fl-accent'
                : 'border-fl-border bg-fl-surface cursor-default',
              isFound && 'border-fl-success bg-fl-success/15 ring-fl-success ring-2'
            )}
          >
            {obj?.emoji ?? ''}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-fl-fg text-xl font-bold">{t('spotTitle')}</h1>
        <button
          type="button"
          onClick={newGame}
          className="fl-btn-secondary fl-btn-compact rounded-full"
        >
          {t('spotPlayAgain')}
        </button>
      </div>
      <p className="text-fl-muted-1 text-sm">{t('spotHowTo')}</p>

      <div className="space-y-3">
        <p className="text-fl-muted-2 text-xs font-semibold tracking-widest uppercase">
          {t('spotImage1')}
        </p>
        {renderScene(deal.left, false)}
        <p className="text-fl-muted-2 text-xs font-semibold tracking-widest uppercase">
          {t('spotImage2')}
        </p>
        {renderScene(deal.right, true)}
      </div>

      <p className="text-fl-muted-1 text-sm tabular-nums">
        {t('spotFound')} {foundDescriptions.size} / {deal.descriptions.length} · {t('spotMistakes')}{' '}
        {mistakes}
      </p>

      {finished && (
        <div
          role="status"
          className="border-fl-success bg-fl-success/10 space-y-2 rounded-xl border p-4"
        >
          <p className="text-fl-fg font-bold">{t('spotDone')}</p>
          <ul className="space-y-1">
            {deal.descriptions.map((description) => (
              <li key={description}>
                <TargetLanguageText
                  as="span"
                  languageCode={activeLanguage?.code ?? 'fr-FR'}
                  className="text-fl-fg-2 text-sm italic"
                >
                  {description}
                </TargetLanguageText>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
