import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { KeyRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { supabase } from '@/lib/supabase'
import { errorCode } from '@/lib/functions'
import { register, useCircleCtx } from '@/features/circles/circleContext'
import { ErrorText, PageHeader, Section } from './PageHeader'

export function PinPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('manage')
  const { circle, reload } = useCircleCtx()
  const [pin, setPin] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setDone(false)
    if (!/^\d{4,6}$/.test(pin)) return setError(t('errors.invalid_pin'))
    if (pin !== repeat) return setError(t('pin.mismatch'))
    setError(null)
    const { error: rpcError } = await supabase.rpc('set_patient_pin', { p_circle_id: circle.circle_id, p_pin: pin })
    if (rpcError) return setError(t(`errors.${errorCode(rpcError)}`, { defaultValue: t('errors.generic') }))
    setPin('')
    setRepeat('')
    setDone(true)
    await reload()
  }

  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6)
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('pin.title')} intro={t('pin.intro', { context: register(circle) })} backTo={backTo} />
      <Section>
        <p className="flex items-center gap-2 font-bold">
          <KeyRound className="size-5 text-primary" aria-hidden />
          {circle.has_patient_pin ? t('pin.isSet') : t('pin.notSet')}
        </p>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-2">
            <Label htmlFor="pin">{t('pin.pin')}</Label>
            <Input id="pin" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPin(digits(e.target.value))} className="max-w-48 text-2xl tracking-[0.4em]" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="pin-repeat">{t('pin.repeat')}</Label>
            <Input id="pin-repeat" type="password" inputMode="numeric" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(digits(e.target.value))} className="max-w-48 text-2xl tracking-[0.4em]" />
          </div>
          {error && <ErrorText>{error}</ErrorText>}
          {done && <p className="font-bold text-primary" role="status">{t('saved')}</p>}
          <Button type="submit" className="self-start">
            {t('pin.set')}
          </Button>
        </form>
      </Section>
    </div>
  )
}
