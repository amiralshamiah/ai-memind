import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Camera, Copy, Link2, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { errorCode } from '@/lib/functions'
import { useCircle } from '@/features/circles/circleContext'
import { ErrorText, PageHeader, Section } from '@/features/manage/PageHeader'
import { formatDate } from '@/features/manage/format'
import { Avatar } from './Avatar'
import { preparePhoto, usePhotoUrls } from './photo'
import { PERSON_COLUMNS, RELATION_GROUPS, type Person, type RelationGroup } from './types'

export function PersonPage({ base }: { base: string }) {
  const { t } = useTranslation(['people', 'manage'])
  const circle = useCircle()
  const navigate = useNavigate()
  const { personId } = useParams()
  const isNew = !personId
  const [person, setPerson] = useState<Person | null>(null)
  const [name, setName] = useState('')
  const [group, setGroup] = useState<RelationGroup>('family')
  const [relation, setRelation] = useState('')
  const [deceased, setDeceased] = useState(false)
  const [minor, setMinor] = useState(false)
  const [notes, setNotes] = useState('')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const urls = usePhotoUrls([person?.photo_path])

  const load = useCallback(async () => {
    if (!personId) return
    const { data } = await supabase.from('close_people').select(PERSON_COLUMNS).eq('id', personId).maybeSingle()
    const p = data as Person | null
    setPerson(p)
    if (p) {
      setName(p.name)
      setGroup(p.relation_group)
      setRelation(p.relation ?? '')
      setDeceased(p.life_status === 'deceased')
      setMinor(p.is_minor)
      setNotes(p.notes ?? '')
    }
  }, [personId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])

  const fail = (e: unknown) => setError(t(`manage:errors.${errorCode(e)}`, { defaultValue: t('manage:errors.generic') }))

  async function pickPhoto(file: File | undefined) {
    if (!file) return
    try {
      const blob = await preparePhoto(file)
      setPhoto(blob)
      setPreview(URL.createObjectURL(blob))
    } catch {
      setError(t('manage:errors.generic'))
    }
  }

  async function uploadPhoto(id: string) {
    if (!photo) return
    const path = `${circle.circle_id}/people/${id}/${crypto.randomUUID()}.jpg`
    const up = await supabase.storage.from('photos').upload(path, photo, { contentType: 'image/jpeg' })
    if (up.error) throw up.error
    const { error: upErr } = await supabase.from('close_people').update({ photo_path: path }).eq('id', id)
    if (upErr) {
      await supabase.storage.from('photos').remove([path])
      throw upErr
    }
    if (person?.photo_path) await supabase.storage.from('photos').remove([person.photo_path])
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError(t('form.invalidName'))
    setBusy(true)
    setError(null)
    const fields = {
      name: name.trim(),
      relation: relation.trim() || null,
      relation_group: group,
      life_status: deceased ? 'deceased' : 'living',
      is_minor: !deceased && minor,
      notes: notes.trim() || null,
    }
    try {
      let id = personId
      if (isNew) {
        id = crypto.randomUUID()
        const { error: insErr } = await supabase.from('close_people').insert({ id, circle_id: circle.circle_id, ...fields })
        if (insErr) throw insErr
      } else {
        const { error: upErr } = await supabase.from('close_people').update(fields).eq('id', id!)
        if (upErr) throw upErr
      }
      await uploadPhoto(id!)
      navigate(`${base}/${id}`, { replace: true })
      setPhoto(null)
      setPreview(null)
      await load()
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  async function removePhoto() {
    if (!person?.photo_path) return
    await supabase.from('close_people').update({ photo_path: null }).eq('id', person.id)
    await supabase.storage.from('photos').remove([person.photo_path])
    await load()
  }

  async function removePerson() {
    if (!person) return
    const folder = `${circle.circle_id}/people/${person.id}`
    const { data: files } = await supabase.storage.from('photos').list(folder)
    if (files?.length) await supabase.storage.from('photos').remove(files.map((f) => `${folder}/${f.name}`))
    const { error: delErr } = await supabase.from('close_people').delete().eq('id', person.id)
    if (delErr) return fail(delErr)
    navigate(base, { replace: true })
  }

  async function createLink() {
    if (!person) return
    setCopied(false)
    const { data, error: rpcErr } = await supabase.rpc('create_person_consent_link', { p_person_id: person.id })
    if (rpcErr) return fail(rpcErr)
    setLink(`${window.location.origin}/zustimmung/${data as string}`)
  }

  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  if (!isNew && !person) return null
  const declined = person?.consent_status === 'declined'
  const photoUrl = preview ?? (person?.photo_path ? urls[person.photo_path] : undefined)
  const editable = !circle.locked

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={isNew ? t('form.titleNew') : person!.name} backTo={base} />
      {error && <ErrorText>{error}</ErrorText>}

      <form onSubmit={save} className="flex flex-col gap-6" noValidate>
        <Section>
          <div className="flex flex-wrap items-center gap-5">
            <Avatar name={name || '?'} url={photoUrl} className="size-28 text-3xl" />
            <div className="flex flex-col gap-2">
              <span className="font-bold">{t('form.photo')}</span>
              {declined ? (
                <p className="max-w-xs text-sm text-muted-foreground">{t('form.photoDeclined')}</p>
              ) : (
                editable && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
                      <Camera aria-hidden />
                      {photoUrl ? t('form.photoChange') : t('form.photoAdd')}
                    </Button>
                    {person?.photo_path && !preview && (
                      <Button type="button" variant="ghost" onClick={() => void removePhoto()}>
                        {t('form.photoRemove')}
                      </Button>
                    )}
                  </div>
                )
              )}
              <input
                ref={fileRef}
                id="photo"
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label={t('form.photoAdd')}
                onChange={(e) => void pickPhoto(e.target.files?.[0])}
              />
              {!declined && <p className="max-w-xs text-sm text-muted-foreground">{t('form.photoHint')}</p>}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="name">{t('form.name')}</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} disabled={!editable} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="group">{t('form.group')}</Label>
              <Select id="group" value={group} onChange={(e) => setGroup(e.target.value as RelationGroup)} disabled={!editable}>
                {RELATION_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {t(`groups.${g}`)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="relation">{t('form.relation')}</Label>
              <Input id="relation" list="relation-suggestions" value={relation} placeholder={t('form.relationPlaceholder')} onChange={(e) => setRelation(e.target.value)} disabled={!editable} />
              <datalist id="relation-suggestions">
                {(t(`suggestions.${group}`, { returnObjects: true }) as string[]).map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          </div>
          <fieldset className="flex flex-col gap-1" disabled={!editable}>
            <legend className="mb-1 font-bold">{t('form.life')}</legend>
            {[false, true].map((d) => (
              <label key={String(d)} className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="radio" name="life" checked={deceased === d} onChange={() => setDeceased(d)} className="size-6 accent-[var(--primary)]" />
                {d ? t('form.deceased') : t('form.living')}
              </label>
            ))}
            {deceased && <p className="text-sm text-muted-foreground">{t('form.deceasedHint')}</p>}
          </fieldset>
          {!deceased && (
            <label className="flex min-h-11 cursor-pointer items-start gap-3">
              <input id="minor" type="checkbox" checked={minor} onChange={(e) => setMinor(e.target.checked)} disabled={!editable} className="mt-1 size-6 accent-[var(--primary)]" />
              <span>
                <span className="block font-bold">{t('form.minor')}</span>
                <span className="text-sm text-muted-foreground">{t('form.minorHint')}</span>
              </span>
            </label>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="notes">{t('form.notes')}</Label>
            <Textarea id="notes" value={notes} maxLength={1000} placeholder={t('form.notesPlaceholder')} onChange={(e) => setNotes(e.target.value)} disabled={!editable} />
          </div>
          {editable && (
            <Button type="submit" className="self-start" disabled={busy}>
              {busy ? t('manage:saving') : t('form.save')}
            </Button>
          )}
        </Section>
      </form>

      {person && (
        <Section title={t('consent.title')}>
          <div className="flex flex-wrap items-center gap-2" data-testid="consent-status">
            <Badge variant={person.consent_status === 'granted' ? 'default' : person.consent_status === 'declined' ? 'warning' : 'outline'}>
              {t(`status.${person.consent_status}`)}
            </Badge>
            {person.consent_at && person.consent_status !== 'not_required' && (
              <span className="text-muted-foreground">
                {t('consent.decidedAt', { date: formatDate(person.consent_at) })}
                {person.consent_decider_name && ` ${t('consent.decidedBy', { name: person.consent_decider_name })}`}
              </span>
            )}
          </div>
          {person.life_status === 'deceased' ? (
            <p className="text-muted-foreground">{t('consent.notRequired')}</p>
          ) : (
            <>
              <p className="text-muted-foreground">{person.is_minor ? t('consent.explainMinor') : t('consent.explain')}</p>
              {editable && (
                <Button variant="outline" className="self-start" onClick={() => void createLink()}>
                  <Link2 aria-hidden />
                  {person.consent_status === 'pending' && !link ? t('consent.createLink') : t('consent.newLink')}
                </Button>
              )}
              {link && (
                <div className="flex flex-col gap-2 rounded-md bg-secondary p-4">
                  <div className="flex flex-wrap gap-2">
                    <Input readOnly value={link} onFocus={(e) => e.target.select()} aria-label={t('consent.title')} className="min-w-0 flex-1 font-mono text-sm" data-testid="person-consent-link" />
                    <Button variant="outline" onClick={() => void copy()}>
                      <Copy aria-hidden />
                      {copied ? t('manage:copied') : t('manage:copy')}
                    </Button>
                  </div>
                  <p className="text-sm text-muted-foreground">{t('consent.linkHint')}</p>
                </div>
              )}
            </>
          )}
        </Section>
      )}

      {person && editable && (
        <div className="flex flex-wrap items-center gap-2">
          {confirmDelete ? (
            <>
              <span>{t('form.deleteConfirm', { name: person.name })}</span>
              <Button variant="destructive" onClick={() => void removePerson()}>
                {t('manage:delete')}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                {t('manage:cancel')}
              </Button>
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
