'use client'

/**
 * PROTOTYPE (throwaway) — three Anki-inspired flashcard review layouts,
 * switchable via ?variant=A|B|C on /flashcards. Stub data, in-memory state.
 * Question: what should the review screen look like?
 */

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

interface StubCard {
  word: string
  translation: string
  example: string
}

const DECK: StubCard[] = [
  { word: 'bonjour', translation: 'hello', example: 'Bonjour tout le monde.' },
  { word: 'le voyage', translation: 'the trip / journey', example: 'Le voyage dure trois heures.' },
  { word: 'pourtant', translation: 'however / nevertheless', example: 'Il pleut, pourtant nous sortons.' },
  { word: 'réussir', translation: 'to succeed, to pass', example: 'J’espère réussir mon examen.' },
  { word: 'la soirée', translation: 'the evening (party)', example: 'La soirée était très sympa.' },
  { word: 's’habituer à', translation: 'to get used to', example: 'Je m’habitue à Paris.' },
]

const GRADES = [
  { key: 'again', label: 'Again', interval: '<1m', classes: 'bg-fl-error-fg text-white' },
  { key: 'hard', label: 'Hard', interval: '10m', classes: 'bg-fl-warning text-black' },
  { key: 'good', label: 'Good', interval: '1d', classes: 'bg-fl-success text-black' },
  { key: 'easy', label: 'Easy', interval: '4d', classes: 'bg-fl-accent text-fl-accent-fg' },
] as const

type GradeKey = (typeof GRADES)[number]['key']

function StateLine({ text }: { text: string }) {
  return (
    <p className="text-fl-muted-3 font-mono text-[11px] break-words">{text}</p>
  )
}

function useGradeDeck() {
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [log, setLog] = useState<string[]>([])
  const card = DECK[index % DECK.length]
  const grade = (key: GradeKey) => {
    setLog((prev) => [...prev, `${card.word}=${key}`])
    setFlipped(false)
    setIndex((value) => value + 1)
  }
  return { card, index, flipped, setFlipped, grade, log }
}

/* ── Variant A — Anki Classic: stats header, centred card, bottom grade bar */
function VariantA() {
  const { card, index, flipped, setFlipped, grade, log } = useGradeDeck()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault()
        setFlipped((f) => !f)
      }
      const map: Record<string, GradeKey> = {
        Digit1: 'again',
        Digit2: 'hard',
        Digit3: 'good',
        Digit4: 'easy',
      }
      if (flipped && map[e.code]) grade(map[e.code])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [flipped, grade])

  return (
    <div className="flex h-full flex-col">
      <div className="text-fl-muted-2 flex items-center justify-between px-1 py-2 text-xs tabular-nums">
        <span>New 128 · Learning 12 · Due 42</span>
        <span>
          {index + 1}/{DECK.length}
        </span>
      </div>
      <div className="bg-fl-border h-0.5 w-full">
        <div
          className="bg-fl-accent h-full transition-all"
          style={{ width: `${((index % DECK.length) / DECK.length) * 100}%` }}
        />
      </div>
      <button
        type="button"
        onClick={() => setFlipped((f) => !f)}
        className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <span className="text-fl-fg text-4xl font-semibold sm:text-5xl">{card.word}</span>
        {flipped && (
          <>
            <hr className="border-fl-border w-full" />
            <span className="text-fl-fg-2 text-xl">{card.translation}</span>
            <span className="text-fl-muted-1 italic">{card.example}</span>
          </>
        )}
      </button>
      <div className="grid grid-cols-4">
        {GRADES.map((g) => (
          <button
            key={g.key}
            type="button"
            disabled={!flipped}
            onClick={() => grade(g.key)}
            className={cn(
              'flex flex-col items-center py-3 text-sm font-semibold disabled:opacity-40',
              g.classes
            )}
          >
            {g.label}
            <span className="text-[11px] font-normal opacity-80">{g.interval}</span>
          </button>
        ))}
      </div>
      <StateLine text={`state: idx=${index} flipped=${flipped} log=[${log.join(', ')}]`} />
    </div>
  )
}

/* ── Variant B — Stack Deck: layered cards, drag to grade */
function VariantB() {
  const { card, index, flipped, setFlipped, grade, log } = useGradeDeck()
  const [dragX, setDragX] = useState(0)
  const startX = useRef<number | null>(null)

  return (
    <div className="flex h-full flex-col px-2 pt-4">
      <div className="mb-4 flex justify-center gap-1.5">
        {DECK.map((c, i) => (
          <span
            key={c.word}
            className={cn(
              'h-2 rounded-full transition-all',
              i === index % DECK.length ? 'bg-fl-accent w-6' : 'bg-fl-border-2 w-2'
            )}
          />
        ))}
      </div>
      <div className="relative mx-auto w-full max-w-md flex-1">
        <div className="border-fl-border bg-fl-surface-2 absolute inset-0 translate-y-3 rotate-2 rounded-3xl border" />
        <div className="border-fl-border bg-fl-surface-2 absolute inset-0 translate-y-1.5 rotate-1 rounded-3xl border" />
        <button
          type="button"
          onClick={() => setFlipped((f) => !f)}
          onTouchStart={(e) => {
            startX.current = e.touches[0].clientX
          }}
          onTouchMove={(e) => {
            if (startX.current !== null) setDragX(e.touches[0].clientX - startX.current)
          }}
          onTouchEnd={(e) => {
            const start = startX.current
            startX.current = null
            const delta = start !== null ? e.changedTouches[0].clientX - start : 0
            setDragX(0)
            if (!flipped) {
              if (Math.abs(delta) > 60) setFlipped(true)
              return
            }
            if (delta > 80) grade('good')
            else if (delta < -80) grade('again')
          }}
          style={{ transform: `translateX(${dragX}px) rotate(${dragX / 40}deg)` }}
          className="border-fl-border bg-fl-surface shadow-fl absolute inset-0 flex flex-col items-center justify-center gap-4 rounded-3xl border p-6 text-center shadow-xl"
        >
          <span className="text-fl-fg text-4xl font-bold sm:text-5xl">{card.word}</span>
          {flipped && (
            <>
              <span className="text-fl-fg-2 text-2xl">{card.translation}</span>
              <span className="text-fl-muted-1 italic">{card.example}</span>
            </>
          )}
        </button>
      </div>
      <p className="text-fl-muted-2 py-2 text-center text-xs">
        ← Again · Good →
      </p>
      <div className="flex justify-center gap-2 pb-2">
        {GRADES.map((g) => (
          <button
            key={g.key}
            type="button"
            disabled={!flipped}
            onClick={() => grade(g.key)}
            className={cn(
              'rounded-full px-4 py-2.5 text-sm font-semibold disabled:opacity-40',
              g.classes
            )}
          >
            {g.label} <span className="text-[11px] opacity-80">{g.interval}</span>
          </button>
        ))}
      </div>
      <StateLine text={`state: idx=${index} flipped=${flipped} log=[${log.join(', ')}]`} />
    </div>
  )
}

/* ── Variant C — Type-in answer: type the translation, then grade yourself */
function VariantC() {
  const { card, index, grade, log } = useGradeDeck()
  const [typed, setTyped] = useState('')
  const [revealed, setRevealed] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [index, revealed])

  const check = () => setRevealed(true)
  const choose = (key: GradeKey) => {
    grade(key)
    setTyped('')
    setRevealed(false)
  }

  const typedNorm = typed.trim().toLowerCase()
  const answerNorm = card.translation.toLowerCase()
  const typedCorrect =
    typedNorm.length > 2 &&
    (answerNorm.includes(typedNorm) || typedNorm.includes(answerNorm))

  return (
    <div className="flex h-full flex-col px-2 pt-6">
      <p className="text-fl-muted-2 mb-1 text-center text-xs tabular-nums">
        {index + 1} / {DECK.length}
      </p>
      <p className="text-fl-fg py-8 text-center text-4xl font-bold sm:text-5xl">
        {card.word}
      </p>
      {!revealed ? (
        <form
          className="mx-auto flex w-full max-w-md gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (typed.trim()) check()
          }}
        >
          <input
            ref={inputRef}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Type the translation…"
            aria-label="Type the translation"
            className="border-fl-border bg-fl-bg text-fl-fg min-w-0 flex-1 rounded-full border px-4 py-3 text-center text-lg"
          />
          <button
            type="submit"
            disabled={!typed.trim()}
            className="fl-btn-brand shrink-0 rounded-full disabled:opacity-50"
          >
            ↵
          </button>
        </form>
      ) : (
        <div className="mx-auto w-full max-w-md space-y-2 text-center">
          <p
            className={cn(
              'font-semibold',
              typedCorrect ? 'text-fl-success' : 'text-fl-error-fg'
            )}
          >
            {typedCorrect ? '✓' : '✗'} {card.translation}
          </p>
          <p className="text-fl-muted-1 italic">{card.example}</p>
          <div className="grid grid-cols-4 gap-2 pt-2">
            {GRADES.map((g) => (
              <button
                key={g.key}
                type="button"
                onClick={() => choose(g.key)}
                className={cn(
                  'rounded-xl py-3 text-sm font-semibold',
                  g.classes
                )}
              >
                {g.label}
                <span className="block text-[11px] font-normal opacity-80">
                  {g.interval}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex-1" />
      <StateLine
        text={`state: idx=${index} typed="${typed}" revealed=${revealed} log=[${log.join(', ')}]`}
      />
    </div>
  )
}

const VARIANT_NAMES: Record<string, string> = {
  A: 'Anki Classic',
  B: 'Stack Deck (swipe)',
  C: 'Type-in Answer',
}

export function FlashcardPrototypes({ variant }: { variant: string }) {
  const keys = Object.keys(VARIANT_NAMES)
  const current = keys.includes(variant) ? variant : 'A'

  const go = (next: string) => {
    const url = new URL(window.location.href)
    url.searchParams.set('variant', next)
    window.history.replaceState(null, '', url.toString())
    window.dispatchEvent(new PopStateEvent('popstate'))
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? '').toLowerCase()
      if (tag === 'input' || tag === 'textarea') return
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
      const idx = keys.indexOf(current)
      const next =
        keys[
          e.key === 'ArrowRight'
            ? (idx + 1) % keys.length
            : (idx - 1 + keys.length) % keys.length
        ]
      go(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current])

  const cycle = (delta: number) => {
    const idx = keys.indexOf(current)
    go(keys[(idx + delta + keys.length) % keys.length])
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {current === 'A' && <VariantA />}
      {current === 'B' && <VariantB />}
      {current === 'C' && <VariantC />}
      <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full bg-fl-fg px-3 py-2 text-fl-bg shadow-2xl">
        <button
          type="button"
          aria-label="Previous variant"
          onClick={() => cycle(-1)}
          className="px-2 text-lg font-bold"
        >
          ←
        </button>
        <span className="text-sm font-bold whitespace-nowrap">
          {current} · {VARIANT_NAMES[current]}
        </span>
        <button
          type="button"
          aria-label="Next variant"
          onClick={() => cycle(1)}
          className="px-2 text-lg font-bold"
        >
          →
        </button>
      </div>
    </div>
  )
}
