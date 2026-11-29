import { createContext, useContext } from 'react'
import type { useCompanion } from './useCompanion'

export type CompanionCtx = ReturnType<typeof useCompanion> & { enabled: boolean; people: import('./useCompanion').CompanionPerson[] }
export const CompanionContext = createContext<CompanionCtx | null>(null)
export const useCompanionCtx = () => useContext(CompanionContext)
