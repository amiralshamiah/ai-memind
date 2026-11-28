import type { LucideIcon } from 'lucide-react'

export function EmptyState({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <section className="flex flex-col items-start gap-3 rounded-card border border-dashed bg-card p-8">
      <span className="flex size-14 items-center justify-center rounded-full bg-secondary text-primary">
        <Icon className="size-7" aria-hidden />
      </span>
      <h2 className="text-xl font-extrabold">{title}</h2>
      <p className="max-w-prose text-muted-foreground">{body}</p>
    </section>
  )
}
