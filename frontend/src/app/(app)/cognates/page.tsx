'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { apiFetch } from '@/lib/api'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { useLanguageStore } from '@/store/language'
import { cn } from '@/lib/utils'

interface Pair {
  fr: string
  en: string
  example: string
}

interface Group {
  id: string
  pattern: string
  explanationKey: string
  falseFriends?: boolean
  pairs: Pair[]
}

const GROUPS: Group[] = [
  {
    id: 'tion',
    pattern: '-tion → -tion',
    explanationKey: 'explTion',
    pairs: [
      { fr: 'attention', en: 'attention', example: "Fais attention !" },
      { fr: 'information', en: 'information', example: "J'ai une information pour toi." },
      { fr: 'situation', en: 'situation', example: 'La situation est difficile.' },
      { fr: 'nation', en: 'nation', example: 'C’est une grande nation.' },
      { fr: 'station', en: 'station', example: 'La station est près d’ici.' },
      { fr: 'question', en: 'question', example: "J'ai une question à poser." },
    ],
  },
  {
    id: 'ity',
    pattern: '-ité → -ity',
    explanationKey: 'explIty',
    pairs: [
      { fr: 'université', en: 'university', example: "Elle étudie à l'université." },
      { fr: 'qualité', en: 'quality', example: 'La qualité est excellente.' },
      { fr: 'activité', en: 'activity', example: "C'est ma activité préférée." },
      { fr: 'possibilité', en: 'possibility', example: 'C’est une possibilité intéressante.' },
      { fr: 'réalité', en: 'reality', example: 'La réalité est différente.' },
      { fr: 'identité', en: 'identity', example: "Je vérifie ton identité." },
    ],
  },
  {
    id: 'ic',
    pattern: '-ique → -ic',
    explanationKey: 'explIc',
    pairs: [
      { fr: 'musique', en: 'music', example: "J'aime la musique classique." },
      { fr: 'politique', en: 'politics / political', example: 'La politique française est compliquée.' },
      { fr: 'technique', en: 'technique / technical', example: 'C’est une technique moderne.' },
      { fr: 'logique', en: 'logic / logical', example: 'Ta réponse est logique.' },
      { fr: 'critique', en: 'criticism / critical', example: 'Il a reçu une critique positive.' },
      { fr: 'publique', en: 'public', example: 'La bibliothèque est publique.' },
    ],
  },
  {
    id: 'false',
    pattern: '⚠ faux amis',
    explanationKey: 'explFalse',
    falseFriends: true,
    pairs: [
      { fr: 'attendre', en: 'to wait (not to attend)', example: 'Je t’attends à la gare.' },
      { fr: 'librairie', en: 'bookshop (not library)', example: 'La librairie est fermée le dimanche.' },
      { fr: 'blessé', en: 'injured (not blessed)', example: 'Il est blessé au pied.' },
      { fr: 'demander', en: 'to ask (not demand)', example: 'Je demande un café, s’il vous plaît.' },
      { fr: 'déception', en: 'disappointment (not deception)', example: 'Quelle déception !' },
      { fr: 'éventuel', en: 'possible (not eventual)', example: 'Il y a un changement éventuel.' },
      { fr: 'sensible', en: 'sensitive (not sensible)', example: 'Elle est très sensible.' },
      { fr: 'assister à', en: 'to attend (not to assist)', example: "J'assiste au cours de français." },
      { fr: 'monnaie', en: 'change / coins (not money in general)', example: 'Avez-vous de la monnaie ?' },
      { fr: 'collège', en: 'middle school (not college)', example: 'Mon frère est au collège.' },
    ],
  },
  {
    id: 'chunks',
    pattern: 'chunks',
    explanationKey: 'explChunks',
    pairs: [
      { fr: 'en fait', en: 'actually / in fact', example: 'En fait, j’aime le thé.' },
      { fr: 'en général', en: 'in general', example: 'En général, je me lève à sept heures.' },
      { fr: 'par exemple', en: 'for example', example: 'Par exemple, les pommes et les poires.' },
      { fr: "d'abord", en: 'first', example: "D'abord, on mange, ensuite on part." },
      { fr: 'ensuite', en: 'then, afterwards', example: 'Ensuite, nous allons au parc.' },
      { fr: 'enfin', en: 'finally', example: 'Enfin, nous arrivons !' },
      { fr: 'en plus', en: 'in addition / moreover', example: 'C’est bon marché et, en plus, c’est bio.' },
      { fr: 'il y a', en: 'there is / there are', example: 'Il y a un chat dans le jardin.' },
    ],
  },
]

export default function CognatesPage() {
  const t = useTranslations('cognates')
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [added, setAdded] = useState<Set<string>>(new Set())
  const [busyId, setBusyId] = useState<string | null>(null)
  const [failedId, setFailedId] = useState<string | null>(null)

  const addCard = async (group: Group, pair: Pair) => {
    const id = `${group.id}:${pair.fr}`
    setBusyId(id)
    setFailedId(null)
    try {
      const res = await apiFetch('/api/flashcards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: pair.fr,
          definition: t(group.explanationKey),
          example_sentence: pair.example,
          translation: pair.en,
        }),
      })
      if (!res.ok) throw new Error(`${res.status}`)
      setAdded((prev) => new Set(prev).add(id))
    } catch {
      setFailedId(id)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div>
        <h1 className="text-fl-fg text-xl font-bold">{t('title')}</h1>
        <p className="text-fl-muted-1 mt-1 text-sm">{t('howTo')}</p>
      </div>

      {GROUPS.map((group) => (
        <section key={group.id} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'rounded-full border px-2.5 py-0.5 text-xs font-bold tracking-wide',
                group.falseFriends
                  ? 'border-fl-error-fg text-fl-error-fg'
                  : 'border-fl-accent text-fl-accent'
              )}
            >
              {group.pattern.indexOf('faux') >= 0 ? t('falseFriends') : group.pattern}
            </span>
            <p className="text-fl-muted-1 text-sm">{t(group.explanationKey)}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {group.pairs.map((pair) => {
              const id = `${group.id}:${pair.fr}`
              return (
                <div
                  key={id}
                  className="border-fl-border bg-fl-surface flex items-start justify-between gap-3 rounded-xl border p-3"
                >
                  <div className="min-w-0">
                    <TargetLanguageText
                      as="p"
                      languageCode={activeLanguage?.code ?? 'fr-FR'}
                      className="text-fl-fg font-semibold"
                    >
                      {pair.fr}
                    </TargetLanguageText>
                    <p className="text-fl-muted-2 text-sm">{pair.en}</p>
                    <TargetLanguageText
                      as="p"
                      languageCode={activeLanguage?.code ?? 'fr-FR'}
                      className="text-fl-muted-1 mt-0.5 text-sm italic"
                    >
                      {pair.example}
                    </TargetLanguageText>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === id || added.has(id)}
                    onClick={() => addCard(group, pair)}
                    className={cn(
                      'fl-btn-compact shrink-0 rounded-full',
                      added.has(id) ? 'fl-btn-brand' : 'fl-btn-secondary',
                      'disabled:opacity-60'
                    )}
                  >
                    {added.has(id) ? '✓' : '+'}
                    <span className="sr-only">{t('addCard')}</span>
                  </button>
                </div>
              )
            })}
          </div>
          {failedId && (
            <p role="alert" className="text-fl-error-fg text-sm">
              {t('addError')}
            </p>
          )}
        </section>
      ))}
    </div>
  )
}
