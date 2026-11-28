import { useTranslation } from 'react-i18next'
import { FileText, Menu, NotebookPen } from 'lucide-react'
import { AppShell, type NavItem } from '@/features/shell/AppShell'
import { SectionPage } from '@/features/shell/SectionPage'
import { useCircle } from '@/features/circles/circleContext'
import { areaPath } from '@/features/circles/routing'

export function DoctorLayout() {
  const { circle_id } = useCircle()
  const base = areaPath(circle_id, 'doctor')
  const nav: NavItem[] = [
    { to: base, labelKey: 'doctor:nav.reports', icon: FileText, end: true },
    { to: `${base}/notes`, labelKey: 'doctor:nav.notes', icon: NotebookPen },
    { to: `${base}/more`, labelKey: 'doctor:nav.more', icon: Menu, phoneHeader: true },
  ]
  return <AppShell areaNameKey="doctor:areaName" nav={nav} testId="area-doctor" />
}

export function DoctorReports() {
  const { t } = useTranslation('doctor')
  const circle = useCircle()
  return (
    <SectionPage
      title={t('reports.title', { name: circle.subject_name })}
      icon={FileText}
      emptyTitle={t('reports.emptyTitle')}
      emptyBody={t('reports.emptyBody')}
    />
  )
}
export function DoctorNotes() {
  const { t } = useTranslation('doctor')
  return <SectionPage title={t('nav.notes')} icon={NotebookPen} emptyTitle={t('notes.emptyTitle')} emptyBody={t('notes.emptyBody')} />
}
