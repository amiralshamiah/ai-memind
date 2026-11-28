import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronRight, UserPlus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { register, useCircle } from '@/features/circles/circleContext'
import { PageHeader, Section } from '@/features/manage/PageHeader'
import { Avatar } from './Avatar'
import { usePhotoUrls } from './photo'
import { groupPeople, PERSON_COLUMNS, type Person } from './types'

/** Relationship map: people grouped by relation (§12 phase 2). */
export function PeoplePage({ base, backTo }: { base: string; backTo?: string }) {
  const { t } = useTranslation('people')
  const circle = useCircle()
  const ctx = register(circle)
  const [people, setPeople] = useState<Person[] | null>(null)
  const urls = usePhotoUrls((people ?? []).map((p) => p.photo_path))

  const load = useCallback(async () => {
    const { data } = await supabase.from('close_people').select(PERSON_COLUMNS).eq('circle_id', circle.circle_id)
    setPeople((data ?? []) as Person[])
  }, [circle.circle_id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  const editable = !circle.locked
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('title')} intro={t('intro', { context: ctx })} backTo={backTo} />
      {editable && (
        <Button asChild className="self-start">
          <Link to={`${base}/new`}>
            <UserPlus aria-hidden />
            {t('add')}
          </Link>
        </Button>
      )}
      {people && people.length === 0 && (
        <Section>
          <p className="text-muted-foreground">{t('empty', { context: ctx })}</p>
        </Section>
      )}
      {people &&
        groupPeople(people).map(({ group, people: list }) => (
          <section key={group} className="flex flex-col gap-3" aria-labelledby={`group-${group}`}>
            <h2 id={`group-${group}`} className="text-sm font-extrabold uppercase tracking-wider text-muted-foreground">
              {t(`groups.${group}`)}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2" data-testid={`group-${group}`}>
              {list.map((p) => (
                <li key={p.id}>
                  <Link
                    to={`${base}/${p.id}`}
                    className="flex min-h-20 items-center gap-4 rounded-card border bg-card p-4 transition-colors hover:border-primary"
                  >
                    <Avatar name={p.name} url={p.photo_path ? urls[p.photo_path] : undefined} className="size-14 text-lg" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="font-extrabold break-words">{p.name}</span>
                      {p.relation && <span className="text-sm text-muted-foreground">{p.relation}</span>}
                      <span className="flex flex-wrap gap-1">
                        <Badge variant={p.consent_status === 'granted' ? 'default' : p.consent_status === 'declined' ? 'warning' : 'outline'}>
                          {t(`status.${p.consent_status}`)}
                        </Badge>
                        {p.is_minor && <Badge variant="outline">{t('minorBadge')}</Badge>}
                      </span>
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  )
}
