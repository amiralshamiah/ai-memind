import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EyeOff } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { supabase } from '@/lib/supabase'
import { useCircle } from '@/features/circles/circleContext'
import { PageHeader, Section } from '@/features/manage/PageHeader'

interface Memory {
  id: string
  title: string
  quote: string | null
  life_area: string | null
  when_text: string | null
  place: string | null
  trust_tag: 'remember' | 'told' | 'guess' | 'unknown'
  hidden_from_family: boolean
  memory_people: { close_people: { name: string } | null }[]
}

/** Simple list until the full library arrives in phase 4. */
export function MemoriesList() {
  const { t } = useTranslation('interview')
  const circle = useCircle()
  const [items, setItems] = useState<Memory[] | null>(null)

  useEffect(() => {
    void supabase
      .from('memories')
      .select('id, title, quote, life_area, when_text, place, trust_tag, hidden_from_family, memory_people(close_people(name))')
      .eq('circle_id', circle.circle_id)
      .eq('archived', false)
      .order('created_at', { ascending: false })
      .then(({ data }) => setItems((data ?? []) as unknown as Memory[]))
  }, [circle.circle_id])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('memories.title')} intro={t('memories.intro')} />
      {items?.length === 0 && (
        <Section>
          <p className="text-muted-foreground">{t('memories.empty')}</p>
        </Section>
      )}
      <ul className="flex flex-col gap-3" data-testid="memories-list">
        {items?.map((m) => (
          <li key={m.id}>
            <Section>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="text-lg font-extrabold">{m.title}</h2>
                <div className="flex flex-wrap gap-1">
                  {m.life_area && <Badge variant="outline">{t(`areas.${m.life_area}`)}</Badge>}
                  <Badge>{t(`memories.trust.${m.trust_tag}`)}</Badge>
                  {m.hidden_from_family && (
                    <Badge variant="outline">
                      <EyeOff className="size-3.5" aria-hidden />
                      {t('memories.hidden')}
                    </Badge>
                  )}
                </div>
              </div>
              {m.quote && <blockquote className="border-l-4 border-primary pl-3 text-muted-foreground">„{m.quote}“</blockquote>}
              <p className="text-sm text-muted-foreground">
                {[m.when_text, m.place, ...m.memory_people.map((p) => p.close_people?.name).filter(Boolean)].filter(Boolean).join(' · ')}
              </p>
            </Section>
          </li>
        ))}
      </ul>
    </div>
  )
}
