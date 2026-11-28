export type RelationGroup = 'partner' | 'family' | 'friends' | 'neighbours' | 'care' | 'other'
export const RELATION_GROUPS: RelationGroup[] = ['partner', 'family', 'friends', 'neighbours', 'care', 'other']
export type ConsentStatus = 'pending' | 'granted' | 'declined' | 'not_required'

export interface Person {
  id: string
  name: string
  relation: string | null
  relation_group: RelationGroup
  life_status: 'living' | 'deceased'
  is_minor: boolean
  photo_path: string | null
  consent_status: ConsentStatus
  consent_at: string | null
  consent_decider_name: string | null
  consent_token_expires_at: string | null
  notes: string | null
}

export const PERSON_COLUMNS =
  'id, name, relation, relation_group, life_status, is_minor, photo_path, consent_status, consent_at, consent_decider_name, consent_token_expires_at, notes'

/** Groups for the relationship map, in a fixed order; empty groups are left out. */
export function groupPeople<T extends { relation_group: RelationGroup; name: string }>(people: T[]) {
  return RELATION_GROUPS.map((g) => ({ group: g, people: people.filter((p) => p.relation_group === g).sort((a, b) => a.name.localeCompare(b.name, 'de')) })).filter(
    (g) => g.people.length > 0,
  )
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
}
