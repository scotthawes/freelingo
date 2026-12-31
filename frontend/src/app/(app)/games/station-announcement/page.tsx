'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AudioPlayer } from '@/components/ui/AudioPlayer'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import { cn } from '@/lib/utils'

const CITIES = [
  'Paris',
  'Lyon',
  'Marseille',
  'Bordeaux',
  'Lille',
  'Nantes',
  'Strasbourg',
  'Toulouse',
  'Rennes',
  'Nice',
]

interface Announcement {
  city: string
  hour: number
  minute: number
  platform: number
  text: string
}

function randomTime(): { hour: number; minute: number } {
  return {
    hour: 6 + Math.floor(Math.random() * 17),
    minute: Math.floor(Math.random() * 60),
  }
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function timeLabel(hour: number, minute: number): string {
  return `${pad(hour)}h${minute === 0 ? '00' : pad(minute)}`
}

function dealAnnouncement(): Announcement {
  const city = CITIES[Math.floor(Math.random() * CITIES.length)]
  const { hour, minute } = randomTime()
  const platform = 1 + Math.floor(Math.random() * 12)
  const templates = [
    `Attention, le train à destination de ${city}, départ ${timeLabel(hour, minute)}, voie ${platform}, va arriver.`,
    `Mesdames et messieurs, le train pour ${city} partira à ${timeLabel(hour, minute)} de la voie ${platform}.`,
    `Le train ${city} de ${timeLabel(hour, minute)} est à la voie ${platform}. Bon voyage !`,
  ]
  return {
    city,
    hour,
    minute,
    platform,
    text: templates[Math.floor(Math.random() * templates.length)],
  }
}

function distractors<T>(correct: T, pool: T[], count: number): T[] {
  const others = pool.filter((item) => item !== correct)
  const chosen: T[] = []
  while (chosen.length < count && others.length) {
    const idx = Math.floor(Math.random() * others.length)
    chosen.push(others.splice(idx, 1)[0])
  }
  return [...chosen, correct].sort(() => Math.random() - 0.5)
}

const QUESTIONS = ['city', 'time', 'platform'] as const
type QuestionKind = (typeof QUESTIONS)[number]

export default function StationAnnouncementPage() {
  const t = useTranslations('games')
  const activePlan = useLanguageStore(
    (state) => state.userLanguages.find((l) => l.is_active)?.plan
  )
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [announcement, setAnnouncement] = useState(() => dealAnnouncement())
  const [questionIndex, setQuestionIndex] = useState(0)
  const [score, setScore] = useState(0)
  const [rounds, setRounds] = useState(0)
  const [feedback, setFeedback] = useState<boolean | null>(null)
  const [finished, setFinished] = useState(false)

  const question: QuestionKind = QUESTIONS[questionIndex]
  const options = useMemo(() => {
    if (question === 'city') return distractors(announcement.city, CITIES, 3)
    if (question === 'time') {
      const correct = timeLabel(announcement.hour, announcement.minute)
      const pool = new Set<string>([correct])
      while (pool.size < 4) {
        const alt = randomTime()
        pool.add(timeLabel(alt.hour, alt.minute))
      }
      return [...pool].sort(() => Math.random() - 0.5)
    }
    const pool = Array.from({ length: 12 }, (_, i) => String(i + 1))
    return distractors(String(announcement.platform), pool, 3)
  }, [announcement, question])

  const correctAnswer =
    question === 'city'
      ? announcement.city
      : question === 'time'
        ? timeLabel(announcement.hour, announcement.minute)
        : String(announcement.platform)

  const answer = (value: string) => {
    if (feedback !== null) return
    const isCorrect = value === correctAnswer
    setFeedback(isCorrect)
    if (isCorrect) setScore((prev) => prev + 1)
  }

  const next = () => {
    setFeedback(null)
    if (questionIndex + 1 >= QUESTIONS.length) {
      const doneRounds = rounds + 1
      setRounds(doneRounds)
      if (doneRounds >= 3) {
        setFinished(true)
        return
      }
      setAnnouncement(dealAnnouncement())
      setQuestionIndex(0)
    } else {
      setQuestionIndex((value) => value + 1)
    }
  }

  const newGame = () => {
    setAnnouncement(dealAnnouncement())
    setQuestionIndex(0)
    setScore(0)
    setRounds(0)
    setFeedback(null)
    setFinished(false)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-fl-fg text-xl font-bold">{t('stationTitle')}</h1>
        <button
          type="button"
          onClick={newGame}
          className="fl-btn-secondary fl-btn-compact rounded-full"
        >
          {t('stationPlayAgain')}
        </button>
      </div>
      <p className="text-fl-muted-1 text-sm">{t('stationHowTo')}</p>

      {!finished && (
        <>
          <div className="border-fl-border bg-fl-surface-2 flex items-start justify-between gap-3 rounded-xl border p-4">
            <p className="text-fl-fg text-lg">🔊</p>
            {activePlan && (
              <AudioPlayer
                text={announcement.text}
                studyPlanId={activePlan.id}
                size="md"
              />
            )}
          </div>

          <p className="text-fl-fg font-semibold">
            {question === 'city'
              ? t('stationQCity')
              : question === 'time'
                ? t('stationQTime')
                : t('stationQPlatform')}
          </p>
          <div className="flex flex-wrap gap-2">
            {options.map((option) => (
              <button
                key={option}
                type="button"
                disabled={feedback !== null}
                onClick={() => answer(option)}
                className={cn(
                  'border-fl-border bg-fl-surface rounded-full border px-4 py-2 font-semibold',
                  feedback !== null &&
                    option === correctAnswer &&
                    'border-fl-success bg-fl-success/15',
                  feedback === false &&
                    option !== correctAnswer &&
                    'opacity-50'
                )}
              >
                {option}
              </button>
            ))}
          </div>

          {feedback !== null && (
            <div className="space-y-2">
              <p
                role="status"
                className={cn(
                  'font-semibold',
                  feedback ? 'text-fl-success' : 'text-fl-error-fg'
                )}
              >
                {feedback ? t('stationCorrect') : t('stationWrong')}
              </p>
              <TargetLanguageText
                as="p"
                languageCode={activeLanguage?.code ?? 'fr-FR'}
                className="text-fl-muted-1 text-sm italic"
              >
                {announcement.text}
              </TargetLanguageText>
              <button
                type="button"
                onClick={next}
                className="fl-btn-brand fl-btn-compact rounded-full"
              >
                {t('stationNext')}
              </button>
            </div>
          )}

          <p className="text-fl-muted-2 text-sm tabular-nums">
            {t('stationScore')} {score} / {rounds * 3 + questionIndex + (feedback !== null ? 1 : 0)}
          </p>
        </>
      )}

      {finished && (
        <div
          role="status"
          className="border-fl-success bg-fl-success/10 space-y-2 rounded-xl border p-4"
        >
          <p className="text-fl-fg text-lg font-bold">
            {t('stationDone')} {score} / 9
          </p>
          <button
            type="button"
            onClick={newGame}
            className="fl-btn-brand fl-btn-compact rounded-full"
          >
            {t('stationPlayAgain')}
          </button>
        </div>
      )}
    </div>
  )
}
