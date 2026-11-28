import type { SelectHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'flex min-h-12 w-full rounded-md border-2 bg-card px-4 py-2 text-base text-foreground focus-visible:border-primary focus-visible:outline-none disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}
