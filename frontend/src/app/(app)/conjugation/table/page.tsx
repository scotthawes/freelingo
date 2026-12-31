'use client'

import { Suspense, useEffect, useState } from 'react'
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

function ConjugationTableContent() {
  const t = useTranslations('conjugation')
  const searchParams = useSearchParams()
  const verb = searchParams.get('verb') ?? ''
  const activeLanguage = useLanguageStore((state) => state.activeLanguage)
  const [table, setTable] = useState<TableResponse | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!verb) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await apiFetch(
          `/api/lessons/conjugation/table?infinitive=${encodeURIComponent(verb)}`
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
  }, [verb])

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <Link href="/conjugation" className="fl-btn-text text-sm">
        ← {t('backToDrill')}
      </Link>
      <TargetLanguageText
        as="h1"
        languageCode={activeLanguage?.code ?? 'fr-FR'}
        className="text-fl-fg mt-3 text-2xl font-bold"
      >
        {table?.reflexive ? `se ${verb}` : verb}
      </TargetLanguageText>
      {failed && (
        <p role="alert" className="text-fl-error-fg mt-3">
          {t('loadError')}
        </p>
      )}
      {table && (
        <div className="border-fl-border bg-fl-surface mt-4 overflow-x-auto rounded-2xl border">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-fl-border border-b">
                <th className="text-fl-muted-1 px-3 py-2 font-medium" />
                {table.persons.map((person) => (
                  <th
                    key={person}
                    className="text-fl-muted-1 px-3 py-2 font-mono font-medium"
                  >
                    {person}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row.tense} className="border-fl-border border-b last:border-b-0">
                  <th className="text-fl-fg px-3 py-2 font-semibold">
                    {t(`tense_${row.tense}`)}
                  </th>
                  {row.forms.map((form, index) => (
                    <td key={index} className="text-fl-fg-2 px-3 py-2">
                      <TargetLanguageText
                        as="span"
                        languageCode={activeLanguage?.code ?? 'fr-FR'}
                      >
                        {form ?? '—'}
                      </TargetLanguageText>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
