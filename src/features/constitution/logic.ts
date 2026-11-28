// Pure helpers for the constitution screen.
export type RuleStatus = 'proposed' | 'confirmed' | 'rejected' | 'not_always'

export interface Rule {
  id: string
  text: string
  status: RuleStatus
  source: 'ai' | 'subject'
  note: string | null
  evidence_memory_ids: string[]
  reviewed_at: string | null
  on_behalf: boolean
  created_at: string
}

export interface Grouped {
  proposed: Rule[]
  confirmed: Rule[]
  not_always: Rule[]
  rejected: Rule[]
}

export function groupRules(rules: Rule[]): Grouped {
  const g: Grouped = { proposed: [], confirmed: [], not_always: [], rejected: [] }
  for (const r of rules) g[r.status].push(r)
  g.proposed.sort((a, b) => a.created_at.localeCompare(b.created_at))
  return g
}

/** Who may decide: the subject, or the active guardian (flagged) — never other family or the doctor (§8.4). */
export function canDecide(c: { role: string; is_guardian: boolean; guardianship_active: boolean; locked: boolean }): boolean {
  if (c.locked) return false
  return c.role === 'subject' || (c.role === 'family' && c.is_guardian && c.guardianship_active)
}

export function lastReviewed(rules: Rule[]): string | null {
  return rules.reduce<string | null>((max, r) => (r.reviewed_at && (!max || r.reviewed_at > max) ? r.reviewed_at : max), null)
}
