import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { callFunction, errorCode } from '@/lib/functions'
import { useAuth } from '@/features/auth/authContext'
import { useCircle } from '@/features/circles/circleContext'
import { ErrorText, PageHeader, Section } from '@/features/manage/PageHeader'
import { LIFE_AREA_KEYS } from './areas'
import { MEMORY_COLUMNS, TRUST_TAGS, type Memory, type TrustTag } from './types'

export function MemoryPage({ base }: { base: string }) {
  const { t } = useTranslation(['library', 'interview', 'manage'])
  const circle = useCircle()
  const { session } = useAuth()
  const navigate = useNavigate()
  const { memoryId } = useParams()
  const isNew = !memoryId
  const isSubject = circle.role === 'subject'
  const [memory, setMemory] = useState<Memory | null>(null)
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [quote, setQuote] = useState('')
  const [place, setPlace] = useState('')
  const [when, setWhen] = useState('')
  const [area, setArea] = useState<string>('')
  const [feeling, setFeeling] = useState('')
  const [trust, setTrust] = useState<TrustTag>(isSubject ? 'remember' : 'told')
  const [hidden, setHidden] = useState(false)
  const [people, setPeople] = useState<{ id: string; name: string }[]>([])
  const [linked, setLinked] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const load = useCallback(async () => {
    const { data: ppl } = await supabase.from('close_people').select('id, name').eq('circle_id', circle.circle_id).order('name')
    setPeople((ppl ?? []) as { id: string; name: string }[])
    if (!memoryId) return
    const { data } = await supabase.from('memories').select(MEMORY_COLUMNS).eq('id', memoryId).maybeSingle()
    const m = data as unknown as Memory | null
    setMemory(m)
    if (!m) return
    setTitle(m.title)
    setSummary(m.summary ?? '')
    setQuote(m.quote ?? '')
    setPlace(m.place ?? '')
    setWhen(m.when_text ?? '')
    setArea(m.life_area ?? '')
    setFeeling(m.feeling ?? '')
    setTrust(m.trust_tag)
    setHidden(m.hidden_from_family)
    setLinked(new Set(m.memory_people.map((p) => p.person_id)))
  }, [circle.circle_id, memoryId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  const quoteLocked = memory?.source === 'interview'

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return setError(t('form.invalidTitle'))
    setBusy(true)
    setError(null)
    const fields = {
      title: title.trim(),
      summary: summary.trim() || null,
      place: place.trim() || null,
      when_text: when.trim() || null,
      life_area: area || null,
      feeling: feeling.trim() || null,
      ...(quoteLocked ? {} : { quote: quote.trim() || null }),
      ...(isSubject ? { trust_tag: trust, hidden_from_family: hidden } : {}),
    }
    try {
      let id = memoryId
      if (isNew) {
        const { data, error: insErr } = await supabase
          .from('memories')
          .insert({
            circle_id: circle.circle_id,
            ...fields,
            source: isSubject ? 'subject' : 'family',
            source_user_id: session?.user.id,
            trust_tag: isSubject ? trust : 'told',
            hidden_from_family: isSubject ? hidden : false,
          })
          .select('id')
          .single()
        if (insErr) throw insErr
        id = data.id as string
      } else {
        const { error: upErr } = await supabase.from('memories').update(fields).eq('id', id!)
        if (upErr) throw upErr
      }
      const before = new Set(memory?.memory_people.map((p) => p.person_id) ?? [])
      const add = [...linked].filter((p) => !before.has(p))
      const remove = [...before].filter((p) => !linked.has(p))
      if (add.length) await supabase.from('memory_people').insert(add.map((person_id) => ({ memory_id: id, person_id, circle_id: circle.circle_id })))
      if (remove.length) await supabase.from('memory_people').delete().eq('memory_id', id!).in('person_id', remove)
      // new or changed text: compute the embedding for search (only with ai_processing; otherwise text search)
      void callFunction('embed-memories', { circle_id: circle.circle_id }).catch(() => undefined)
      navigate(base, { replace: true })
    } catch (err) {
      setError(t(`manage:errors.${errorCode(err)}`, { defaultValue: t('manage:errors.generic') }))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!memoryId) return
    const { error: delErr } = await supabase.from('memories').delete().eq('id', memoryId)
    if (delErr) return setError(t('manage:errors.generic'))
    navigate(base, { replace: true })
  }

  if (!isNew && !memory) return null
  const toggle = (id: string) => setLinked((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={isNew ? t('form.titleNew') : t('form.titleEdit')} backTo={base} />
      {error && <ErrorText>{error}</ErrorText>}
      <form onSubmit={save} className="flex flex-col gap-6" noValidate>
        <Section>
          <Field id="m-title" label={t('form.title')}>
            <Input id="m-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field id="m-summary" label={t('form.summary')}>
            <Textarea id="m-summary" value={summary} maxLength={2000} rows={4} onChange={(e) => setSummary(e.target.value)} />
          </Field>
          <Field id="m-quote" label={t('form.quote')}>
            <Textarea id="m-quote" value={quote} maxLength={1000} rows={2} readOnly={quoteLocked} onChange={(e) => setQuote(e.target.value)} />
            {quoteLocked && <p className="text-sm text-muted-foreground">{t('form.quoteLocked')}</p>}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="m-place" label={t('form.place')}>
              <Input id="m-place" value={place} maxLength={200} onChange={(e) => setPlace(e.target.value)} />
            </Field>
            <Field id="m-when" label={t('form.when')}>
              <Input id="m-when" value={when} maxLength={100} placeholder={t('form.whenPlaceholder')} onChange={(e) => setWhen(e.target.value)} />
            </Field>
            <Field id="m-area" label={t('form.area')}>
              <Select id="m-area" value={area} onChange={(e) => setArea(e.target.value)}>
                <option value="">–</option>
                {LIFE_AREA_KEYS.map((a) => (
                  <option key={a} value={a}>{t(`interview:areas.${a}`)}</option>
                ))}
              </Select>
            </Field>
            <Field id="m-feeling" label={t('form.feeling')}>
              <Input id="m-feeling" value={feeling} maxLength={60} onChange={(e) => setFeeling(e.target.value)} />
            </Field>
          </div>
          {isSubject ? (
            <Field id="m-trust" label={t('form.trust')}>
              <Select id="m-trust" value={trust} onChange={(e) => setTrust(e.target.value as TrustTag)}>
                {TRUST_TAGS.map((k) => (
                  <option key={k} value={k}>{t(`trust.${k}`)}</option>
                ))}
              </Select>
              <p className="text-sm text-muted-foreground">{t('trustHint')}</p>
            </Field>
          ) : (
            <p className="text-muted-foreground">{t('form.familyTrust')}</p>
          )}
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 font-bold">{t('form.people')}</legend>
            {people.length === 0 && <p className="text-muted-foreground">{t('form.noPeople')}</p>}
            <div className="flex flex-wrap gap-x-5">
              {people.map((p) => (
                <label key={p.id} className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" checked={linked.has(p.id)} onChange={() => toggle(p.id)} className="size-5 accent-[var(--primary)]" />
                  {p.name}
                </label>
              ))}
            </div>
          </fieldset>
          {isSubject && (
            <label className="flex min-h-11 items-center gap-3 font-bold">
              <input id="m-hidden" type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} className="size-6 accent-[var(--primary)]" />
              {t('form.hidden')}
            </label>
          )}
          <Button type="submit" className="self-start" disabled={busy}>
            {busy ? t('manage:saving') : t('form.save')}
          </Button>
        </Section>
      </form>
      {!isNew && (
        <div className="flex flex-wrap items-center gap-2">
          {confirmDelete ? (
            <>
              <span>{t('form.deleteConfirm')}</span>
              <Button variant="destructive" onClick={() => void remove()}>{t('manage:delete')}</Button>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>{t('manage:cancel')}</Button>
            </>
          ) : (
            <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
              <Trash2 aria-hidden />
              {t('form.delete')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  )
}
