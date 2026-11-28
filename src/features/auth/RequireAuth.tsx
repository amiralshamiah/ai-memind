import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from './authContext'
import { FullPageLoading } from '@/features/shell/FullPageState'

export function RequireAuth() {
  const { session, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullPageLoading />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <Outlet />
}
