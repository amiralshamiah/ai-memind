import { createContext, useContext } from 'react'
import type { MyCircle } from './types'

export interface CircleCtx {
  circle: MyCircle
  reload: () => Promise<void>
}

export const CircleContext = createContext<CircleCtx | null>(null)

export function useCircleCtx(): CircleCtx {
  const c = useContext(CircleContext)
  if (!c) throw new Error('useCircle must be used inside <CircleProvider>')
  return c
}

export function useCircle(): MyCircle {
  return useCircleCtx().circle
}

/** Subject or active guardian: may manage members, settings, export and delete (§6.3). */
export function canManage(c: MyCircle): boolean {
  return c.role === 'subject' || (c.is_guardian && c.guardianship_active)
}

/** "du" for the person themselves, "Sie" in the family and doctor areas (CLAUDE.md). */
export function register(c: MyCircle): 'du' | 'sie' {
  return c.role === 'subject' ? 'du' : 'sie'
}
