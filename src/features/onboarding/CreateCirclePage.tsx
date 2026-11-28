import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { supabase } from '@/lib/supabase'
import { errorCode } from '@/lib/functions'
import { areaPath } from '@/features/circles/routing'
import { ErrorText, PageHeader, Section } from '@/features/manage/PageHeader'

export function CreateCirclePage() {
  const { t } = useTranslation('manage')
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [nickname, setNickname] = useState('')
  const [year, setYear] = useState('')
  const [core, setCore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const birthYear = year ? Number(year) : null
    if (!name.trim()) return setError(t('circleForm.invalidName'))
    if (birthYear !== null && (!Number.isInteger(birthYear) || birthYear < 1900 || birthYear > new Date().getFullYear()))
      return setError(t('circleForm.invalidYear'))
    if (!core) return setError(t('onboarding.coreRequired'))
    setBusy(true)
    setError(null)
    const { data, error: rpcError } = await supabase.rpc('create_circle', {
      p_subject_name: name.trim(),
      p_nickname: nickname.trim() || null,
      p_birth_year: birthYear,
      p_core_storage: true,
    })
    setBusy(false)
    if (rpcError) return setError(t(`errors.${errorCode(rpcError)}`, { defaultValue: t('errors.generic') }))
    navigate(areaPath(data as string, 'subject'), { replace: true })
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-6 px-4 py-10">
      <PageHeader title={t('onboarding.title')} intro={t('onboarding.intro')} backTo="/" />
      <form onSubmit={submit} noValidate className="flex flex-col gap-6">
        <Section>
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">{t('circleForm.name')}</Label>
            <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="nickname">{t('circleForm.nickname')}</Label>
            <Input id="nickname" value={nickname} onChange={(e) => setNickname(e.target.value)} aria-describedby="nickname-hint" />
            <p id="nickname-hint" className="text-sm text-muted-foreground">{t('circleForm.nicknameHint')}</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="year">{t('circleForm.birthYear')}</Label>
            <Input id="year" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} className="max-w-40" />
          </div>
        </Section>
        <Section title={t('onboarding.coreTitle')}>
          <p>{t('onboarding.coreBody')}</p>
          <label className="flex min-h-12 cursor-pointer items-start gap-3 font-bold">
            <input id="core" type="checkbox" checked={core} onChange={(e) => setCore(e.target.checked)} className="mt-1 size-6 accent-[var(--primary)]" />
            {t('onboarding.coreCheckbox')}
          </label>
          <p className="text-sm text-muted-foreground">{t('onboarding.otherConsents')}</p>
        </Section>
        {error && <ErrorText>{error}</ErrorText>}
        <Button type="submit" size="lg" disabled={busy} className="self-start">
          {busy ? t('saving') : t('onboarding.submit')}
        </Button>
      </form>
    </main>
  )
}
