export type TrustTag = 'remember' | 'told' | 'guess' | 'unknown'
export const TRUST_TAGS: TrustTag[] = ['remember', 'told', 'guess', 'unknown']

export interface Memory {
  id: string
  title: string
  summary: string | null
  quote: string | null
  place: string | null
  when_text: string | null
  life_area: string | null
  feeling: string | null
  source: 'interview' | 'subject' | 'family' | 'self_message'
  source_user_id: string | null
  trust_tag: TrustTag
  hidden_from_family: boolean
  pinned: boolean
  created_at: string
  memory_people: { person_id: string }[]
}

export const MEMORY_COLUMNS =
  'id, title, summary, quote, place, when_text, life_area, feeling, source, source_user_id, trust_tag, hidden_from_family, pinned, created_at, memory_people(person_id)'

export interface Filters {
  area: string
  trust: string
  person: string
  pinned: boolean
  hidden: boolean
}
export const NO_FILTERS: Filters = { area: '', trust: '', person: '', pinned: false, hidden: false }

/** Client-side filters on top of the (server-side, visibility-checked) list or search results. */
export function applyFilters(items: Memory[], f: Filters): Memory[] {
  return items.filter(
    (m) =>
      (!f.area || m.life_area === f.area) &&
      (!f.trust || m.trust_tag === f.trust) &&
      (!f.person || m.memory_people.some((p) => p.person_id === f.person)) &&
      (!f.pinned || m.pinned) &&
      (!f.hidden || m.hidden_from_family),
  )
}

/** Pinned first, then newest. Search results keep their ranking. */
export function sortForLibrary(items: Memory[]): Memory[] {
  return [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at))
}

/** Who may edit: the person themselves, or the family member who wrote the entry (§3 "W own"). */
export function canEditMemory(m: Pick<Memory, 'source_user_id'>, role: string, userId: string | undefined) {
  return role === 'subject' || (role === 'family' && m.source_user_id === userId)
}
