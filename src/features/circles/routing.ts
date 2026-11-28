import type { Area, CircleRole, MyCircle } from './types'

const AREA_SEGMENT: Record<Area, string> = {
  subject: 'me',
  family: 'family',
  doctor: 'doctor',
  patient: 'patient',
}

/** Which areas each role may open. The database (RLS) enforces data access independently. */
export const AREAS_FOR_ROLE: Record<CircleRole, Area[]> = {
  subject: ['subject', 'patient'],
  family: ['family'],
  doctor: ['doctor'],
}

export function defaultAreaFor(role: CircleRole): Area {
  return AREAS_FOR_ROLE[role][0] as Area
}

export function areaPath(circleId: string, area: Area): string {
  return `/c/${circleId}/${AREA_SEGMENT[area]}`
}

export function canOpenArea(role: CircleRole, area: Area): boolean {
  return AREAS_FOR_ROLE[role].includes(area)
}

export type HomeDestination =
  | { kind: 'empty' }
  | { kind: 'picker' }
  | { kind: 'redirect'; to: string }

export function homeDestination(circles: MyCircle[]): HomeDestination {
  if (circles.length === 0) return { kind: 'empty' }
  if (circles.length > 1) return { kind: 'picker' }
  const only = circles[0] as MyCircle
  return { kind: 'redirect', to: areaPath(only.circle_id, defaultAreaFor(only.role)) }
}
