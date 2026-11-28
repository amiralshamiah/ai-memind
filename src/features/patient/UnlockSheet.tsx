import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { supabase } from '@/lib/supabase'
import { errorCode } from '@/lib/functions'

/** PIN entry to leave patient mode. Calm wording, no red (§11). */
export function UnlockSheet({ circleId, onUnlocked, onCancel }: { circleId: string; onUnlocked: () => void; onCancel: () => void }) {
  const { t } = useTranslation('manage')
  const [pin, setPin] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { data, error } = await supabase.rpc('verify_patient_pin', { p_circle_id: circleId, p_pin: pin })
    setBusy(false)
    setPin('')
    if (error) return setMessage(t(`errors.${errorCode(error)}`, { defaultValue: t('errors.generic') }))
    if (data === true) return onUnlocked()
    setMessage(t('patientLock.wrong'))
  }

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-foreground/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="unlock-title">
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4 rounded-card bg-card p-6 shadow-xl" noValidate>
        <h2 id="unlock-title" className="text-2xl font-extrabold">{t('patientLock.title')}</h2>
        <p>{t('patientLock.body')}</p>
        <Label htmlFor="unlock-pin" className="sr-only">{t('patientLock.pin')}</Label>
        <Input
          id="unlock-pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          className="text-center text-3xl tracking-[0.5em]"
        />
        {message && <p role="alert" className="font-bold">{message}</p>}
        <Button type="submit" size="lg" disabled={busy || pin.length < 4}>{t('patientLock.submit')}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>{t('cancel')}</Button>
      </form>
    </div>
  )
}
