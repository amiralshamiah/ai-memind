import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { canManage, useCircle } from '@/features/circles/circleContext'
import { PageHeader, Section } from './PageHeader'
import { useProfiles } from './useProfiles'
import { formatDateTime } from './format'

interface Entry {
  id: string
  action: string
  actor_user_id: string | null
  details: Record<string, unknown>
  at: string
}

const PAGE = 50

export function AuditPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('manage')
  const circle = useCircle()
  const [entries, setEntries] = useState<Entry[]>([])
  const [more, setMore] = useState(false)
  const names = useProfiles(entries.map((e) => e.actor_user_id))

  const load = useCallback(
    async (offset: number) => {
      const { data } = await supabase
        .from('audit_log')
        .select('id, action, actor_user_id, details, at')
        .eq('circle_id', circle.circle_id)
        .order('at', { ascending: false })
        .range(offset, offset + PAGE - 1)
      const rows = (data ?? []) as Entry[]
      setEntries((prev) => (offset === 0 ? rows : [...prev, ...rows]))
      setMore(rows.length === PAGE)
    },
    [circle.circle_id],
  )

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load(0)
  }, [load])

  const label = (e: Entry) => {
    const key = String(e.details.key ?? '')
    const consentTitle = key ? t(`consents.keys.${key.replace('guardian_may_grant.', '')}.title`, { defaultValue: key }) : ''
    return t(`audit.actions.${e.action}`, {
      defaultValue: e.action,
      key: key.startsWith('guardian_may_grant.') ? `${consentTitle} (${t('consents.laterTitle')})` : consentTitle,
      purpose: String(e.details.purpose ?? ''),
      provider: String(e.details.provider ?? ''),
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('audit.title')} intro={canManage(circle) ? t('audit.intro_all') : t('audit.intro_own')} backTo={backTo} />
      <Section>
        {entries.length === 0 ? (
          <p className="text-muted-foreground">{t('audit.empty')}</p>
        ) : (
          <ol className="flex flex-col divide-y" data-testid="audit-list">
            {entries.map((e) => (
              <li key={e.id} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr]">
                <time dateTime={e.at} className="text-sm text-muted-foreground tabular-nums">
                  {formatDateTime(e.at)}
                </time>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-bold">{label(e)}</span>
                  <span className="text-muted-foreground">
                    {e.actor_user_id ? names[e.actor_user_id] || t('unknownPerson') : t('audit.system')}
                  </span>
                  {e.details.on_behalf === true && <Badge variant="warning">{t('audit.onBehalf')}</Badge>}
                </div>
              </li>
            ))}
          </ol>
        )}
        {more && (
          <Button variant="outline" className="self-start" onClick={() => void load(entries.length)}>
            {t('loadMore')}
          </Button>
        )}
      </Section>
    </div>
  )
}
