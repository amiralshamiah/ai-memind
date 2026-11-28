import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { BookHeart, Home, Settings, ShieldCheck, Smartphone, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AppShell, type NavItem } from '@/features/shell/AppShell'
import { SectionPage } from '@/features/shell/SectionPage'
import { useCircle } from '@/features/circles/circleContext'
import { areaPath } from '@/features/circles/routing'

export function SubjectLayout() {
  const { circle_id } = useCircle()
  const base = areaPath(circle_id, 'subject')
  const nav: NavItem[] = [
    { to: base, labelKey: 'subject:nav.overview', icon: Home, end: true },
    { to: `${base}/memories`, labelKey: 'subject:nav.memories', icon: BookHeart },
    { to: `${base}/people`, labelKey: 'subject:nav.people', icon: Users },
    { to: `${base}/consents`, labelKey: 'subject:nav.consents', icon: ShieldCheck },
    { to: `${base}/settings`, labelKey: 'subject:nav.settings', icon: Settings, phoneHeader: true },
  ]
  return (
    <AppShell
      areaNameKey="subject:areaName"
      nav={nav}
      testId="area-subject"
      lockedLinks={{ consentsTo: `${base}/consents`, dataTo: `${base}/settings/data` }}
    />
  )
}

export function SubjectOverview() {
  const { t } = useTranslation(['subject', 'circles', 'manage'])
  const circle = useCircle()
  return (
    <SectionPage
      title={t('subject:overview.title', { name: circle.nickname ?? circle.subject_name })}
      intro={t('subject:overview.body')}
      icon={BookHeart}
      emptyTitle={t('subject:overview.emptyTitle')}
      emptyBody={t('subject:overview.emptyBody')}
    >
      {circle.has_patient_pin ? (
        <Button asChild variant="outline" size="lg" className="self-start">
          <Link to={areaPath(circle.circle_id, 'patient')}>
            <Smartphone aria-hidden />
            {t('circles:patientMode')}
          </Link>
        </Button>
      ) : (
        <div className="flex flex-col items-start gap-2 rounded-card border bg-card p-5">
          <p>{t('manage:patientLock.needPin_du')}</p>
          <Button asChild variant="outline">
            <Link to={`${areaPath(circle.circle_id, 'subject')}/settings/pin`}>{t('manage:patientLock.setPin')}</Link>
          </Button>
        </div>
      )}
    </SectionPage>
  )
}

export function SubjectMemories() {
  const { t } = useTranslation('subject')
  return <SectionPage title={t('nav.memories')} icon={BookHeart} emptyTitle={t('memories.emptyTitle')} emptyBody={t('memories.emptyBody')} />
}
export function SubjectPeople() {
  const { t } = useTranslation('subject')
  return <SectionPage title={t('nav.people')} icon={Users} emptyTitle={t('people.emptyTitle')} emptyBody={t('people.emptyBody')} />
}
