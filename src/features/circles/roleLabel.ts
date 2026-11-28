import type { MyCircle } from './types'

export function roleLabelKey(c: Pick<MyCircle, 'role' | 'is_guardian'>): string {
  if (c.role === 'family' && c.is_guardian) return 'common:roles.guardian'
  return `common:roles.${c.role}`
}
