import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Lock, LockOpen, Mail, Mic, Square, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { callFunction, errorCode } from '@/lib/functions'
import { register, useCircle } from '@/features/circles/circleContext'
import { areaPath } from '@/features/circles/routing'
import { ReauthPanel } from '@/features/auth/ReauthPanel'
import { useAuth } from '@/features/auth/authContext'
import { ErrorText, PageHeader, Section } from '@/features/manage/PageHeader'
import { formatDate } from '@/features/manage/format'
import { useProfiles } from '@/features/manage/useProfiles'
import { useConsents } from '@/features/interview/useConsent'
import { useVoiceRecorder } from '@/features/voice/useVoiceRecorder'
import { useLegacyState, type LegacyState } from './useLegacyState'

type Option = 'delete' | 'archive' | 'twin'
interface Will {
  option: Option
  allowed_user_ids: string[]
  twin_months: number
  note: string | null
  confirmed_at: string | null
}
interface SealedMeta {
  id: string
  kind: 'date' | 'occasion' | 'after_death'
  title: string
  recipient_user_id: string | null
  recipient_name: string | null
  open_on: string | null
  occasion: string | null
  released_at: string | null
  opened_at: string | null
  is_open: boolean
  has_audio: boolean
}

const dateOnly = (iso: string) => formatDate(`${iso}T12:00:00`)

/** Subject: will and sealed messages. Designated guardian: the same, read-only, plus the after-death flow. */
export function LegacyPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation(['legacy', 'manage'])
  const circle = useCircle()
  const ctx = register(circle)
  const isSubject = circle.role === 'subject'
  const isGuardian = circle.role === 'family' && circle.is_guardian
  const name = circle.nickname ?? circle.subject_name.split(' ')[0]!
  const { state, reload: reloadState } = useLegacyState(circle.circle_id)
  const [will, setWill] = useState<Will | null | undefined>(undefined)
  const [sealed, setSealed] = useState<SealedMeta[]>([])
  const [family, setFamily] = useState<string[]>([])
  const names = useProfiles(family)
  const [error, setError] = useState<string | null>(null)
  const [reauth, setReauth] = useState(false)

  const load = useCallback(async () => {
    const [w, s, m] = await Promise.all([
      supabase.from('legacy_wills').select('option, allowed_user_ids, twin_months, note, confirmed_at').eq('circle_id', circle.circle_id).maybeSingle(),
      supabase.rpc('sealed_message_list', { p_circle_id: circle.circle_id }),
      supabase.from('circle_members').select('user_id, role').eq('circle_id', circle.circle_id).eq('role', 'family'),
    ])
    setWill((w.data as Will | null) ?? null)
    setSealed((s.data ?? []) as SealedMeta[])
    setFamily(((m.data ?? []) as { user_id: string }[]).map((x) => x.user_id))
  }, [circle.circle_id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  const fail = (err: unknown) => {
    const code = errorCode(err)
    if (code === 'reauth_required') return setReauth(true)
    setError(t(`manage:errors.${code}`, { defaultValue: t('manage:errors.generic') }))
  }
  const reloadAll = async () => {
    await Promise.all([load(), reloadState()])
  }

  return (
    <div className="flex flex-col gap-6" data-testid="legacy-page">
      <PageHeader title={t('title', { context: ctx })} intro={t('intro', { context: ctx })} backTo={backTo} />
      <p className="text-sm text-muted-foreground">{t('legalNote')}</p>
      {reauth && <ReauthPanel />}
      {error && <ErrorText>{error}</ErrorText>}

      {state && <DeathStatus state={state} will={will ?? null} name={name} isSubject={isSubject} isGuardian={isGuardian} onChange={reloadAll} onError={fail} />}
      {isGuardian && !state && <ReportDeath circleId={circle.circle_id} name={name} onDone={reloadAll} onError={fail} />}

      {will !== undefined && (
        <WillSection will={will} editable={isSubject && !state} names={names} family={family} onSaved={load} onError={fail} />
      )}
      <SealedSection sealed={sealed} names={names} family={family} isSubject={isSubject} isGuardian={isGuardian} onChange={load} onError={fail} />
    </div>
  )
}

function DeathStatus({ state, will, name, isSubject, isGuardian, onChange, onError }: {
  state: LegacyState; will: Will | null; name: string; isSubject: boolean; isGuardian: boolean; onChange: () => Promise<void>; onError: (e: unknown) => void
}) {
  const { t } = useTranslation('legacy')
  const circle = useCircle()
  async function rpc(fn: string, args: Record<string, unknown>) {
    const { error } = await supabase.rpc(fn, args)
    if (error) return onError(error)
    await onChange()
  }
  async function runDue() {
    try {
      await callFunction('legacy', { circle_id: circle.circle_id, action: 'run_due' })
      await onChange()
    } catch (err) {
      onError(err)
    }
  }
  if (state.status === 'reported') {
    return (
      <section role="alert" className="flex flex-col gap-3 rounded-card border-2 border-warning bg-card p-5" data-testid="death-status">
        <h2 className="text-xl font-extrabold">{t('death.title')}</h2>
        <p>{isSubject ? t('death.subjectReported') : t('death.reported', { date: formatDate(state.reported_at), count: state.confirmations.length })}</p>
        {(isSubject || isGuardian) && (
          <Button variant="outline" className="self-start" onClick={() => void rpc('withdraw_death_report', { p_circle_id: circle.circle_id })}>
            {t('death.withdraw')}
          </Button>
        )}
      </section>
    )
  }
  return (
    <section className="flex flex-col gap-3 rounded-card border bg-card p-5" data-testid="death-status">
      <h2 className="text-xl font-extrabold">{t('death.condolence', { name })}</h2>
      <p>{t('death.confirmed', { name, date: dateOnly(state.date_of_death) })}</p>
      {state.applied_option && (
        <p data-testid="will-applied">
          {t(`death.applied.${state.applied_option}`, {
            date: state.applied_option === 'delete' ? formatDate(state.delete_after!) : state.twin_until ? formatDate(state.twin_until) : '',
          })}
        </p>
      )}
      {isGuardian && !state.applied_option && !will && (
        <div className="flex flex-col gap-2">
          <p className="font-bold">{t('death.chooseTitle')}</p>
          <p>{t('death.chooseBody')}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void rpc('choose_without_will', { p_circle_id: circle.circle_id, p_option: 'archive' })}>{t('death.chooseArchive')}</Button>
            <Button variant="outline" onClick={() => void rpc('choose_without_will', { p_circle_id: circle.circle_id, p_option: 'delete' })}>{t('death.chooseDelete')}</Button>
          </div>
        </div>
      )}
      {isGuardian && state.applied_option && (
        <Button variant="outline" className="self-start" onClick={() => void runDue()}>
          {t('death.runDue')}
        </Button>
      )}
    </section>
  )
}

function ReportDeath({ circleId, name, onDone, onError }: { circleId: string; name: string; onDone: () => Promise<void>; onError: (e: unknown) => void }) {
  const { t } = useTranslation(['legacy', 'manage'])
  const [date, setDate] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [today] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date()))
  async function report() {
    const { error } = await supabase.rpc('report_death', { p_circle_id: circleId, p_date: date })
    setConfirm(false)
    if (error) return onError(error)
    await onDone()
  }
  return (
    <Section title={t('death.title')}>
      <p>{t('death.reportIntro', { name })}</p>
      <div className="flex flex-col gap-2">
        <Label htmlFor="death-date">{t('death.date')}</Label>
        <Input id="death-date" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} className="max-w-56" />
      </div>
      {confirm ? (
        <div className="flex flex-col gap-2">
          <p className="font-bold">{t('death.reportConfirm', { name })}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" onClick={() => void report()}>{t('death.reportYes')}</Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>{t('manage:cancel')}</Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" className="self-start" disabled={!date} onClick={() => setConfirm(true)}>
          {t('death.report')}
        </Button>
      )}
    </Section>
  )
}

function WillSection({ will, editable, names, family, onSaved, onError }: {
  will: Will | null; editable: boolean; names: Record<string, string>; family: string[]; onSaved: () => Promise<void>; onError: (e: unknown) => void
}) {
  const { t } = useTranslation(['legacy', 'manage'])
  const circle = useCircle()
  const ctx = register(circle)
  const consents = useConsents(circle.circle_id, ['legacy'])
  const [option, setOption] = useState<Option>(will?.option ?? 'archive')
  const [allowed, setAllowed] = useState<string[]>(will?.allowed_user_ids ?? [])
  const [months, setMonths] = useState(will?.twin_months ?? 12)
  const [note, setNote] = useState(will?.note ?? '')
  const [saved, setSaved] = useState(false)
  const needsLegacy = option !== 'delete' && consents?.legacy === false

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaved(false)
    const { error } = await supabase.rpc('save_will', { p_circle_id: circle.circle_id, p_option: option, p_allowed: allowed, p_twin_months: months, p_note: note })
    if (error) return onError(error)
    setSaved(true)
    await onSaved()
  }

  return (
    <Section title={t('will.title')}>
      {will?.confirmed_at ? (
        <div className="flex flex-col gap-1" data-testid="will-current">
          <p className="text-lg font-bold">{t(`will.option.${will.option}`)}</p>
          <p className="text-muted-foreground">{t(`will.optionDesc.${will.option}`)}</p>
          {will.option === 'twin' && (
            <>
              <p>{t('will.allowed', { names: will.allowed_user_ids.map((id) => names[id] ?? '…').join(', ') })}</p>
              <p>{t('will.duration', { months: t('will.monthsValue', { count: will.twin_months }) })}</p>
            </>
          )}
          {will.note && <p className="italic">„{will.note}“</p>}
          <p className="text-sm text-muted-foreground">{t('will.current', { date: formatDate(will.confirmed_at) })}</p>
        </div>
      ) : (
        <p>{t('will.none', { context: ctx })}</p>
      )}
      {editable && (
        <form onSubmit={save} className="flex flex-col gap-4 border-t pt-4">
          <fieldset className="flex flex-col gap-2">
            {(['archive', 'twin', 'delete'] as const).map((o) => (
              <label key={o} className="flex min-h-12 cursor-pointer items-start gap-3">
                <input type="radio" name="will-option" checked={option === o} onChange={() => setOption(o)} className="mt-1 size-6 accent-[var(--primary)]" />
                <span>
                  <span className="block font-bold">{t(`will.option.${o}`)}</span>
                  <span className="text-muted-foreground">{t(`will.optionDesc.${o}`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {option === 'twin' && (
            <div className="flex flex-col gap-3 rounded-card border bg-background p-4">
              <fieldset className="flex flex-col gap-1">
                <legend className="mb-1 font-bold">{t('will.people')}</legend>
                {family.map((id) => (
                  <label key={id} className="flex min-h-11 items-center gap-3">
                    <input
                      type="checkbox"
                      className="size-5 accent-[var(--primary)]"
                      checked={allowed.includes(id)}
                      onChange={(e) => setAllowed((a) => (e.target.checked ? [...a, id] : a.filter((x) => x !== id)))}
                    />
                    {names[id] ?? '…'}
                  </label>
                ))}
              </fieldset>
              <div className="flex flex-col gap-1">
                <Label htmlFor="twin-months">{t('will.months')}</Label>
                <select id="twin-months" value={months} onChange={(e) => setMonths(Number(e.target.value))} className="min-h-11 max-w-56 rounded-md border bg-background px-3">
                  {[3, 6, 12, 24].map((m) => (
                    <option key={m} value={m}>{t('will.monthsValue', { count: m })}</option>
                  ))}
                </select>
              </div>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <Label htmlFor="will-note">{t('will.note')}</Label>
            <Textarea id="will-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          </div>
          <p className="text-sm text-muted-foreground">{t('will.voiceNote')}</p>
          {needsLegacy && (
            <p className="rounded-md border-2 border-warning p-3">
              {t('will.needsLegacy')}{' '}
              <Link className="font-bold text-primary underline" to={`${areaPath(circle.circle_id, 'subject')}/consents`}>{t('will.toConsents')}</Link>
            </p>
          )}
          {saved && <p role="status" className="font-bold text-primary">{t('will.saved')}</p>}
          <Button type="submit" className="self-start" disabled={needsLegacy || (option === 'twin' && allowed.length === 0)}>
            {t('will.save')}
          </Button>
        </form>
      )}
    </Section>
  )
}

function SealedSection({ sealed, names, family, isSubject, isGuardian, onChange, onError }: {
  sealed: SealedMeta[]; names: Record<string, string>; family: string[]; isSubject: boolean; isGuardian: boolean; onChange: () => Promise<void>; onError: (e: unknown) => void
}) {
  const { t } = useTranslation(['legacy', 'manage'])
  const circle = useCircle()
  const ctx = register(circle)
  const [releasing, setReleasing] = useState<string | null>(null)
  const recipient = (s: SealedMeta) => (s.recipient_user_id ? names[s.recipient_user_id] ?? '…' : s.recipient_name ?? t('sealed.everyone'))
  const when = (s: SealedMeta) => t(`sealed.kindShort.${s.kind}`, { date: s.open_on ? dateOnly(s.open_on) : '', occasion: s.occasion ?? '' })

  async function release(id: string) {
    const { error } = await supabase.rpc('release_sealed_message', { p_id: id })
    setReleasing(null)
    if (error) return onError(error)
    await onChange()
  }
  async function remove(id: string) {
    const { error } = await supabase.from('sealed_messages').delete().eq('id', id)
    if (error) return onError(error)
    await onChange()
  }

  if (!isSubject && !isGuardian) return null
  return (
    <Section title={t('sealed.title')}>
      <p className="text-muted-foreground">{t('sealed.intro', { context: ctx })}</p>
      {sealed.length === 0 ? (
        <p>{t('sealed.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="sealed-list">
          {sealed.map((s) => (
            <li key={s.id} className="flex flex-col gap-2 rounded-card border bg-background p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 font-bold break-words">
                  {s.is_open ? <LockOpen className="size-5 shrink-0 text-primary" aria-hidden /> : <Lock className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
                  {s.title}
                </span>
                <Badge variant={s.is_open ? 'default' : 'outline'}>{t(`sealed.state.${s.opened_at ? 'opened' : s.is_open ? 'open' : 'sealed'}`)}</Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {t('sealed.for', { name: recipient(s) })} · {when(s)}
              </p>
              <div className="flex flex-wrap gap-2">
                {isGuardian && s.kind === 'occasion' && !s.released_at && (
                  releasing === s.id ? (
                    <>
                      <span className="font-bold">{t('sealed.releaseConfirm', { name: recipient(s) })}</span>
                      <Button size="sm" onClick={() => void release(s.id)}>{t('sealed.releaseYes')}</Button>
                      <Button size="sm" variant="ghost" onClick={() => setReleasing(null)}>{t('manage:cancel')}</Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setReleasing(s.id)}>{t('sealed.release')}</Button>
                  )
                )}
                {isSubject && (
                  <Button size="sm" variant="ghost" onClick={() => void remove(s.id)} aria-label={`${t('sealed.delete')}: ${s.title}`}>
                    <Trash2 aria-hidden />
                    {t('sealed.delete')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {isSubject && !circle.locked && <NewSealed family={family} names={names} onSaved={onChange} onError={onError} />}
    </Section>
  )
}

function NewSealed({ family, names, onSaved, onError }: { family: string[]; names: Record<string, string>; onSaved: () => Promise<void>; onError: (e: unknown) => void }) {
  const { t } = useTranslation('legacy')
  const circle = useCircle()
  const rec = useVoiceRecorder()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [recipientId, setRecipientId] = useState('')
  const [kind, setKind] = useState<'date' | 'occasion' | 'after_death'>('date')
  const [date, setDate] = useState('')
  const [occasion, setOccasion] = useState('')
  const [text, setText] = useState('')
  const [audio, setAudio] = useState<Blob | null>(null)
  const [tomorrow] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10))
  const valid = title.trim() && (text.trim() || audio) && (kind !== 'date' || date) && (kind !== 'occasion' || occasion.trim())

  async function toggleRecord() {
    if (rec.status === 'recording') setAudio(await rec.stop())
    else await rec.start()
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    let audioPath: string | null = null
    if (audio) {
      audioPath = `${circle.circle_id}/sealed/${crypto.randomUUID()}.${audio.type.includes('mp4') ? 'm4a' : 'webm'}`
      const { error } = await supabase.storage.from('audio').upload(audioPath, audio, { contentType: audio.type || 'audio/webm' })
      if (error) return onError(error)
    }
    const { error } = await supabase.from('sealed_messages').insert({
      circle_id: circle.circle_id,
      kind,
      title: title.trim(),
      recipient_user_id: recipientId || null,
      open_on: kind === 'date' ? date : null,
      occasion: kind === 'occasion' ? occasion.trim() : null,
      text: text.trim() || null,
      audio_path: audioPath,
    })
    if (error) return onError(error)
    setTitle('')
    setText('')
    setAudio(null)
    setOpen(false)
    await onSaved()
  }

  if (!open) {
    return (
      <Button variant="outline" className="self-start" onClick={() => setOpen(true)}>
        <Mail aria-hidden />
        {t('sealed.new')}
      </Button>
    )
  }
  return (
    <form onSubmit={save} className="flex flex-col gap-4 border-t pt-4" data-testid="new-sealed">
      <div className="flex flex-col gap-1">
        <Label htmlFor="sealed-title">{t('sealed.titleLabel')}</Label>
        <Input id="sealed-title" value={title} maxLength={200} placeholder={t('sealed.titlePlaceholder')} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="sealed-recipient">{t('sealed.recipient')}</Label>
        <select id="sealed-recipient" value={recipientId} onChange={(e) => setRecipientId(e.target.value)} className="min-h-11 rounded-md border bg-background px-3">
          <option value="">{t('sealed.everyone')}</option>
          {family.map((id) => (
            <option key={id} value={id}>{names[id] ?? '…'}</option>
          ))}
        </select>
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-bold">{t('sealed.when')}</legend>
        {(['date', 'occasion', 'after_death'] as const).map((k) => (
          <label key={k} className="flex min-h-11 items-center gap-3">
            <input type="radio" name="sealed-kind" checked={kind === k} onChange={() => setKind(k)} className="size-5 accent-[var(--primary)]" />
            {t(`sealed.kind.${k}`)}
          </label>
        ))}
      </fieldset>
      {kind === 'date' && (
        <div className="flex flex-col gap-1">
          <Label htmlFor="sealed-date">{t('sealed.date')}</Label>
          <Input id="sealed-date" type="date" min={tomorrow} value={date} onChange={(e) => setDate(e.target.value)} className="max-w-56" />
        </div>
      )}
      {kind === 'occasion' && (
        <div className="flex flex-col gap-1">
          <Label htmlFor="sealed-occasion">{t('sealed.occasion')}</Label>
          <Input id="sealed-occasion" value={occasion} maxLength={200} placeholder={t('sealed.occasionPlaceholder')} onChange={(e) => setOccasion(e.target.value)} />
          <p className="text-sm text-muted-foreground">{t('sealed.occasionHint')}</p>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <Label htmlFor="sealed-text">{t('sealed.text')}</Label>
        <Textarea id="sealed-text" value={text} maxLength={20000} rows={6} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => void toggleRecord()}>
          {rec.status === 'recording' ? <Square aria-hidden /> : <Mic aria-hidden />}
          {rec.status === 'recording' ? t('sealed.recordStop') : t('sealed.record')}
        </Button>
        {audio && <Badge>{t('sealed.recorded')}</Badge>}
      </div>
      <Button type="submit" className="self-start" disabled={!valid || rec.status === 'recording'}>
        <Lock aria-hidden />
        {t('sealed.save')}
      </Button>
    </form>
  )
}

/** Other family members and the doctor confirm a reported death (two confirmations, §12 phase 10). */
export function DeathConfirmCard() {
  const { t } = useTranslation(['legacy', 'manage'])
  const circle = useCircle()
  const { session } = useAuth()
  const me = session?.user.id
  const { state, reload } = useLegacyState(circle.circle_id)
  const [error, setError] = useState<string | null>(null)
  if (!state || state.status !== 'reported' || circle.role === 'subject' || state.reported_by === me) return null
  const done = state.confirmations.some((c) => c.user_id === me)
  const name = circle.nickname ?? circle.subject_name.split(' ')[0]!
  async function confirm() {
    const { error: e } = await supabase.rpc('confirm_death', { p_circle_id: circle.circle_id })
    if (e) return setError(t(`manage:errors.${errorCode(e)}`, { defaultValue: t('manage:errors.generic') }))
    await reload()
  }
  return (
    <section className="flex flex-col items-start gap-2 rounded-card border-2 border-warning bg-card p-5" data-testid="death-confirm-card">
      <h2 className="text-xl font-extrabold">{t('confirm.title')}</h2>
      <p>{t('confirm.body', { name, date: dateOnly(state.date_of_death) })}</p>
      {done ? <p className="font-bold text-primary">{t('confirm.done')}</p> : <Button onClick={() => void confirm()}>{t('confirm.button')}</Button>}
      {error && <ErrorText>{error}</ErrorText>}
    </section>
  )
}
