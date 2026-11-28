import { useState } from 'react'
import { useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useAuth } from './authContext'

/** Shown when the server answers reauth_required (§9.1): sends a fresh magic link back to this page. */
export function ReauthPanel() {
  const { t } = useTranslation('manage')
  const { session } = useAuth()
  const location = useLocation()
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const email = session?.user.email ?? ''

  async function send() {
    setState('sending')
    const next = encodeURIComponent(location.pathname)
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/auth/callback?next=${next}` },
    })
    setState(error ? 'error' : 'sent')
  }

  return (
    <div role="alert" className="flex flex-col gap-3 rounded-card border-2 border-primary bg-secondary p-5">
      <p className="flex items-center gap-2 text-lg font-extrabold">
        <ShieldCheck className="size-6 text-primary" aria-hidden />
        {t('reauth.title')}
      </p>
      <p>{t('reauth.body', { email })}</p>
      {state === 'sent' ? (
        <p className="font-bold text-primary">{t('reauth.sent')}</p>
      ) : (
        <Button className="self-start" onClick={() => void send()} disabled={state === 'sending'}>
          {t('reauth.send')}
        </Button>
      )}
      {state === 'error' && <p className="text-destructive">{t('errors.generic')}</p>}
    </div>
  )
}
