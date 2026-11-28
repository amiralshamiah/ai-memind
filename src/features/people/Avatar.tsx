import { cn } from '@/lib/utils'
import { initials } from './types'

export function Avatar({ name, url, className }: { name: string; url?: string; className?: string }) {
  return url ? (
    <img src={url} alt="" className={cn('aspect-square rounded-full object-cover', className)} />
  ) : (
    <span aria-hidden className={cn('flex aspect-square items-center justify-center rounded-full bg-secondary font-extrabold text-primary', className)}>
      {initials(name)}
    </span>
  )
}
