import { FileText, Menu, NotebookPen } from 'lucide-react'
import { AppShell, type NavItem } from '@/features/shell/AppShell'
import { useCircle } from '@/features/circles/circleContext'
import { areaPath } from '@/features/circles/routing'
import { NotesPage, ReportPage, ReportsPage } from '@/features/reports/ReportsPages'

// Doctor area (§3): reports, notes and the guardianship confirmation step. No memory content anywhere.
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
  const base = areaPath(useCircle().circle_id, 'doctor')
  return <ReportsPage base={`${base}/reports`} moreBase={`${base}/more`} />
}

export function DoctorReport() {
  return <ReportPage backTo={areaPath(useCircle().circle_id, 'doctor')} />
}

export function DoctorNotes() {
  return <NotesPage reportsBase={`${areaPath(useCircle().circle_id, 'doctor')}/reports`} />
}
