import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { FullPageMessage } from './FullPageState'

export function NoAccessPage() {
  const { t } = useTranslation()
  return (
    <FullPageMessage title={t('errors.noAccessTitle')} body={t('errors.noAccessBody')}>
      <Button asChild size="lg">
        <Link to="/">{t('errors.backHome')}</Link>
      </Button>
    </FullPageMessage>
  )
}

export function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <FullPageMessage title={t('errors.notFoundTitle')} body={t('errors.notFoundBody')}>
      <Button asChild size="lg">
        <Link to="/">{t('errors.backHome')}</Link>
      </Button>
    </FullPageMessage>
  )
}
