import { Navigate, Outlet, useParams } from 'react-router'
import { useMyCircles } from './useMyCircles'
import { canOpenArea } from './routing'
import { CircleProvider } from './CircleProvider'
import type { Area } from './types'
import { FullPageLoading } from '@/features/shell/FullPageState'
import { NoAccessPage } from '@/features/shell/NoAccessPage'

/** Loads the circle from the URL and checks the user's role may open this area (UI only; RLS enforces data). */
export function AreaGate({ area }: { area: Area }) {
  const { circleId } = useParams()
  const { circles, loading, error, reload } = useMyCircles()
  if (loading && circles.length === 0) return <FullPageLoading />
  if (error) return <Navigate to="/" replace />
  const circle = circles.find((c) => c.circle_id === circleId)
  if (!circle || !canOpenArea(circle.role, area)) return <NoAccessPage />
  return (
    <CircleProvider circle={circle} reload={reload}>
      <Outlet />
    </CircleProvider>
  )
}
