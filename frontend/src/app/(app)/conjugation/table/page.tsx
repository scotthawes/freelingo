'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useLanguageStore } from '@/store/language'

interface TableRow {
  tense: string
  forms: (string | null)[]
}

interface TableResponse {
  infinitive: string
  reflexive: boolean
  persons: string[]
  rows: TableRow[]
}

interface VerbOption {
  infinitive: string
  group: string
  reflexive?: boolean
  display?: string
}

const TENSE_ORDER = [
  'present',
  'imparfait',
  'futur',
  'conditionnel',
  'passe_compose',
  'subjonctif',
  'imperatif',
  'plus_que_parfait',
  'futur_anterieur',
  'conditionnel_passe',
  'subjonctif_passe',
  'infinitif_passe',
  'passe_simple',
  'participe_present',
]

function commonPrefix(forms: string[]): string {
  let stem = forms[0] ?? ''
  for (const form of forms.slice(1)) {
    let i = 0
    while (i < stem.length && i < form.length && stem[i] === form[i]) i += 1
    stem = stem.slice(0, i)
  }
  return stem
}

function lastWordStem(forms: string[]): string {
  return commonPrefix(forms.map((f) => f.split(' ').pop() ?? f))
}

function splitForm(form: string, stem: string): [string, string, string] {
  const lastSpace = form.lastIndexOf(' ')
  const head = lastSpace >= 0 ? form.slice(0, lastSpace + 1) : ''
  const word = lastSpace >= 0 ? form.slice(lastSpace + 1) : form
  if (stem.length >= 2 && word.startsWith(stem)) {
    return [head, stem, word.slice(stem.length)]
  }
  return [head, word, '']
}

function ConjugationTableContent() {
  const t = useTranslations('conjugation')
  const searchParams = useSearchParams()
  const initialVerb = searchParams.get('verb') ?? ''
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [verbs, setVerbs] = useState<VerbOption[]>([])
  const [leadVerb, setLeadVerb] = useState(initialVerb)
  const [table, setTable] = useState<TableResponse | null>(null)
  const [failed, setFailed] = useState(false)
  const [activeTenseIndex, setActiveTenseIndex] = useState(0)
  const touchStartX = useRef<number | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await apiFetch('/api/lessons/conjugation/verbs')
        if (!res.ok) throw new Error(`${res.status}`)
        const data = (await res.json()) as VerbOption[]
        if (cancelled) return
        setVerbs(data)
        if (!initialVerb && data.length > 0) {
          setLeadVerb(
            data.find((v) => v.infinitive === 'parler')?.infinitive ??
              data[0].infinitive
          )
        }
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [initialVerb])

  useEffect(() => {
    if (!leadVerb) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await apiFetch(
          `/api/lessons/conjugation/table?infinitive=${encodeURIComponent(leadVerb)}`
        )
        if (!res.ok) throw new Error(`${res.status}`)
        const data = (await res.json()) as TableResponse
        if (!cancelled) setTable(data)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [leadVerb])

  const verbIndex = verbs.findIndex((v) => v.infinitive === leadVerb)
  const stepVerb = (delta: number) => {
    if (verbs.length === 0 || verbIndex < 0) return
    const next = verbs[(verbIndex + delta + verbs.length) % verbs.length]
    if (next) setLeadVerb(next.infinitive)
  }

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (document.activeElement === searchRef.current) return
      if (event.code === 'ArrowRight') stepVerb(1)
      if (event.code === 'ArrowLeft') stepVerb(-1)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verbs, verbIndex])

  const orderedRows = TENSE_ORDER.map(
    (tense) => table?.rows.find((r) => r.tense === tense) ?? null
  )

  const renderForm = (form: string | null, stem: string) => {
    if (!form) return '—'
    const [head, stemPart, endingPart] = splitForm(form, stem)
    return (
      <TargetLanguageText
        as="span"
        languageCode={activeLanguage?.code ?? 'fr-FR'}
      >
        {head}
        <span className="text-fl-tense-a">{stemPart}</span>
        <span className="text-fl-accent">{endingPart}</span>
      </TargetLanguageText>
    )
  }

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <Link href="/conjugation" className="fl-btn-text text-sm">
        ← {t('backToDrill')}
      </Link>
      <h1 className="text-fl-fg mt-3 text-2xl font-bold">{t('tableLink')}</h1>

      {failed && (
        <p role="alert" className="text-fl-error-fg mt-3">
          {t('loadError')}
        </p>
      )}

      <div
        className="border-fl-border bg-fl-surface mt-4 rounded-2xl border p-5"
        onTouchStart={(event) => {
          touchStartX.current = event.touches[0]?.clientX ?? null
        }}
        onTouchEnd={(event) => {
          if (touchStartX.current === null) return
          const dx = (event.changedTouches[0]?.clientX ?? 0) - touchStartX.current
          touchStartX.current = null
          if (Math.abs(dx) > 48) stepVerb(dx < 0 ? 1 : -1)
        }}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label={t('previousVerb')}
            onClick={() => stepVerb(-1)}
            className="fl-btn-secondary h-12 w-12 shrink-0 rounded-full text-xl"
          >
            ←
          </button>
          <div className="min-w-0 flex-1 text-center">
            <TargetLanguageText
              as="p"
              languageCode={activeLanguage?.code ?? 'fr-FR'}
              className="text-fl-fg truncate text-4xl font-bold"
            >
              {verbs.find((v) => v.infinitive === leadVerb)?.display ??
                leadVerb}
            </TargetLanguageText>
            <p className="text-fl-muted-2 mt-1 font-mono text-xs">
              {verbIndex >= 0 ? `${verbIndex + 1} / ${verbs.length}` : ''}
            </p>
          </div>
          <button
            type="button"
            aria-label={t('nextVerb')}
            onClick={() => stepVerb(1)}
            className="fl-btn-secondary h-12 w-12 shrink-0 rounded-full text-xl"
          >
            →
          </button>
        </div>
        <input
          ref={searchRef}
          list="conjugation-verbs"
          placeholder={t('verbSearchPlaceholder')}
          aria-label={t('verbSearchPlaceholder')}
          className="border-fl-border bg-fl-bg text-fl-fg mt-4 w-full rounded-full border px-4 py-3"
          onChange={(event) => {
            const value = event.target.value.trim().toLowerCase()
            if (verbs.some((v) => v.infinitive === value)) {
              setLeadVerb(value)
            }
          }}
        />
        <datalist id="conjugation-verbs">
          {verbs.map((verb) => (
            <option key={verb.infinitive} value={verb.infinitive} />
          ))}
        </datalist>
        <p className="text-fl-muted-2 mt-2 text-center text-xs">
          {t('swipeHint')}
        </p>
      </div>

      {table && (
        <>
          {/* Desktop: one wide table, persons across, tenses down */}
          <div className="border-fl-border bg-fl-surface mt-4 hidden overflow-x-auto rounded-2xl border md:block">
            <table className="w-full min-w-160 text-left">
              <thead>
                <tr className="border-fl-border border-b">
                  <th className="bg-fl-surface sticky left-0 px-3 py-3" />
                  {table.persons.map((person) => (
                    <th
                      key={person}
                      className="text-fl-muted-1 px-3 py-3 text-center font-mono text-xs font-medium"
                    >
                      {person}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {orderedRows.map(
                  (row) =>
                    row && (
                      <tr
                        key={row.tense}
                        className="border-fl-border border-b last:border-b-0"
                      >
                        <th className="bg-fl-surface text-fl-fg sticky left-0 px-3 py-3 text-sm font-semibold whitespace-nowrap">
                          {t(`tense_${row.tense}`)}
                        </th>
                        {row.forms.map((form, index) => (
                          <td
                            key={index}
                            className="px-3 py-3 text-center font-bold whitespace-nowrap"
                          >
                            {renderForm(
                              form,
                              lastWordStem(
                                row.forms.filter(
                                  (f): f is string => Boolean(f)
                                )
                              )
                            )}
                          </td>
                        ))}
                      </tr>
                    )
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile: one tense card per screen, snap carousel */}
          <div className="mt-4 md:hidden">
            <div
              className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2"
              onScroll={(event) => {
                const el = event.currentTarget
                const idx = Math.round(el.scrollLeft / el.clientWidth)
                setActiveTenseIndex(Math.max(0, Math.min(idx, TENSE_ORDER.length - 1)))
              }}
            >
              {orderedRows.map(
                (row) =>
                  row && (
                    <div
                      key={row.tense}
                      className="border-fl-border bg-fl-surface w-full shrink-0 snap-center rounded-2xl border p-4"
                    >
                      <h2 className="text-fl-fg text-sm font-bold tracking-wider uppercase">
                        {t(`tense_${row.tense}`)}
                      </h2>
                      <table className="mt-2 w-full">
                        <tbody>
                          {row.forms.map((form, index) => (
                            <tr
                              key={index}
                              className="border-fl-border border-b last:border-b-0"
                            >
                              <th className="text-fl-muted-1 w-[36%] px-2 py-3.5 text-left font-mono text-sm font-medium">
                                {table.persons[index]}
                              </th>
                              <td className="px-2 py-3.5 text-center text-xl font-bold">
                                {renderForm(
                                  form,
                                  lastWordStem(
                                    row.forms.filter(
                                      (f): f is string => Boolean(f)
                                    )
                                  )
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
              )}
            </div>
            <div className="mt-1 flex justify-center gap-1.5">
              {TENSE_ORDER.map((tense, index) => (
                <span
                  key={tense}
                  className={cn(
                    'h-2 w-2 rounded-full',
                    index === activeTenseIndex
                      ? 'bg-fl-accent'
                      : 'bg-fl-border-2'
                  )}
                />
              ))}
            </div>
            <p className="text-fl-muted-2 mt-2 text-center text-xs">
              {t('swipeTenseHint')}
            </p>
          </div>
        </>
      )}
    </div>
  )
}

export default function ConjugationTablePage() {
  return (
    <Suspense>
      <ConjugationTableContent />
    </Suspense>
  )
}
