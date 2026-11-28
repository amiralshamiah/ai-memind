import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { MailOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { errorCode } from '@/lib/functions'
import { useAuth } from '@/features/auth/authContext'
import { areaPath, defaultAreaFor } from '@/features/circles/routing'
import type { CircleRole } from '@/features/circles/types'
import { FullPageLoading, FullPageMessage } from '@/features/shell/FullPageState'
import { ErrorText } from '@/features/manage/PageHeader'

interface Preview {
  role: 'family' | 'doctor'
  subject_first_name: string
  status: 'open' | 'used' | 'expired'
}

/** Token page: shows only role and first name before login (§9.3). */
export function InvitePage() {
  const { t } = useTranslation(['manage', 'common'])
  const { token = '' } = useParams()
  const { session, loading: authLoading } = useAuth()
  const navigate = useNavigate()
  const [preview, setPreview] = useState<Preview | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void supabase.rpc('invite_preview', { p_token: token }).then(({ data }) => setPreview(((data as Preview[] | null) ?? [])[0] ?? null))
  }, [token])

  if (preview === undefined || authLoading) return <FullPageLoading />
  if (preview === null) return <FullPageMessage title={t('invite.notFoundTitle')} body={t('errors.invite_not_found')} />
  if (preview.status !== 'open')
    return (
      <FullPageMessage
        title={preview.status === 'used' ? t('invite.usedTitle') : t('invite.expiredTitle')}
        body={t(preview.status === 'used' ? 'errors.invite_used' : 'errors.invite_expired')}
      >
        <Button asChild size="lg">
          <Link to="/">{t('common:errors.backHome')}</Link>
        </Button>
      </FullPageMessage>
    )

  async function accept() {
    setBusy(true)
    setError(null)
    const { data, error: rpcError } = await supabase.rpc('accept_invite', { p_token: token })
    setBusy(false)
    if (rpcError) return setError(t(`errors.${errorCode(rpcError)}`, { defaultValue: t('errors.generic') }))
    const row = (data as { circle_id: string; role: CircleRole }[])[0]
    if (row) navigate(areaPath(row.circle_id, defaultAreaFor(row.role)), { replace: true })
  }

  return (
    <FullPageMessage
      icon={<MailOpen className="size-10 text-primary" aria-hidden />}
      title={t('invite.title')}
      body={t(`invite.body_${preview.role}`, { name: preview.subject_first_name })}
    >
      {session ? (
        <Button size="lg" onClick={() => void accept()} disabled={busy}>
          {busy ? t('invite.accepting') : t('invite.accept')}
        </Button>
      ) : (
        <>
          <p className="text-muted-foreground">{t('invite.loginFirst')}</p>
          <Button asChild size="lg">
            <Link to="/login" state={{ from: `/einladung/${token}` }}>
              {t('invite.login')}
            </Link>
          </Button>
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </FullPageMessage>
  )
}
