import { NavLink, Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'
import { LogOut, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/authContext'
import { useCircle } from '@/features/circles/circleContext'
import { roleLabelKey } from '@/features/circles/roleLabel'
import { Logo } from './Logo'
import { LockedBanner } from '@/features/manage/LockedBanner'

export interface NavItem {
  to: string
  labelKey: string
  icon: LucideIcon
  end?: boolean
  /** On phones, show as an icon in the header instead of the bottom bar (keeps the bar at ≤ 4 items). */
  phoneHeader?: boolean
}

/**
 * Shell for the subject, family and doctor areas (§11): normal density,
 * side navigation on desktop, bottom navigation on phone.
 */
export function AppShell({
  areaNameKey,
  nav,
  testId,
  lockedLinks,
}: {
  areaNameKey: string
  nav: NavItem[]
  testId: string
  lockedLinks?: { consentsTo?: string; dataTo?: string }
}) {
  const { t } = useTranslation()
  const { signOut } = useAuth()
  const circle = useCircle()

  const label = (key: string) => t(key, { name: circle.subject_name.split(' ')[0] })
  const bottomNav = nav.filter((item) => !item.phoneHeader)
  const headerNav = nav.filter((item) => item.phoneHeader)

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex items-center gap-3 rounded-md px-3 py-2.5 font-bold transition-colors',
      isActive ? 'bg-secondary text-primary' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
    )

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[260px_1fr]" data-testid={testId}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:p-3">
        {t('skipToContent')}
      </a>

      {/* Desktop side navigation */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r bg-card p-5 md:flex">
        <div className="flex items-center gap-3">
          <Logo className="size-10" />
          <div className="leading-tight">
            <p className="text-lg font-extrabold">{t(areaNameKey)}</p>
            <p className="text-sm text-muted-foreground">{circle.subject_name}</p>
          </div>
        </div>
        <nav aria-label={t(areaNameKey)} className="flex flex-col gap-1">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
              <item.icon className="size-5" aria-hidden />
              {label(item.labelKey)}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">{t(roleLabelKey(circle))}</p>
          <Button variant="ghost" className="justify-start" onClick={() => void signOut()}>
            <LogOut aria-hidden />
            {t('signOut')}
          </Button>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col">
        {/* Phone header */}
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-card/95 px-4 py-3 backdrop-blur md:hidden">
          <div className="flex items-center gap-2">
            <Logo className="size-8" />
            <div className="leading-tight">
              <p className="font-extrabold">{t(areaNameKey)}</p>
              <p className="text-xs text-muted-foreground">{circle.subject_name}</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {headerNav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                aria-label={label(item.labelKey)}
                className={({ isActive }) =>
                  cn('flex size-11 items-center justify-center rounded-md', isActive ? 'bg-secondary text-primary' : 'hover:bg-secondary')
                }
              >
                <item.icon className="size-5" aria-hidden />
              </NavLink>
            ))}
            <Button variant="ghost" size="icon" aria-label={t('signOut')} onClick={() => void signOut()}>
              <LogOut aria-hidden />
            </Button>
          </div>
        </header>

        <main id="main" className="mx-auto w-full max-w-4xl flex-1 px-4 pb-28 pt-6 md:px-8 md:pb-10 md:pt-10">
          <LockedBanner {...lockedLinks} />
          <Outlet />
        </main>

        {/* Phone bottom navigation */}
        <nav
          aria-label={t(areaNameKey)}
          className="fixed inset-x-0 bottom-0 z-10 grid gap-1 border-t bg-card px-2 pb-[env(safe-area-inset-bottom)] md:hidden"
          style={{ gridTemplateColumns: `repeat(${bottomNav.length}, minmax(0, 1fr))` }}
        >
          {bottomNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'my-1.5 flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-0.5 text-[11px] font-bold',
                  isActive ? 'bg-[var(--mint)] text-[var(--forest)]' : 'text-[var(--muted)]',
                )
              }
            >
              <item.icon className="size-6" aria-hidden />
              <span className="max-w-full truncate">{label(item.labelKey)}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  )
}
