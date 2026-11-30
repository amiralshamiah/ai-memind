// PROTOTYP – nur intern: the day's protocol of the Begleitmodus, for family and the subject.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Brain, Camera, FileAudio, MessageSquareText, ScrollText, Trash2, UserCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { callFunction } from '@/lib/functions'
import { useCircle } from '@/features/circles/circleContext'
import { PageHeader } from '@/features/manage/PageHeader'
import { timeLabel } from '@/features/family/time'

interface Row {
  id: string
  kind: 'speech' | 'audio' | 'photo' | 'presence' | 'assist'
  at: string
  transcript: string | null
  is_question: boolean
  storage_path: string | null
  people: string[]
  description: string | null
  objects: { name: string; place: string }[] | null
}

const ICON = { speech: MessageSquareText, audio: FileAudio, photo: Camera, presence: UserCheck, assist: Brain } as const
type Filter = 'all' | 'visit' | 'photo' | 'talk'
const FILTERS: Filter[] = ['all', 'visit', 'photo', 'talk']
function matches(r: Row, f: Filter) {
  if (f === 'all') return true
  if (f === 'visit') return r.kind === 'presence' || (r.kind === 'photo' && r.people.length > 0)
  if (f === 'photo') return r.kind === 'photo'
  return r.kind === 'speech' || r.kind === 'audio' || r.kind === 'assist'
}
const berlinDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d)

export function ProtocolPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('family')
  const circle = useCircle()
  const [day, setDay] = useState(() => berlinDay(new Date()))
  const [filter, setFilter] = useState<Filter>('all')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [enabled, setEnabled] = useState(true)
  const [info, setInfo] = useState<string | null>(null)
  const [memories, setMemories] = useState<{ id: string; title: string; summary: string | null }[]>([])

  const load = useCallback(async () => {
    const from = new Date(`${day}T00:00:00`)
    const to = new Date(from.getTime() + 86_400_000)
    const [{ data }, { data: ppl }, { data: s }, { data: mem }] = await Promise.all([
      supabase.from('ambient_segments').select('id, kind, at, transcript, is_question, storage_path, people, description, objects')
        .eq('circle_id', circle.circle_id).gte('at', from.toISOString()).lt('at', to.toISOString()).order('at', { ascending: false }),
      supabase.from('close_people').select('id, name').eq('circle_id', circle.circle_id),
      supabase.from('patient_settings').select('ambient_enabled').eq('circle_id', circle.circle_id).maybeSingle(),
      supabase.from('memories').select('id, title, summary').eq('circle_id', circle.circle_id).eq('source', 'ambient')
        .gte('created_at', from.toISOString()).lt('created_at', to.toISOString()).order('created_at', { ascending: false }),
    ])
    const list = (data ?? []) as Row[]
    setRows(list)
    setNames(Object.fromEntries(((ppl ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name.split(' ')[0]!])))
    setEnabled(Boolean(s?.ambient_enabled))
    setMemories((mem ?? []) as { id: string; title: string; summary: string | null }[])
    const photos = list.filter((r) => r.kind === 'photo' && r.storage_path).map((r) => r.storage_path!)
    const audio = list.filter((r) => r.kind === 'audio' && r.storage_path).map((r) => r.storage_path!)
    const signed: Record<string, string> = {}
    if (photos.length) for (const x of (await supabase.storage.from('photos').createSignedUrls(photos, 300)).data ?? []) if (x.path && x.signedUrl) signed[x.path] = x.signedUrl
    if (audio.length) for (const x of (await supabase.storage.from('audio').createSignedUrls(audio, 300)).data ?? []) if (x.path && x.signedUrl) signed[x.path] = x.signedUrl
    setUrls(signed)
  }, [circle.circle_id, day])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount and day change
    void load()
  }, [load])

  async function remove(r: Row) {
    if (r.storage_path) await supabase.storage.from(r.kind === 'audio' ? 'audio' : 'photos').remove([r.storage_path]).catch(() => undefined)
    await supabase.from('ambient_segments').delete().eq('id', r.id)
    await load()
  }

  async function digest() {
    try {
      const res = await callFunction<{ memories: number }>('ambient', { action: 'digest', circle_id: circle.circle_id })
      setInfo(res.memories ? t('protocol.digested', { count: res.memories }) : t('protocol.digestedNone'))
      await load()
    } catch {
      setInfo(t('protocol.digestedNone'))
    }
  }

  const [{ today, yesterday }] = useState(() => ({ today: berlinDay(new Date()), yesterday: berlinDay(new Date(Date.now() - 86_400_000)) }))
  const who = useMemo(() => (ids: string[]) => ids.map((id) => names[id]).filter(Boolean).join(', '), [names])

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, visit: 0, photo: 0, talk: 0 }
    for (const r of rows ?? []) for (const f of FILTERS) if (matches(r, f)) c[f]++
    return c
  }, [rows])
  const shown = (rows ?? []).filter((r) => matches(r, filter))

  return (
    <div className="flex flex-col gap-5" data-testid="protocol-page">
      <PageHeader title={t('protocol.title')} intro={t('protocol.intro')} backTo={backTo} />
      {!enabled && <p className="rounded-md border-2 border-warning p-4">{t('protocol.off')}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`v10-status-dot${enabled ? '' : ' off'}`} aria-hidden />
          <span className="text-sm text-[var(--muted)]">{enabled ? t('protocol.live') : t('protocol.paused')}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={`v10-filter${day === today ? ' on' : ''}`} aria-pressed={day === today} onClick={() => setDay(today)}>{t('protocol.today')}</button>
          <button type="button" className={`v10-filter${day === yesterday ? ' on' : ''}`} aria-pressed={day === yesterday} onClick={() => setDay(yesterday)}>{t('protocol.yesterday')}</button>
          <input type="date" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} className="v10-filter" aria-label={t('protocol.pickDay')} />
        </div>
      </div>

      <div className="v10-filters" role="group" aria-label={t('protocol.filterLabel')}>
        {FILTERS.map((f) => (
          <button key={f} type="button" className={`v10-filter${filter === f ? ' on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {t(`protocol.filter.${f}`)} <span className="opacity-70">{counts[f]}</span>
          </button>
        ))}
      </div>

      {memories.length > 0 && (
        <section className="v10-card" aria-labelledby="protocol-mem-title">
          <h2 id="protocol-mem-title" className="mb-2 text-lg font-extrabold">{t('protocol.memories')}</h2>
          <ul className="flex flex-col gap-2" data-testid="protocol-memories">
            {memories.map((m) => (
              <li key={m.id}><span className="font-bold">{m.title}</span>{m.summary ? ` – ${m.summary}` : ''}</li>
            ))}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" onClick={() => void digest()}>{t('protocol.digest')}</Button>
        {info && <p role="status" className="font-bold text-primary">{info}</p>}
      </div>

      {rows && shown.length === 0 ? (
        <div className="v10-empty">
          <ScrollText aria-hidden />
          <p>{rows.length === 0 ? t('protocol.empty') : t('protocol.emptyFilter')}</p>
        </div>
      ) : (
        <ol className="v10-timeline" data-testid="protocol-list">
          {shown.map((r) => {
            const Icon = ICON[r.kind]
            const person = r.people.length > 0 ? who(r.people) : ''
            return (
              <li key={r.id} className="v10-event" data-testid="protocol-entry" data-kind={r.kind}>
                <span className="v10-event-time">{timeLabel(r.at)} Uhr</span>
                <div className="v10-card">
                  <div className="flex items-start gap-3">
                    {person && (r.kind === 'presence' || r.kind === 'photo') ? (
                      <span className="v10-avatar" aria-hidden>{person.slice(0, 1)}</span>
                    ) : (
                      <span className="v10-tile-icon" aria-hidden><Icon /></span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="chip-v10">{t(`protocol.kind.${r.kind}`)}</span>
                        {r.is_question && <span className="chip-v10 strong">{t('protocol.question')}</span>}
                      </div>
                      {r.kind === 'speech' && <p className="v10-event-text">„{r.transcript}“</p>}
                      {r.kind === 'assist' && <p className="v10-event-text font-bold text-primary">{r.transcript}</p>}
                      {r.kind === 'presence' && <h3 className="v10-event-title">{t('protocol.presence', { names: person })}</h3>}
                      {r.kind === 'photo' && r.people.length > 0 && <h3 className="v10-event-title">{t('protocol.recognized', { names: person })}</h3>}
                      {r.kind === 'audio' && <h3 className="v10-event-title">{t('protocol.kind.audio')}</h3>}
                    </div>
                    <button type="button" className="v10-delete" aria-label={t('protocol.delete')} onClick={() => void remove(r)}><Trash2 aria-hidden /></button>
                  </div>
                  {r.kind === 'photo' && r.storage_path && urls[r.storage_path] && (
                    <img src={urls[r.storage_path]} alt={r.description ?? ''} className="mt-3 max-h-60 w-full rounded-2xl object-cover" />
                  )}
                  {r.description && <p className="mt-2 text-sm text-[var(--muted)]"><span className="font-bold">{t('protocol.described')}:</span> {r.description}</p>}
                  {r.kind === 'photo' && r.objects && r.objects.length > 0 && (
                    <p className="mt-1 text-sm text-[var(--muted)]"><span className="font-bold">{t('protocol.objects')}:</span> {r.objects.map((o) => o.name).join(', ')}</p>
                  )}
                  {r.kind === 'photo' && !r.description && <p className="mt-2 text-sm text-[var(--muted)]">{t('protocol.notDescribed')}</p>}
                  {r.kind === 'audio' && r.storage_path && urls[r.storage_path] && <audio controls src={urls[r.storage_path]} className="mt-2 w-full" />}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
