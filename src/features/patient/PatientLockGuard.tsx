import { Navigate, Outlet } from 'react-router'
import { areaPath } from '@/features/circles/routing'
import { getPatientLock } from './patientLock'

/** Everything outside patient mode is closed while the device is locked to it. */
export function PatientLockGuard() {
  const lock = getPatientLock()
  if (lock) return <Navigate to={areaPath(lock, 'patient')} replace />
  return <Outlet />
}
