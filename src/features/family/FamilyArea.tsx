import { BookHeart, CalendarDays, Home, Menu, MessageCircleQuestion, Pill, ScrollText } from 'lucide-react'
import { AppShell, type NavItem } from '@/features/shell/AppShell'
import { canManage, useCircle } from '@/features/circles/circleContext'
import { areaPath } from '@/features/circles/routing'

export function FamilyLayout() {
  const circle = useCircle()
  const { circle_id } = circle
  const base = areaPath(circle_id, 'family')
  const nav: NavItem[] = [
    { to: base, labelKey: 'family:nav.overview', icon: Home, end: true },
    { to: `${base}/protocol`, labelKey: 'family:nav.protocol', icon: ScrollText },
    { to: `${base}/twin`, labelKey: 'family:nav.ask', icon: MessageCircleQuestion },
    { to: `${base}/appointments`, labelKey: 'family:nav.appointments', icon: CalendarDays },
    { to: `${base}/memories`, labelKey: 'family:nav.memories', icon: BookHeart },
    { to: `${base}/medications`, labelKey: 'family:nav.medications', icon: Pill, phoneHeader: true },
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


export { FamilyOverview, AppointmentsPage as FamilyAppointments, MedicationsPage as FamilyMedications } from './FamilyPages'
