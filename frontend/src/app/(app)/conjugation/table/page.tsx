'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { apiFetch } from '@/lib/api'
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

function familyOf(group: string): string {
  if (group === 'er') return '-er'
  if (group === 'ir') return '-ir'
  if (group === 're') return '-re'
  return group
}

function commonPrefix(forms: string[]): string {
  let stem = forms[0] ?? ''
  for (const form of forms.slice(1)) {
    let i = 0
    while (i < stem.length && i < form.length && stem[i] === form[i]) i += 1
    stem = stem.slice(0, i)
  }
  return stem
}

function splitForm(form: string, stem: string): [string, string] {
  if (stem.length >= 2 && form.startsWith(stem)) {
    return [stem, form.slice(stem.length)]
  }
  return [form, '']
}

function ConjugationTableContent() {
  const t = useTranslations('conjugation')
  const searchParams = useSearchParams()
  const initialVerb = searchParams.get('verb') ?? ''
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [verbs, setVerbs] = useState<VerbOption[]>([])
  const [leadVerb, setLeadVerb] = useState(initialVerb)
  const [tense, setTense] = useState('imparfait')
  const [table, setTable] = useState<TableResponse | null>(null)
  const [failed, setFailed] = useState(false)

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
          setLeadVerb(data.find((v) => v.infinitive === 'parler')?.infinitive ?? data[0].infinitive)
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

  const families = useMemo(() => {
    const map = new Map<string, VerbOption[]>()
    for (const verb of verbs) {
      const key = familyOf(verb.group)
      map.set(key, [...(map.get(key) ?? []), verb])
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [verbs])

  const lead = verbs.find((v) => v.infinitive === leadVerb)
  const leadFamily = lead ? familyOf(lead.group) : ''
  const familyVerbs = useMemo(
    () => verbs.filter((v) => familyOf(v.group) === leadFamily),
    [verbs, leadFamily]
  )

  const row = table?.rows.find((r) => r.tense === tense)
  const presentForms = row?.forms.filter((f): f is string => Boolean(f)) ?? []
  const stem = commonPrefix(presentForms)
  const endings = (row?.forms ?? []).map((f) =>
    f ? splitForm(f, stem)[1] : ''
  )

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <Link href="/conjugation" className="fl-btn-text text-sm">
        ← {t('backToDrill')}
      </Link>
      <h1 className="text-fl-fg mt-3 text-2xl font-bold">{t('tableLink')}</h1>
      <p className="text-fl-muted-1 mt-1 text-sm leading-relaxed">
        {t('tableIntro')}
      </p>

      {failed && (
        <p role="alert" className="text-fl-error-fg mt-3">
          {t('loadError')}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {families.map(([name, members]) => (
          <button
            key={name}
            type="button"
            onClick={() => members[0] && setLeadVerb(members[0].infinitive)}
            className={
              name === leadFamily
                ? 'fl-btn-brand rounded-full px-4 py-2 text-sm'
                : 'fl-btn-secondary rounded-full px-4 py-2 text-sm'
            }
          >
            {t('familyLabel', { family: name })}
          </button>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {familyVerbs.map((verb) => (
          <button
            key={verb.infinitive}
            type="button"
            onClick={() => setLeadVerb(verb.infinitive)}
            className={
              verb.infinitive === leadVerb
                ? 'border-fl-accent bg-fl-accent text-fl-accent-fg rounded-full border px-3 py-1.5 text-sm font-semibold'
                : 'border-fl-border text-fl-muted-1 hover:text-fl-fg rounded-full border px-3 py-1.5 text-sm font-semibold'
            }
          >
            {verb.display ?? verb.infinitive}
          </button>
        ))}
      </div>

      <div className="border-fl-border bg-fl-surface mt-4 rounded-2xl border p-5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <TargetLanguageText
            as="span"
            languageCode={activeLanguage?.code ?? 'fr-FR'}
            className="text-fl-tense-a text-3xl font-bold"
          >
            {stem.length >= 2 ? `${stem}-` : (lead?.display ?? leadVerb)}
          </TargetLanguageText>
          <span className="text-fl-muted-2 text-xl">+</span>
          <span className="text-fl-accent font-semibold">
            {endings.filter(Boolean).join(' · ') || t('irregularFormsNote')}
          </span>
        </div>
        <p className="text-fl-muted-1 mt-1 text-sm">
          {t('stemFromNote', {
            verb: lead?.display ?? leadVerb,
            tense: t(`tense_${tense}`),
          })}
        </p>

        <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1">
          {TENSE_ORDER.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={tense === value}
              onClick={() => setTense(value)}
              className={
                tense === value
                  ? 'border-fl-accent bg-fl-accent text-fl-accent-fg shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold'
                  : 'border-fl-border text-fl-muted-1 hover:text-fl-fg shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold'
              }
            >
              {t(`tense_${value}`)}
            </button>
          ))}
        </div>

        {table && row && (
          <table className="mt-2 w-full text-left">
            <tbody>
              {row.forms.map((form, index) => {
                const [stemPart, endingPart] = form ? splitForm(form, stem) : ['', '']
                return (
                  <tr key={index} className="border-fl-border border-b last:border-b-0">
                    <th className="text-fl-muted-1 w-24 px-2 py-2.5 font-mono text-xs font-medium">
                      {table.persons[index]}
                    </th>
                    <td className="px-2 py-2.5 text-lg font-bold">
                      {form ? (
                        <TargetLanguageText
                          as="span"
                          languageCode={activeLanguage?.code ?? 'fr-FR'}
                        >
                          <span className="text-fl-tense-a">{stemPart}</span>
                          <span className="text-fl-accent">{endingPart}</span>
                        </TargetLanguageText>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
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
