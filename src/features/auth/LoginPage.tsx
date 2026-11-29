import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { isSupabaseConfigured, supabase } from '@/lib/supabase'
import { useAuth } from './authContext'
import { isValidEmail } from './email'
import { Logo } from '@/features/shell/Logo'
import { DualBrain } from '@/features/voice/DualBrain'

type Status = 'idle' | 'sending' | 'sent' | 'error'

export function LoginPage() {
  const { t } = useTranslation(['auth', 'common'])
  const { session } = useAuth()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from
  const next = from && from.startsWith('/') && !from.startsWith('//') ? from : null
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [checking, setChecking] = useState(false)
  const [codeError, setCodeError] = useState<string | null>(null)
  const navigate = useNavigate()

  if (session) return <Navigate to={next ?? '/'} replace />

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!isValidEmail(email)) {
      setError(t('auth:invalidEmail'))
      return
    }
    setError(null)
    setStatus('sending')
    const { error: otpError } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ''}`,
      },
    })
    if (otpError) {
      setStatus('error')
      setError(t('auth:sendFailed'))
      return
    }
    setStatus('sent')
  }

  // The 6-digit code from the same e-mail: works on any device, also where the link cannot open the app.
  async function onCode(e: FormEvent) {
    e.preventDefault()
    const token = code.replace(/\D/g, '')
    if (token.length !== 6) return setCodeError(t('auth:codeInvalid'))
    setChecking(true)
    setCodeError(null)
    const { error: verifyError } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: 'email' })
    setChecking(false)
    if (verifyError) return setCodeError(t('auth:codeInvalid'))
    navigate(next ?? '/', { replace: true })
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10">
      <div className="flex items-center gap-3">
        <Logo className="size-12" />
        <span className="text-3xl font-extrabold tracking-tight">{t('common:appName')}</span>
      </div>

      <DualBrain state="idle" className="-my-2" />

      {!isSupabaseConfigured && (
        <p role="alert" className="rounded-md border-2 border-warning p-4 text-warning">
          {t('common:errors.notConfigured')}
        </p>
      )}

      <Card>
        {status === 'sent' ? (
          <CardHeader>
            <Mail className="size-10 text-primary" aria-hidden />
            <CardTitle>{t('auth:sentTitle')}</CardTitle>
            <CardDescription>{t('auth:sentBody', { email: email.trim() })}</CardDescription>
            <form onSubmit={onCode} noValidate className="mt-2 flex flex-col gap-3">
              <Label htmlFor="code">{t('auth:codeLabel')}</Label>
              <Input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                className="text-2xl tracking-[0.4em]"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                aria-invalid={codeError ? true : undefined}
                aria-describedby={codeError ? 'code-error' : undefined}
              />
              {codeError && (
                <p id="code-error" role="alert" className="font-semibold text-destructive">
                  {codeError}
                </p>
              )}
              <Button type="submit" size="lg" disabled={checking || code.replace(/\D/g, '').length !== 6}>
                {checking ? t('auth:codeChecking') : t('auth:codeSubmit')}
              </Button>
            </form>
            <Button variant="link" className="self-start px-0" onClick={() => setStatus('idle')}>
              {t('auth:useOtherEmail')}
            </Button>
          </CardHeader>
        ) : (
          <>
            <CardHeader>
              <CardTitle className="text-2xl">{t('auth:title')}</CardTitle>
              <CardDescription>{t('auth:subtitle')}</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="email">{t('auth:emailLabel')}</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    placeholder={t('auth:emailPlaceholder')}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? 'email-error' : undefined}
                  />
                  {error && (
                    <p id="email-error" role="alert" className="font-semibold text-destructive">
                      {error}
                    </p>
                  )}
                </div>
                <Button type="submit" size="lg" disabled={status === 'sending'}>
                  {status === 'sending' ? t('auth:sending') : t('auth:submit')}
                </Button>
              </form>
            </CardContent>
          </>
        )}
      </Card>

      <p className="text-sm text-muted-foreground">{t('common:intendedPurpose')}</p>
      <Link to="/datenschutz" className="self-start text-sm font-bold text-primary underline-offset-4 hover:underline">
        {t('common:privacy')}
      </Link>
    </main>
  )
}
