import { Link, Navigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FullPageLoading, FullPageMessage } from '@/features/shell/FullPageState'
import { useAuth } from '@/features/auth/authContext'
import { areaPath, defaultAreaFor, homeDestination } from './routing'
import { useMyCircles } from './useMyCircles'
import { roleLabelKey } from './roleLabel'

export function HomePage() {
  const { t } = useTranslation(['circles', 'common', 'manage'])
  const { signOut } = useAuth()
  const { circles, loading, error, reload } = useMyCircles()

  if (loading) return <FullPageLoading />
  if (error) {
    return (
      <FullPageMessage title={t('common:errors.generic')} body={t('circles:loadFailed')}>
        <Button size="lg" onClick={() => void reload()}>
          {t('circles:retry')}
        </Button>
      </FullPageMessage>
    )
  }

  const dest = homeDestination(circles)
  if (dest.kind === 'redirect') return <Navigate to={dest.to} replace />
  if (dest.kind === 'empty') {
    return (
      <FullPageMessage icon={<Users className="size-10 text-primary" aria-hidden />} title={t('circles:emptyTitle')} body={t('manage:home.invited')}>
        <Button asChild size="lg">
          <Link to="/neu">{t('manage:home.create')}</Link>
        </Button>
        <Button variant="ghost" onClick={() => void signOut()}>
          {t('common:signOut')}
        </Button>
      </FullPageMessage>
    )
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-6 px-4 py-10">
      <header>
        <h1 className="text-3xl font-extrabold">{t('circles:pickTitle')}</h1>
        <p className="text-muted-foreground">{t('circles:pickSubtitle')}</p>
      </header>
      <ul className="flex flex-col gap-4">
        {circles.map((c) => (
          <li key={c.circle_id}>
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-4">
                <div>
                  <CardTitle>{t('circles:circleOf', { name: c.subject_name })}</CardTitle>
                  <CardDescription>{t(roleLabelKey(c))}</CardDescription>
                </div>
                <Button asChild>
                  <Link to={areaPath(c.circle_id, defaultAreaFor(c.role))}>{t('circles:openArea')}</Link>
                </Button>
              </CardHeader>
            </Card>
          </li>
        ))}
      </ul>
      <Button variant="ghost" className="self-start" onClick={() => void signOut()}>
        {t('common:signOut')}
      </Button>
    </main>
  )
}
