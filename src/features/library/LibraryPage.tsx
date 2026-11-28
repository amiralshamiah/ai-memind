import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { EyeOff, Pencil, Pin, PinOff, Plus, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { supabase } from '@/lib/supabase'
import { callFunction } from '@/lib/functions'
import { useAuth } from '@/features/auth/authContext'
import { register, useCircle } from '@/features/circles/circleContext'
import { PageHeader, Section } from '@/features/manage/PageHeader'
import { useProfiles } from '@/features/manage/useProfiles'
import { LIFE_AREA_KEYS } from './areas'
import { SelfMessages } from './SelfMessages'
import { applyFilters, canEditMemory, MEMORY_COLUMNS, NO_FILTERS, sortForLibrary, TRUST_TAGS, type Filters, type Memory } from './types'

export function LibraryPage({ base }: { base: string }) {
  const { t } = useTranslation(['library', 'interview'])
  const circle = useCircle()
  const { session } = useAuth()
  const me = session?.user.id
  const ctx = register(circle)
  const isSubject = circle.role === 'subject'
  const [tab, setTab] = useState<'memories' | 'self'>('memories')
  const [items, setItems] = useState<Memory[] | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Memory[] | null>(null)
  const [semantic, setSemantic] = useState(true)
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [people, setPeople] = useState<{ id: string; name: string }[]>([])
  const names = useProfiles((items ?? []).map((m) => m.source_user_id))

  const load = useCallback(async () => {
    const [mem, ppl] = await Promise.all([
      supabase.from('memories').select(MEMORY_COLUMNS).eq('circle_id', circle.circle_id).eq('archived', false),
      supabase.from('close_people').select('id, name').eq('circle_id', circle.circle_id).order('name'),
    ])
    setItems(sortForLibrary((mem.data ?? []) as unknown as Memory[]))
    setPeople((ppl.data ?? []) as { id: string; name: string }[])
  }, [circle.circle_id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  async function search(e: FormEvent) {
    e.preventDefault()
    const q = query.trim()
    if (!q) return setResults(null)
    const res = await callFunction<{ results: { id: string }[]; semantic: boolean }>('search-memories', { circle_id: circle.circle_id, query: q })
    const byId = new Map((items ?? []).map((m) => [m.id, m]))
    setResults(res.results.map((r) => byId.get(r.id)).filter((m): m is Memory => Boolean(m)))
    setSemantic(res.semantic)
  }

  async function patch(m: Memory, fields: Partial<Pick<Memory, 'pinned' | 'hidden_from_family'>>) {
    const { error } = await supabase.from('memories').update(fields).eq('id', m.id)
    if (!error) setItems((prev) => sortForLibrary((prev ?? []).map((x) => (x.id === m.id ? { ...x, ...fields } : x))))
    if (!error && results) setResults(results.map((x) => (x.id === m.id ? { ...x, ...fields } : x)))
  }

  const visible = useMemo(() => applyFilters(results ?? items ?? [], filters), [results, items, filters])
  const personName = (id: string) => people.find((p) => p.id === id)?.name

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('title')} intro={t('intro', { context: ctx })} />
      <div role="tablist" className="flex gap-2">
        {(['memories', 'self'] as const).map((k) => (
          <Button key={k} role="tab" aria-selected={tab === k} variant={tab === k ? 'secondary' : 'ghost'} onClick={() => setTab(k)}>
            {t(`tabs.${k}`)}
          </Button>
        ))}
      </div>

      {tab === 'self' ? (
        <SelfMessages />
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            {!circle.locked && (
              <Button asChild>
                <Link to={`${base}/new`}>
                  <Plus aria-hidden />
                  {t('add')}
                </Link>
              </Button>
            )}
          </div>

          <Section>
            <form onSubmit={search} className="flex flex-col gap-2" role="search">
              <Label htmlFor="memory-search">{t('searchLabel')}</Label>
              <div className="flex flex-wrap gap-2">
                <Input id="memory-search" value={query} placeholder={t('searchPlaceholder')} onChange={(e) => setQuery(e.target.value)} className="min-w-0 basis-full sm:basis-0 sm:flex-1" />
                <Button type="submit">
                  <Search aria-hidden />
                  {t('search')}
                </Button>
                {results && (
                  <Button type="button" variant="ghost" onClick={() => (setResults(null), setQuery(''))}>
                    {t('clear')}
                  </Button>
                )}
              </div>
              {results && !semantic && <p className="text-sm text-muted-foreground">{t('semanticOff')}</p>}
            </form>
            <div className="grid gap-3 sm:grid-cols-3">
              <FilterSelect id="f-area" label={t('filters.area')} value={filters.area} onChange={(area) => setFilters({ ...filters, area })}
                options={LIFE_AREA_KEYS.map((a) => [a, t(`interview:areas.${a}`)])} all={t('filters.all')} />
              <FilterSelect id="f-trust" label={t('filters.trust')} value={filters.trust} onChange={(trust) => setFilters({ ...filters, trust })}
                options={TRUST_TAGS.map((k) => [k, t(`trust.${k}`)])} all={t('filters.all')} />
              <FilterSelect id="f-person" label={t('filters.person')} value={filters.person} onChange={(person) => setFilters({ ...filters, person })}
                options={people.map((p) => [p.id, p.name])} all={t('filters.all')} />
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="flex min-h-11 items-center gap-2">
                <input type="checkbox" checked={filters.pinned} onChange={(e) => setFilters({ ...filters, pinned: e.target.checked })} className="size-5 accent-[var(--primary)]" />
                {t('filters.pinned')}
              </label>
              {isSubject && (
                <label className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" checked={filters.hidden} onChange={(e) => setFilters({ ...filters, hidden: e.target.checked })} className="size-5 accent-[var(--primary)]" />
                  {t('filters.hidden')}
                </label>
              )}
            </div>
          </Section>

          {results && <p className="font-bold" role="status">{t('results', { count: visible.length })}</p>}
          {items && visible.length === 0 && (
            <Section>
              <p className="text-muted-foreground">{results ? t('noResults') : t('empty', { context: ctx })}</p>
            </Section>
          )}
          <ul className="flex flex-col gap-3" data-testid="library">
            {visible.map((m) => (
              <li key={m.id}>
                <Section>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="text-lg font-extrabold">{m.title}</h2>
                    <div className="flex flex-wrap gap-1">
                      {m.pinned && <Badge><Pin className="size-3.5" aria-hidden />{t('pinned')}</Badge>}
                      {m.life_area && <Badge variant="outline">{t(`interview:areas.${m.life_area}`)}</Badge>}
                      <Badge variant={m.trust_tag === 'remember' || m.trust_tag === 'told' ? 'default' : 'warning'}>{t(`trust.${m.trust_tag}`)}</Badge>
                      {m.hidden_from_family && <Badge variant="outline"><EyeOff className="size-3.5" aria-hidden />{t('hidden')}</Badge>}
                    </div>
                  </div>
                  {m.quote && <blockquote className="border-l-4 border-primary pl-3 text-muted-foreground">„{m.quote}“</blockquote>}
                  {!m.quote && m.summary && <p className="text-muted-foreground">{m.summary}</p>}
                  <p className="text-sm text-muted-foreground">
                    {[m.when_text, m.place, ...m.memory_people.map((p) => personName(p.person_id)), m.source === 'family' && m.source_user_id ? t('byFamily', { name: names[m.source_user_id] || '…' }) : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {canEditMemory(m, circle.role, me) && !circle.locked && (
                      <Button asChild variant="outline" size="sm">
                        <Link to={`${base}/${m.id}`}>
                          <Pencil aria-hidden />
                          {t('edit')}
                        </Link>
                      </Button>
                    )}
                    {isSubject && !circle.locked && (
                      <>
                        <Button variant="ghost" size="sm" onClick={() => void patch(m, { pinned: !m.pinned })}>
                          {m.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
                          {m.pinned ? t('unpin') : t('pin')}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => void patch(m, { hidden_from_family: !m.hidden_from_family })}>
                          <EyeOff aria-hidden />
                          {m.hidden_from_family ? t('show') : t('hide')}
                        </Button>
                      </>
                    )}
                  </div>
                </Section>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function FilterSelect({ id, label, value, onChange, options, all }: { id: string; label: string; value: string; onChange: (v: string) => void; options: [string, string][]; all: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id} className="text-sm">{label}</Label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{all}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </Select>
    </div>
  )
}
