import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { TwinCard } from '@/features/twin/TwinPage'
import { DriftAlert } from '@/features/twin/DriftAlert'
import { DeathConfirmCard } from '@/features/legacy/LegacyPage'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CalendarHeart, CheckCircle2, Lightbulb, Plus, Trash2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { errorCode } from '@/lib/functions'
import { useAuth } from '@/features/auth/authContext'
import { useCircle } from '@/features/circles/circleContext'
import { ErrorText, PageHeader, Section } from '@/features/manage/PageHeader'
import { useProfiles } from '@/features/manage/useProfiles'
import { dayLabel, hhmm, localInputToIso, timeLabel } from './time'
import { useDoses } from './useDoses'

const MOODS = ['gut', 'ruhig', 'unruhig', 'traurig', 'muede'] as const

interface Summary {
  text: string | null
  mood: string | null
  mood_entered_by: string | null
}
interface Visit {
  id: string
  title: string
  starts_at: string
  person_name: string | null
  person_relation: string | null
}
interface Suggestion {
  kind: string
  ref_id: string | null
  label: string | null
}

// ---------------------------------------------------------------------------
export function FamilyOverview() {
  const { t } = useTranslation(['family', 'interview'])
  const circle = useCircle()
  const base = `/c/${circle.circle_id}/family`
  const name = circle.nickname ?? circle.subject_name.split(' ')[0]
  const { doses } = useDoses(circle.circle_id)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [visit, setVisit] = useState<Visit | null>(null)
  const [missing, setMissing] = useState<Suggestion[]>([])
  const names = useProfiles([summary?.mood_entered_by])

  const load = useCallback(async () => {
    const [s, v, m] = await Promise.all([
      supabase.rpc('daily_summary', { p_circle_id: circle.circle_id }),
      supabase.rpc('next_visit', { p_circle_id: circle.circle_id }),
      supabase.rpc('missing_suggestions', { p_circle_id: circle.circle_id }),
    ])
    setSummary((s.data as Summary | null) ?? null)
    setVisit(((v.data ?? []) as Visit[])[0] ?? null)
    setMissing((m.data ?? []) as Suggestion[])
  }, [circle.circle_id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  async function setMood(mood: string) {
    await supabase.rpc('set_mood', { p_circle_id: circle.circle_id, p_mood: mood })
    await load()
  }

  const missed = doses.filter((d) => d.state === 'missed')
  const link = (s: Suggestion) =>
    s.kind === 'person_photo' || s.kind === 'person_consent'
      ? `${base}/more/people/${s.ref_id}`
      : s.kind === 'no_pin'
        ? `${base}/more/patient`
        : s.kind === 'no_guardian'
          ? `${base}/more/guardian`
          : s.kind === 'no_visit'
            ? `${base}/appointments`
            : `${base}/memories/new`
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('overview.title', { name: circle.subject_name })} />
      <DeathConfirmCard />
      {missed.length > 0 && (
        <section role="alert" className="flex flex-col gap-2 rounded-card border-2 border-warning bg-card p-5" data-testid="missed-medications">
          <h2 className="flex items-center gap-2 text-xl font-extrabold text-warning">
            <AlertTriangle className="size-6" aria-hidden />
            {t('overview.missedTitle')}
          </h2>
          <ul className="list-disc pl-6">
            {missed.map((d) => (
              <li key={d.event_id}>{t('overview.missedItem', { name: d.name, time: timeLabel(d.due_at) })}</li>
            ))}
          </ul>
          <Link to={`${base}/medications`} className="self-start font-bold text-primary underline-offset-4 hover:underline">
            {t('overview.toMedications')}
          </Link>
        </section>
      )}
      <Section title={t('overview.today')}>
        <p className="text-lg" data-testid="daily-summary">{summary?.text}</p>
        <p className="text-sm text-muted-foreground">{t('overview.summaryNote')}</p>
      </Section>
      <Section title={t('overview.moodTitle', { name })}>
        <div className="flex flex-wrap gap-2" role="group">
          {MOODS.map((m) => (
            <Button key={m} variant={summary?.mood === m ? 'default' : 'outline'} size="sm" aria-pressed={summary?.mood === m} onClick={() => void setMood(m)}>
              {t(`overview.moods.${m}`)}
            </Button>
          ))}
        </div>
        {summary?.mood_entered_by && <p className="text-sm text-muted-foreground">{t('overview.moodBy', { name: names[summary.mood_entered_by] ?? '' })}</p>}
        <p className="text-sm text-muted-foreground">{t('overview.moodNote')}</p>
      </Section>
      <Section title={t('overview.nextVisit')}>
        {visit ? (
          <p className="flex items-center gap-2 text-lg" data-testid="family-next-visit">
            <CalendarHeart className="size-6 text-primary" aria-hidden />
            {dayLabel(visit.starts_at)}, {timeLabel(visit.starts_at)} · {visit.title}
          </p>
        ) : (
          <p className="text-muted-foreground">{t('overview.noVisit')}</p>
        )}
      </Section>
      <DriftAlert />
      <TwinCard to={`${base}/twin`} />
      <Section title={t('overview.missingTitle')}>
        <p className="text-muted-foreground">{missing.length ? t('overview.missingIntro') : t('overview.nothingMissing')}</p>
        <ul className="flex flex-col gap-2" data-testid="missing">
          {missing.map((s, i) => (
            <li key={`${s.kind}-${s.ref_id ?? s.label ?? i}`}>
              <Link to={link(s)} className="flex min-h-11 items-center gap-2 font-bold text-primary hover:underline">
                <Lightbulb className="size-5" aria-hidden />
                {t(`overview.missing.${s.kind}`, { label: s.label, area: s.label ? t(`interview:areas.${s.label}`) : '' })}
              </Link>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  )
}

// ---------------------------------------------------------------------------
interface Appointment {
  id: string
  title: string
  kind: 'visit' | 'doctor' | 'other'
  person_id: string | null
  starts_at: string
  notes: string | null
}

export function AppointmentsPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation(['family', 'manage'])
  const circle = useCircle()
  const [items, setItems] = useState<Appointment[]>([])
  const [people, setPeople] = useState<{ id: string; name: string }[]>([])
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<Appointment['kind']>('visit')
  const [person, setPerson] = useState('')
  const [when, setWhen] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loadedAt, setLoadedAt] = useState(0)

  const load = useCallback(async () => {
    setLoadedAt(Date.now())
    const [a, p] = await Promise.all([
      supabase.from('appointments').select('id, title, kind, person_id, starts_at, notes').eq('circle_id', circle.circle_id).order('starts_at'),
      supabase.from('close_people').select('id, name').eq('circle_id', circle.circle_id).eq('life_status', 'living').order('name'),
    ])
    setItems((a.data ?? []) as Appointment[])
    setPeople((p.data ?? []) as { id: string; name: string }[])
  }, [circle.circle_id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || !when) return
    setError(null)
    const { error: err } = await supabase.from('appointments').insert({
      circle_id: circle.circle_id, title: title.trim(), kind, person_id: person || null, starts_at: localInputToIso(when), notes: notes.trim() || null,
    })
    if (err) return setError(t(`manage:errors.${errorCode(err)}`, { defaultValue: t('manage:errors.generic') }))
    setTitle('')
    setNotes('')
    setWhen('')
    await load()
  }
  async function remove(id: string) {
    await supabase.from('appointments').delete().eq('id', id)
    await load()
  }

  const upcoming = items.filter((a) => new Date(a.starts_at).getTime() >= loadedAt - 2 * 3_600_000)
  const personName = (id: string | null) => people.find((p) => p.id === id)?.name
  const editable = circle.role !== 'doctor' && !circle.locked
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('nav.appointments')} backTo={backTo} />
      {error && <ErrorText>{error}</ErrorText>}
      <Section title={t('appointments.upcoming')}>
        {upcoming.length === 0 ? (
          <p className="text-muted-foreground">{t('appointments.emptyBody')}</p>
        ) : (
          <ul className="flex flex-col divide-y" data-testid="appointments">
            {upcoming.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                <div className="flex min-w-0 flex-col">
                  <span className="text-sm text-muted-foreground">{dayLabel(a.starts_at)}, {timeLabel(a.starts_at)}</span>
                  <span className="font-bold">{a.title}</span>
                  <span className="flex flex-wrap gap-1">
                    <Badge variant="outline">{t(`appointments.kinds.${a.kind}`)}</Badge>
                    {personName(a.person_id) && <Badge>{personName(a.person_id)}</Badge>}
                  </span>
                  {a.notes && <span className="text-sm text-muted-foreground">{a.notes}</span>}
                </div>
                {editable && (
                  <Button variant="ghost" size="icon" aria-label={`${t('appointments.delete')}: ${a.title}`} onClick={() => void remove(a.id)}>
                    <Trash2 aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      {editable && (
        <Section title={t('appointments.add')}>
          <form onSubmit={add} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="ap-title">{t('appointments.title')}</Label>
              <Input id="ap-title" value={title} maxLength={200} placeholder={t('appointments.titlePlaceholder')} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex min-w-0 flex-col gap-2">
                <Label htmlFor="ap-kind">{t('appointments.kind')}</Label>
                <Select id="ap-kind" value={kind} onChange={(e) => setKind(e.target.value as Appointment['kind'])}>
                  {(['visit', 'doctor', 'other'] as const).map((k) => (
                    <option key={k} value={k}>{t(`appointments.kinds.${k}`)}</option>
                  ))}
                </Select>
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <Label htmlFor="ap-person">{t('appointments.person')}</Label>
                <Select id="ap-person" value={person} onChange={(e) => setPerson(e.target.value)}>
                  <option value="">{t('appointments.none')}</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </Select>
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <Label htmlFor="ap-when">{t('appointments.when')}</Label>
                <Input id="ap-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="ap-notes">{t('appointments.notes')}</Label>
              <Input id="ap-notes" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <Button type="submit" className="self-start" disabled={!title.trim() || !when}>
              <Plus aria-hidden />
              {t('appointments.save')}
            </Button>
          </form>
        </Section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
interface Medication {
  id: string
  name: string
  dose: string | null
  times: string[]
  notes: string | null
  active: boolean
}

export function MedicationsPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation(['family', 'manage'])
  const circle = useCircle()
  const { session } = useAuth()
  const { doses, confirm, reload } = useDoses(circle.circle_id)
  const [meds, setMeds] = useState<Medication[]>([])
  const [editing, setEditing] = useState<Medication | null>(null)
  const names = useProfiles(doses.map((d) => d.confirmed_by))

  const load = useCallback(async () => {
    const { data } = await supabase.from('medications').select('id, name, dose, times, notes, active').eq('circle_id', circle.circle_id).order('name')
    setMeds((data ?? []) as Medication[])
  }, [circle.circle_id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  const editable = circle.role !== 'doctor' && !circle.locked
  const blank: Medication = { id: '', name: '', dose: null, times: ['08:00'], notes: null, active: true }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('nav.medications')} intro={t('medications.note')} backTo={backTo} />
      <Section title={t('medications.today')}>
        {doses.length === 0 ? (
          <p className="text-muted-foreground">{t('medications.noneToday')}</p>
        ) : (
          <ul className="flex flex-col divide-y" data-testid="doses">
            {doses.map((d) => (
              <li key={d.event_id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="tabular-nums font-bold">{timeLabel(d.due_at)}</span>
                  <span>{d.name}{d.dose ? `, ${d.dose}` : ''}</span>
                  <Badge variant={d.state === 'missed' ? 'warning' : d.state === 'confirmed' ? 'default' : 'outline'}>{t(`medications.states.${d.state}`)}</Badge>
                  {d.confirmed_by && <span className="text-sm text-muted-foreground">{t('medications.by', { name: d.confirmed_by === session?.user.id ? t('manage:you') : (names[d.confirmed_by] ?? '') })}</span>}
                </span>
                {editable && d.state !== 'confirmed' && d.state !== 'later' && (
                  <Button size="sm" variant="outline" onClick={() => void confirm(d.event_id)}>
                    <CheckCircle2 aria-hidden />
                    {t('medications.confirm')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={t('medications.list')}>
        <ul className="flex flex-col divide-y">
          {meds.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-bold">{m.name}</span>
                {m.dose && <span className="text-muted-foreground">{m.dose}</span>}
                <span className="tabular-nums text-muted-foreground">{m.times.map(hhmm).join(', ')}</span>
                <Badge variant={m.active ? 'default' : 'outline'}>{m.active ? t('medications.active') : t('medications.inactive')}</Badge>
              </span>
              {editable && (
                <Button size="sm" variant="ghost" onClick={() => setEditing({ ...m, times: m.times.map(hhmm) })}>
                  {t('medications.edit')}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {editable && !editing && (
          <Button variant="outline" className="self-start" onClick={() => setEditing(blank)}>
            <Plus aria-hidden />
            {t('medications.add')}
          </Button>
        )}
      </Section>
      {editing && (
        <MedicationForm
          initial={editing}
          onDone={async () => {
            setEditing(null)
            await Promise.all([load(), reload()])
          }}
        />
      )}
    </div>
  )
}

function MedicationForm({ initial, onDone }: { initial: Medication; onDone: () => Promise<void> }) {
  const { t } = useTranslation(['family', 'manage'])
  const circle = useCircle()
  const [m, setM] = useState(initial)
  const [error, setError] = useState<string | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!m.name.trim()) return
    const fields = { name: m.name.trim(), dose: m.dose?.trim() || null, times: m.times.filter(Boolean), notes: m.notes?.trim() || null, active: m.active }
    const res = m.id
      ? await supabase.from('medications').update(fields).eq('id', m.id)
      : await supabase.from('medications').insert({ circle_id: circle.circle_id, ...fields })
    if (res.error) return setError(t('manage:errors.generic'))
    await onDone()
  }
  async function remove() {
    await supabase.from('medications').delete().eq('id', m.id)
    await onDone()
  }

  return (
    <Section title={m.id ? m.name : t('medications.add')}>
      <form onSubmit={save} className="flex flex-col gap-4">
        {error && <ErrorText>{error}</ErrorText>}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor="med-name">{t('medications.name')}</Label>
            <Input id="med-name" value={m.name} maxLength={120} onChange={(e) => setM({ ...m, name: e.target.value })} />
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor="med-dose">{t('medications.dose')}</Label>
            <Input id="med-dose" value={m.dose ?? ''} maxLength={120} onChange={(e) => setM({ ...m, dose: e.target.value })} />
          </div>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-bold">{t('medications.times')}</legend>
          {m.times.map((time, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input type="time" aria-label={`${t('medications.times')} ${i + 1}`} value={time} className="w-36"
                onChange={(e) => setM({ ...m, times: m.times.map((x, j) => (j === i ? e.target.value : x)) })} />
              <Button type="button" variant="ghost" size="icon" aria-label={t('medications.removeTime')} onClick={() => setM({ ...m, times: m.times.filter((_, j) => j !== i) })}>
                <X aria-hidden />
              </Button>
            </div>
          ))}
          {m.times.length < 8 && (
            <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setM({ ...m, times: [...m.times, '12:00'] })}>
              <Plus aria-hidden />
              {t('medications.addTime')}
            </Button>
          )}
        </fieldset>
        <div className="flex flex-col gap-2">
          <Label htmlFor="med-notes">{t('medications.notes')}</Label>
          <Textarea id="med-notes" value={m.notes ?? ''} maxLength={500} rows={2} onChange={(e) => setM({ ...m, notes: e.target.value })} />
        </div>
        <label className="flex min-h-11 items-center gap-3 font-bold">
          <input id="med-active" type="checkbox" checked={m.active} onChange={(e) => setM({ ...m, active: e.target.checked })} className="size-5 accent-[var(--primary)]" />
          {t('medications.active')}
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit">{t('medications.save')}</Button>
          {m.id && (
            <Button type="button" variant="ghost" onClick={() => void remove()}>
              <Trash2 aria-hidden />
              {t('medications.delete')}
            </Button>
          )}
        </div>
      </form>
    </Section>
  )
}

// ---------------------------------------------------------------------------
const PREFS = ['missed_medication', 'daily_summary', 'visit_reminder'] as const
type Prefs = Record<(typeof PREFS)[number], boolean>

export function NotificationsPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('family')
  const circle = useCircle()
  const { session } = useAuth()
  const [prefs, setPrefs] = useState<Prefs>({ missed_medication: true, daily_summary: true, visit_reminder: true })
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    void supabase
      .from('notification_prefs')
      .select('missed_medication, daily_summary, visit_reminder')
      .eq('circle_id', circle.circle_id)
      .maybeSingle()
      .then(({ data }) => data && setPrefs(data as Prefs))
  }, [circle.circle_id])

  async function toggle(key: keyof Prefs, value: boolean) {
    const next = { ...prefs, [key]: value }
    setPrefs(next)
    setSaved(false)
    const { error } = await supabase.from('notification_prefs').upsert({ circle_id: circle.circle_id, user_id: session?.user.id, ...next })
    if (!error) setSaved(true)
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('notifications.title')} intro={t('notifications.intro')} backTo={backTo} />
      <Section>
        {PREFS.map((k) => (
          <label key={k} className="flex min-h-12 items-center gap-3 font-bold">
            <input id={`pref-${k}`} type="checkbox" checked={prefs[k]} onChange={(e) => void toggle(k, e.target.checked)} className="size-6 accent-[var(--primary)]" />
            {t(`notifications.${k}`)}
          </label>
        ))}
        {saved && <p className="font-bold text-primary" role="status">{t('notifications.saved')}</p>}
      </Section>
    </div>
  )
}
