import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'

export function FullPageLoading({ label }: { label?: string }) {
  const { t } = useTranslation()
  return (
    <main className="flex min-h-dvh items-center justify-center p-4" aria-busy="true">
      <p className="flex items-center gap-3 text-lg text-muted-foreground" role="status">
        <Loader2 className="size-6 animate-spin" aria-hidden />
        {label ?? t('loading')}
      </p>
    </main>
  )
}

export function FullPageMessage({
  title,
  body,
  icon,
  children,
}: {
  title: string
  body: string
  icon?: ReactNode
  children?: ReactNode
}) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 px-4 py-10">
      {icon}
      <h1 className="text-3xl font-extrabold">{title}</h1>
      <p className="text-lg text-muted-foreground">{body}</p>
      {children}
    </main>
  )
}
