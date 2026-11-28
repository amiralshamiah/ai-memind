import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Lock } from 'lucide-react'
import { useCircle } from '@/features/circles/circleContext'

export function LockedBanner({ consentsTo, dataTo }: { consentsTo?: string; dataTo?: string }) {
  const { t } = useTranslation('manage')
  const circle = useCircle()
  if (!circle.locked) return null
  return (
    <div role="status" className="mb-6 flex flex-col gap-2 rounded-card border-2 border-warning bg-card p-5" data-testid="locked-banner">
      <p className="flex items-center gap-2 text-lg font-extrabold text-warning">
        <Lock className="size-5" aria-hidden />
        {t('locked.title')}
      </p>
      <p>{t('locked.body')}</p>
      <div className="flex flex-wrap gap-4 font-bold">
        {consentsTo && <Link to={consentsTo} className="text-primary underline-offset-4 hover:underline">{t('locked.toConsents')}</Link>}
        {dataTo && <Link to={dataTo} className="text-primary underline-offset-4 hover:underline">{t('locked.toData')}</Link>}
      </div>
    </div>
  )
}
