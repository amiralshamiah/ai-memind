import { createContext, useContext } from 'react'
import type { MyCircle } from './types'

export const CircleContext = createContext<MyCircle | null>(null)

export function useCircle(): MyCircle {
  const c = useContext(CircleContext)
  if (!c) throw new Error('useCircle must be used inside <CircleProvider>')
  return c
}
