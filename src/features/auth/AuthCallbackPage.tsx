import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { FullPageLoading, FullPageMessage } from '@/features/shell/FullPageState'
import { useAuth } from './authContext'

// supabase-js exchanges the ?code= (PKCE) automatically (detectSessionInUrl).
// We only wait for the session, or show a calm error if the link was invalid.
export function AuthCallbackPage() {
  const { t } = useTranslation('auth')
  const { session, loading } = useAuth()
  const [timedOut, setTimedOut] = useState(false)
  const params = new URLSearchParams(window.location.search)
  const hasError = params.has('error') || params.has('error_description')

  useEffect(() => {
    const id = window.setTimeout(() => setTimedOut(true), 8000)
    return () => window.clearTimeout(id)
  }, [])

  const next = params.get('next')
  // only same-app paths, never another origin
  const target = next && next.startsWith('/') && !next.startsWith('//') ? next : '/'
  if (session) return <Navigate to={target} replace />
  if (hasError || (timedOut && !loading)) {
    return (
      <FullPageMessage title={t('callbackFailedTitle')} body={t('callbackFailedBody')}>
        <Button asChild size="lg">
          <Link to="/login">{t('toLogin')}</Link>
        </Button>
      </FullPageMessage>
    )
  }
  return <FullPageLoading label={t('signingIn')} />
}
