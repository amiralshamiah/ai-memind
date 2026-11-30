import { createContext, useContext } from 'react'
import type { useCompanion } from './useCompanion'

export type CompanionCtx = ReturnType<typeof useCompanion> & {
  /** capture runs (switched on and "Heute" open) */
  enabled: boolean
  /** switched on in the settings */
  ambientOn: boolean
  people: import('./useCompanion').CompanionPerson[]
}
export const CompanionContext = createContext<CompanionCtx | null>(null)
export const useCompanionCtx = () => useContext(CompanionContext)
