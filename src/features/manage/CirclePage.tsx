import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { supabase } from '@/lib/supabase'
import { useCircleCtx } from '@/features/circles/circleContext'
import { ErrorText, PageHeader, Section } from './PageHeader'

export function CirclePage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('manage')
  const { circle, reload } = useCircleCtx()
  const [name, setName] = useState(circle.subject_name)
  const [nickname, setNickname] = useState(circle.nickname ?? '')
  const [year, setYear] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    void supabase
      .from('circles')
      .select('birth_year')
      .eq('id', circle.circle_id)
      .single()
      .then(({ data }) => setYear(data?.birth_year ? String(data.birth_year) : ''))
  }, [circle.circle_id])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSaved(false)
    const birthYear = year ? Number(year) : null
    if (!name.trim()) return setError(t('circleForm.invalidName'))
    if (birthYear !== null && (birthYear < 1900 || birthYear > new Date().getFullYear())) return setError(t('circleForm.invalidYear'))
    setError(null)
    const { error: upError } = await supabase
      .from('circles')
      .update({ subject_name: name.trim(), nickname: nickname.trim() || null, birth_year: birthYear })
      .eq('id', circle.circle_id)
    if (upError) return setError(t('errors.generic'))
    setSaved(true)
    await reload()
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('circleForm.title')} backTo={backTo} />
      <Section>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">{t('circleForm.name')}</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="nickname">{t('circleForm.nickname')}</Label>
            <Input id="nickname" value={nickname} onChange={(e) => setNickname(e.target.value)} />
            <p className="text-sm text-muted-foreground">{t('circleForm.nicknameHint')}</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="year">{t('circleForm.birthYear')}</Label>
            <Input id="year" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} className="max-w-40" />
          </div>
          {error && <ErrorText>{error}</ErrorText>}
          {saved && <p className="font-bold text-primary" role="status">{t('saved')}</p>}
          <Button type="submit" className="self-start">
            {t('save')}
          </Button>
        </form>
      </Section>
    </div>
  )
}
