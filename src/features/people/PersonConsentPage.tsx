import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, HeartHandshake } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { supabase } from '@/lib/supabase'
import { callFunction, errorCode } from '@/lib/functions'
import { FullPageLoading, FullPageMessage } from '@/features/shell/FullPageState'
import { Logo } from '@/features/shell/Logo'
import { Section } from '@/features/manage/PageHeader'

interface Preview {
  person_first_name: string
  subject_first_name: string
  relation: string | null
  is_minor: boolean
  has_photo: boolean
  current_status: 'pending' | 'granted' | 'declined'
  status: 'open' | 'expired'
}

/** Public page for a close person (or a minor's parent): plain explanation, two equal choices (§6.2). */
export function PersonConsentPage() {
  const { t } = useTranslation('people')
  const { token = '' } = useParams()
  const [preview, setPreview] = useState<Preview | null | undefined>(undefined)
  const [guardianName, setGuardianName] = useState('')
  const [guardianOk, setGuardianOk] = useState(false)
  const [done, setDone] = useState<'granted' | 'declined' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void supabase
      .rpc('person_consent_preview', { p_token: token })
      .then(({ data }) => setPreview(((data as Preview[] | null) ?? [])[0] ?? null))
  }, [token])

  if (preview === undefined) return <FullPageLoading />
  if (done)
    return (
      <FullPageMessage
        icon={<CheckCircle2 className="size-10 text-primary" aria-hidden />}
        title={done === 'granted' ? t('public.doneGranted') : t('public.doneDeclined')}
        body={t('public.doneBody')}
      />
    )
  if (!preview || preview.status !== 'open') return <FullPageMessage title={t('public.invalidTitle')} body={t('public.invalidBody')} />

  const vars = {
    subject: preview.subject_first_name,
    person: preview.person_first_name,
    relation: preview.relation ?? t('groups.other'),
  }

  async function decide(granted: boolean) {
    if (preview?.is_minor && (guardianName.trim().length < 2 || !guardianOk)) return setError(t('public.guardianRequired'))
    setBusy(true)
    setError(null)
    try {
      await callFunction('person-consent', { token, granted, decider_name: preview?.is_minor ? guardianName.trim() : undefined })
      setDone(granted ? 'granted' : 'declined')
    } catch (err) {
      setError(t(`public.errors.${errorCode(err)}`, { defaultValue: t('public.errors.generic') }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-6 px-4 py-10">
      <div className="flex items-center gap-3">
        <Logo className="size-10" />
        <span className="text-2xl font-extrabold">Memind</span>
      </div>
      <HeartHandshake className="size-10 text-primary" aria-hidden />
      <h1 className="text-3xl font-extrabold text-balance">
        {preview.is_minor ? t('public.titleMinor', vars) : t('public.title', vars)}
      </h1>
      <p className="text-lg">{preview.is_minor ? t('public.introMinor', vars) : t('public.intro', vars)}</p>
      <Section title={t('public.storedTitle')}>
        <p>{preview.has_photo ? t('public.storedPhoto') : t('public.stored')}</p>
      </Section>
      <Section title={t('public.whereTitle')}>
        <p>{t('public.where', vars)}</p>
      </Section>
      <Section title={t('public.decisionTitle')}>
        <p>{t('public.decision', vars)}</p>
        {preview.current_status !== 'pending' && (
          <p className="font-bold">{t('public.current', { status: t(`status.${preview.current_status}`) })}</p>
        )}
      </Section>
      {preview.is_minor && (
        <Section>
          <div className="flex flex-col gap-2">
            <Label htmlFor="guardian-name">{t('public.guardianName')}</Label>
            <Input id="guardian-name" autoComplete="name" value={guardianName} onChange={(e) => setGuardianName(e.target.value)} />
          </div>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 font-bold">
            <input id="guardian-ok" type="checkbox" checked={guardianOk} onChange={(e) => setGuardianOk(e.target.checked)} className="mt-1 size-6 accent-[var(--primary)]" />
            {t('public.guardianConfirm', vars)}
          </label>
        </Section>
      )}
      {error && (
        <p role="alert" className="font-semibold text-destructive">
          {error}
        </p>
      )}
      {/* Two equal choices: declining is as easy as agreeing. */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Button size="lg" variant="outline" disabled={busy} onClick={() => void decide(true)}>
          {t('public.agree')}
        </Button>
        <Button size="lg" variant="outline" disabled={busy} onClick={() => void decide(false)}>
          {t('public.decline')}
        </Button>
      </div>
    </main>
  )
}
