import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { EmptyState } from './EmptyState'

/** A titled page that shows an empty state until the feature has content. */
export function SectionPage({
  title,
  intro,
  icon,
  emptyTitle,
  emptyBody,
  children,
}: {
  title: string
  intro?: string
  icon: LucideIcon
  emptyTitle: string
  emptyBody: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">{title}</h1>
        {intro && <p className="max-w-prose text-lg text-muted-foreground">{intro}</p>}
      </header>
      {children}
      <EmptyState icon={icon} title={emptyTitle} body={emptyBody} />
    </div>
  )
}
