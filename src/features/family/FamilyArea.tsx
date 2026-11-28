import { useTranslation } from 'react-i18next'
import { BookHeart, CalendarDays, Home, Menu, Pill } from 'lucide-react'
import { AppShell, type NavItem } from '@/features/shell/AppShell'
import { SectionPage } from '@/features/shell/SectionPage'
import { canManage, useCircle } from '@/features/circles/circleContext'
import { areaPath } from '@/features/circles/routing'

export function FamilyLayout() {
  const circle = useCircle()
  const { circle_id } = circle
  const base = areaPath(circle_id, 'family')
  const nav: NavItem[] = [
    { to: base, labelKey: 'family:nav.overview', icon: Home, end: true },
    { to: `${base}/memories`, labelKey: 'family:nav.memories', icon: BookHeart },
    { to: `${base}/appointments`, labelKey: 'family:nav.appointments', icon: CalendarDays },
    { to: `${base}/medications`, labelKey: 'family:nav.medications', icon: Pill },
    { to: `${base}/more`, labelKey: 'family:nav.more', icon: Menu, phoneHeader: true },
  ]
  return (
    <AppShell
      areaNameKey="family:areaName"
      nav={nav}
      testId="area-family"
      lockedLinks={{ consentsTo: `${base}/more/consents`, dataTo: canManage(circle) ? `${base}/more/data` : undefined }}
    />
  )
}

export function FamilyOverview() {
  const { t } = useTranslation('family')
  const circle = useCircle()
  return (
    <SectionPage
      title={t('overview.title', { name: circle.subject_name })}
      icon={Home}
      emptyTitle={t('overview.emptyTitle')}
      emptyBody={t('overview.emptyBody')}
    />
  )
}
export function FamilyMemories() {
  const { t } = useTranslation('family')
  return <SectionPage title={t('nav.memories')} icon={BookHeart} emptyTitle={t('memories.emptyTitle')} emptyBody={t('memories.emptyBody')} />
}
export function FamilyAppointments() {
  const { t } = useTranslation('family')
  return <SectionPage title={t('nav.appointments')} icon={CalendarDays} emptyTitle={t('appointments.emptyTitle')} emptyBody={t('appointments.emptyBody')} />
}
export function FamilyMedications() {
  const { t } = useTranslation('family')
  return <SectionPage title={t('nav.medications')} icon={Pill} emptyTitle={t('medications.emptyTitle')} emptyBody={t('medications.emptyBody')} />
}
