// Patient mode stays on this device until the PIN is entered (§2, §9.3).
// Stored per browser: it is a device setting, not shared data.
const KEY = 'memind.patientLock'

export function getPatientLock(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}
export function setPatientLock(circleId: string) {
  try {
    localStorage.setItem(KEY, circleId)
  } catch {
    /* private mode: patient mode still works for this visit */
  }
}
export function clearPatientLock() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}
