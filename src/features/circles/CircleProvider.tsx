import type { ReactNode } from 'react'
import type { MyCircle } from './types'
import { CircleContext } from './circleContext'

export function CircleProvider({ circle, reload, children }: { circle: MyCircle; reload: () => Promise<void>; children: ReactNode }) {
  return <CircleContext.Provider value={{ circle, reload }}>{children}</CircleContext.Provider>
}
