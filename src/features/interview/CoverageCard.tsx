import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { MessageCircleHeart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useCircle } from '@/features/circles/circleContext'
import { areaPath } from '@/features/circles/routing'
import { Section } from '@/features/manage/PageHeader'
import { useConsents } from './useConsent'

interface Row {
  life_area: string
  memories: number
}

/** Today's interview + coverage per life area (§7.1, §12 phase 3). */
export function InterviewOverview() {
  const { t } = useTranslation('interview')
  const circle = useCircle()
  const consents = useConsents(circle.circle_id, ['ai_processing'])
  const [rows, setRows] = useState<Row[]>([])
  const base = areaPath(circle.circle_id, 'subject')

  useEffect(() => {
    void supabase.rpc('life_area_coverage', { p_circle_id: circle.circle_id }).then(({ data }) => setRows((data ?? []) as Row[]))
  }, [circle.circle_id])

  const max = Math.max(3, ...rows.map((r) => r.memories))
  return (
    <>
      <Section>
        <h2 className="flex items-center gap-2 text-xl font-extrabold">
          <MessageCircleHeart className="size-6 text-primary" aria-hidden />
          {t('card.title')}
        </h2>
        <p className="text-muted-foreground">{t('card.body')}</p>
        {consents && !consents.ai_processing ? (
          <div className="flex flex-col items-start gap-2">
            <p className="font-semibold">{t('card.needAi')}</p>
            <Button asChild variant="outline">
              <Link to={`${base}/consents`}>{t('card.toConsents')}</Link>
            </Button>
          </div>
        ) : (
          <Button asChild size="lg" className="self-start" disabled={circle.locked}>
            <Link to={`${base}/interview`}>{t('card.start')}</Link>
          </Button>
        )}
      </Section>
      <Section title={t('coverage.title')}>
        <p className="text-muted-foreground">{t('coverage.intro')}</p>
        <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2" data-testid="coverage">
          {rows.map((r) => (
            <li key={r.life_area} className="flex flex-col gap-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-bold">{t(`areas.${r.life_area}`)}</span>
                <span className="text-sm text-muted-foreground tabular-nums">{t('coverage.count', { count: r.memories })}</span>
              </span>
              <span className="h-2.5 overflow-hidden rounded-full bg-secondary" aria-hidden>
                <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (r.memories / max) * 100)}%` }} />
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  )
}
