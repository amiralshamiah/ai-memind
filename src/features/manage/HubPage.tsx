import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Bell, Bot, Compass, FileText, Mail, Mic, Scroll, ScrollText, CalendarDays, ChevronRight, Database, HeartHandshake, Pill, Smartphone, FileClock, KeyRound, Lock, ShieldAlert, ShieldCheck, UserCog, Users, type LucideIcon } from 'lucide-react'
import { canManage, register, useCircle } from '@/features/circles/circleContext'
import { PageHeader } from './PageHeader'

interface Item {
  to: string
  icon: LucideIcon
  key: string
}

/** Settings hub for the subject ("Einstellungen") and the family/doctor areas ("Mehr"). */
export function HubPage({ base }: { base: string }) {
  const { t } = useTranslation('manage')
  const circle = useCircle()
  const manager = canManage(circle)
  const items: Item[] = []
  if (circle.role === 'subject') items.push({ to: `${base}/circle`, icon: UserCog, key: 'circle' })
  if (circle.role === 'family') items.push({ to: `${base}/people`, icon: HeartHandshake, key: 'people' })
  if (circle.role !== 'doctor') items.push({ to: `${base}/members`, icon: Users, key: 'members' })
  if (circle.role !== 'subject') {
    if (circle.role === 'family') items.push({ to: `${base}/consents`, icon: ShieldCheck, key: 'consents' })
  }
  items.push({ to: `${base}/guardian`, icon: UserCog, key: 'guardian' })
  if (circle.role === 'subject' || (circle.is_guardian && circle.guardianship_active)) items.push({ to: `${base}/pin`, icon: KeyRound, key: 'pin' })
  if (circle.role !== 'doctor') items.push({ to: `${base}/patient`, icon: Smartphone, key: 'patient' })
  if (circle.role === 'subject') {
    items.push({ to: `${base}/appointments`, icon: CalendarDays, key: 'appointments' })
    items.push({ to: `${base}/medications`, icon: Pill, key: 'medications' })
  }
  if (circle.role !== 'doctor') items.push({ to: `${base}/notifications`, icon: Bell, key: 'notifications' })
  items.push({ to: `${base}/topics`, icon: ShieldAlert, key: 'topics' })
  if (circle.role === 'subject') items.push({ to: base.replace(/\/settings$/, '/constitution'), icon: Compass, key: 'constitution' })
  if (circle.role === 'family') items.push({ to: `${base}/constitution`, icon: Compass, key: 'constitution' })
  if (circle.role === 'subject' || (circle.is_guardian && circle.guardianship_active)) items.push({ to: `${base}/voice`, icon: Mic, key: 'voice' })
  if (circle.role === 'subject') items.push({ to: `${base}/twin`, icon: Bot, key: 'twin' })
  if (circle.role === 'subject') items.push({ to: `${base}/protocol`, icon: ScrollText, key: 'protocol' })
  if (circle.role !== 'doctor') items.push({ to: `${base}/reports`, icon: FileText, key: 'reports' })
  if (circle.role === 'subject' || (circle.role === 'family' && circle.is_guardian)) items.push({ to: `${base}/legacy`, icon: Scroll, key: 'legacy' })
  if (circle.role === 'family') items.push({ to: `${base}/messages`, icon: Mail, key: 'messages' })
  items.push({ to: `${base}/audit`, icon: FileClock, key: 'audit' })
  if (manager) items.push({ to: `${base}/data`, icon: Database, key: 'data' })
  items.push({ to: '/datenschutz', icon: Lock, key: 'privacy' })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('hub.title', { context: register(circle) === 'sie' ? 'sie' : undefined })} />
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => (
          <li key={item.key}>
            <Link
              to={item.to}
              className="flex min-h-20 items-center gap-4 rounded-card border bg-card p-4 transition-colors hover:border-primary focus-visible:border-primary"
            >
              <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
                <item.icon className="size-6" aria-hidden />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-extrabold">{t(`hub.${item.key}`)}</span>
                <span className="text-sm text-muted-foreground">{t(`hub.${item.key}Desc`)}</span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
