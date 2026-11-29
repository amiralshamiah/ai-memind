import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useCircle } from '@/features/circles/circleContext'

interface DriftItem {
  idx: number
  question: string
  subject_answer: string
  twin_answer: string
  similarity: number
}

/** The monthly drift check (§7.7) alerts the family below 0.7 and shows the difference. */
export function DriftAlert() {
  const { t } = useTranslation('twin')
  const circle = useCircle()
  const name = circle.nickname ?? circle.subject_name.split(' ')[0]!
  const [check, setCheck] = useState<{ month: string; details: DriftItem[] } | null>(null)
  useEffect(() => {
    void supabase
      .from('drift_checks')
      .select('month, alert, details')
      .eq('circle_id', circle.circle_id)
      .order('month', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        const row = (data ?? [])[0] as { month: string; alert: boolean; details: DriftItem[] } | undefined
        setCheck(row?.alert ? row : null)
      })
  }, [circle.circle_id])
  if (!check) return null
  const month = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${check.month}T00:00:00Z`))
  const worst = [...check.details].sort((a, b) => a.similarity - b.similarity).slice(0, 5)
  return (
    <section className="flex flex-col gap-3 rounded-card border-2 border-warning bg-card p-5" data-testid="drift-alert">
      <h2 className="flex items-center gap-2 text-xl font-extrabold text-warning">
        <AlertTriangle className="size-6" aria-hidden />
        {t('drift.title')}
      </h2>
      <p>{t('drift.body', { month, name })}</p>
      <details>
        <summary className="min-h-11 cursor-pointer font-bold text-primary">{t('drift.show')}</summary>
        <ul className="mt-2 flex flex-col gap-3">
          {worst.map((d) => (
            <li key={d.idx} className="flex flex-col gap-1 rounded-card border bg-background p-3">
              <span className="font-bold">{d.question}</span>
              <span><span className="font-bold">{t('drift.own', { name })}</span> {d.subject_answer}</span>
              <span className="text-muted-foreground"><span className="font-bold">{t('drift.copy')}</span> {d.twin_answer}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  )
}
