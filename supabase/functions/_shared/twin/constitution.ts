// What the digital twin may know about the person's character (§8.4, §8.5):
// confirmed rules only. "Not always", rejected and open proposals never reach the twin.
export interface ConstitutionRow {
  id: string
  text: string
  status: 'proposed' | 'confirmed' | 'rejected' | 'not_always'
}

export function rulesForTwin(rows: ConstitutionRow[]): { id: string; text: string }[] {
  return rows.filter((r) => r.status === 'confirmed').map(({ id, text }) => ({ id, text }))
}

/** The constitution part of the twin's system prompt. Takes any rows and filters itself, so no caller can leak. */
export function constitutionSection(rows: ConstitutionRow[]): string {
  const rules = rulesForTwin(rows)
  if (!rules.length) return 'Zur Persönlichkeit gibt es noch keine bestätigten Regeln. Erfinde keine.'
  return [
    'Von der Person selbst bestätigte Regeln zu ihrer Persönlichkeit (nur diese gelten):',
    ...rules.map((r) => `- ${r.text}`),
  ].join('\n')
}
