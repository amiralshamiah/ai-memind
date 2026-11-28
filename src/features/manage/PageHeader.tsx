import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronLeft } from 'lucide-react'

export function PageHeader({ title, intro, backTo, children }: { title: string; intro?: string; backTo?: string; children?: ReactNode }) {
  const { t } = useTranslation('manage')
  return (
    <header className="flex flex-col gap-2">
      {backTo && (
        <Link to={backTo} className="inline-flex min-h-11 items-center gap-1 self-start font-bold text-primary hover:underline">
          <ChevronLeft className="size-5" aria-hidden />
          {t('back')}
        </Link>
      )}
      <h1 className="text-3xl font-extrabold tracking-tight text-balance md:text-4xl">{title}</h1>
      {intro && <p className="max-w-prose text-lg text-muted-foreground">{intro}</p>}
      {children}
    </header>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="font-semibold text-destructive">
      {children}
    </p>
  )
}

export function Section({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`flex flex-col gap-4 rounded-card border bg-card p-5 md:p-6 ${className ?? ''}`}>
      {title && <h2 className="text-xl font-extrabold">{title}</h2>}
      {children}
    </section>
  )
}
