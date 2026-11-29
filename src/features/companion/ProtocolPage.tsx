// PROTOTYP – nur intern: the day's protocol of the Begleitmodus, for family and the subject.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Brain, Camera, FileAudio, MessageSquareText, Trash2, UserCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { callFunction } from '@/lib/functions'
import { useCircle } from '@/features/circles/circleContext'
import { PageHeader, Section } from '@/features/manage/PageHeader'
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
}

const ICON = { speech: MessageSquareText, audio: FileAudio, photo: Camera, presence: UserCheck, assist: Brain } as const
const berlinDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d)

export function ProtocolPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('family')
  const circle = useCircle()
  const [day, setDay] = useState(() => berlinDay(new Date()))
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
      supabase.from('ambient_segments').select('id, kind, at, transcript, is_question, storage_path, people, description')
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

  return (
    <div className="flex flex-col gap-6" data-testid="protocol-page">
      <PageHeader title={t('protocol.title')} intro={t('protocol.intro')} backTo={backTo} />
      {!enabled && <p className="rounded-md border-2 border-warning p-4">{t('protocol.off')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={day === today ? 'default' : 'outline'} onClick={() => setDay(today)}>{t('protocol.today')}</Button>
        <Button variant={day === yesterday ? 'default' : 'outline'} onClick={() => setDay(yesterday)}>{t('protocol.yesterday')}</Button>
        <input type="date" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} className="min-h-11 rounded-md border bg-background px-3" aria-label={t('protocol.title')} />
        <Button variant="outline" onClick={() => void digest()}>{t('protocol.digest')}</Button>
      </div>
      {info && <p role="status" className="font-bold text-primary">{info}</p>}

      {memories.length > 0 && (
        <Section title={t('protocol.memories')}>
          <ul className="flex flex-col gap-2" data-testid="protocol-memories">
            {memories.map((m) => (
              <li key={m.id}><span className="font-bold">{m.title}</span>{m.summary ? ` – ${m.summary}` : ''}</li>
            ))}
          </ul>
        </Section>
      )}

      {rows && rows.length === 0 ? (
        <p className="text-muted-foreground">{t('protocol.empty')}</p>
      ) : (
        <ol className="flex flex-col gap-3" data-testid="protocol-list">
          {(rows ?? []).map((r) => {
            const Icon = ICON[r.kind]
            return (
              <li key={r.id} className="flex gap-3 rounded-card border bg-card p-4" data-testid="protocol-entry" data-kind={r.kind}>
                <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary text-primary" aria-hidden><Icon className="size-5" /></span>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <span className="font-bold text-foreground">{timeLabel(r.at)} Uhr</span>
                    <span>{t(`protocol.kind.${r.kind}`)}</span>
                    {r.is_question && <Badge>{t('protocol.question')}</Badge>}
                  </div>
                  {r.kind === 'speech' && <p className="text-lg">„{r.transcript}“</p>}
                  {r.kind === 'assist' && <p className="text-lg font-bold text-primary">{r.transcript}</p>}
                  {r.kind === 'presence' && <p className="text-lg font-bold">{t('protocol.presence', { names: who(r.people) })}</p>}
                  {r.kind === 'photo' && r.storage_path && urls[r.storage_path] && (
                    <img src={urls[r.storage_path]} alt="" className="max-h-60 w-full rounded-xl object-cover" />
                  )}
                  {r.kind === 'photo' && r.people.length > 0 && <p className="font-bold">{t('protocol.recognized', { names: who(r.people) })}</p>}
                  {r.description && <p className="text-muted-foreground"><span className="font-bold">{t('protocol.described')}:</span> {r.description}</p>}
                  {r.kind === 'audio' && r.storage_path && urls[r.storage_path] && <audio controls src={urls[r.storage_path]} className="w-full" />}
                </div>
                <Button variant="ghost" size="icon" aria-label={t('protocol.delete')} onClick={() => void remove(r)}><Trash2 aria-hidden /></Button>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
