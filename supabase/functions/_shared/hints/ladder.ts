// Hint ladder (§7.3), memory strength (§7.2), evening review intervals (§7.4). Pure functions.

export interface Step {
  level: number
  text: string
  /** ids of the memories / people this step is grounded in (§8.2) */
  item_ids: string[]
  photo_person_id?: string | null
}

export const MAX_LEVEL_MEMORY = 5
export const MAX_LEVEL_PERSON = 4
export const GENTLE_MAX_LEVEL = 3
export const UNKNOWN_TEXT = 'Ich finde gerade nichts dazu. Frag gern später noch einmal.'
export const DEFAULT_GENTLE_REPLY = 'Darüber sprechen wir heute nicht. Erzähl mir lieber etwas, das dir Freude macht.'

/** Start level = (level that worked last time) − 1, at least 1. */
export function startLevel(lastWorked: number | null | undefined): number {
  return Math.max(1, (lastWorked ?? 1) - 1)
}

export type RecallOutcome =
  | { kind: 'self_recall'; repetitionsDelta: 1 } // remembered before the full answer: stronger
  | { kind: 'needed_answer' } // the full answer was needed: no increase, into the review queue

/** "Ich erinnere mich" at level L: L ≤ max−1 strengthens, otherwise review (§7.3). */
export function recallOutcome(level: number, max: number): RecallOutcome {
  return level <= max - 1 ? { kind: 'self_recall', repetitionsDelta: 1 } : { kind: 'needed_answer' }
}

/** S = (1 + r) · (1 + e) · exp(−t / τ), τ = 30 days (§7.2). */
export function strength(repetitions: number, intensity: number, daysSinceRecall: number, tau = 30): number {
  return (1 + repetitions) * (1 + intensity) * Math.exp(-Math.max(0, daysSinceRecall) / tau)
}
export const ARCHIVE_BELOW = 0.2

/** Review intervals in days: 4 h → 1 d → 3 d → 7 d → 14 d; a failed review resets to 1 d (§7.4). */
export const REVIEW_INTERVALS = [4 / 24, 1, 3, 7, 14]
export function nextInterval(current: number | null, success: boolean): number {
  if (current === null) return REVIEW_INTERVALS[0]!
  if (!success) return 1
  const i = REVIEW_INTERVALS.findIndex((d) => Math.abs(d - current) < 1e-6)
  return REVIEW_INTERVALS[Math.min(REVIEW_INTERVALS.length - 1, i + 1)] ?? 14
}
export const MAX_REVIEWS_PER_EVENING = 5

// ---------------------------------------------------------------------------
// Patient-facing wording (§8.1): short sentences, "du", no reproach, no medical words.
const FORBIDDEN = /vergessen|vergisst|demenz|alzheimer|diagnose|krankheit|gedächtnis(verlust|schwäche)|wieder nicht|schon wieder|falsch/i
export function isPatientSafe(text: string): boolean {
  const t = text.trim()
  if (!t || t.length > 300 || FORBIDDEN.test(t)) return false
  return t.split(/(?<=[.!?…])\s+/).every((s) => s.split(/\s+/).filter(Boolean).length <= 20)
}

/**
 * Server-side validation of a ladder (§8.2): consecutive levels from 1, every step grounded in at least one
 * given item, patient-safe wording, photos only of people who may be shown.
 */
export function validateLadder(steps: Step[], allowedIds: Set<string>, maxLevel: number, photoPeople: Set<string>): boolean {
  if (!steps.length || steps.length > maxLevel) return false
  return steps.every(
    (s, i) =>
      s.level === i + 1 &&
      s.item_ids.length > 0 &&
      s.item_ids.every((id) => allowedIds.has(id)) &&
      isPatientSafe(s.text) &&
      (!s.photo_person_id || photoPeople.has(s.photo_person_id)),
  )
}

// ---------------------------------------------------------------------------
// Rule-based ladders (mock provider, person cards, evening review). Grounded by construction.

export interface LadderMemory {
  id: string
  title: string
  summary: string | null
  quote: string | null
  place: string | null
  when_text: string | null
  life_area: string | null
  people: { id: string; name: string; relation: string | null; hasPhoto: boolean }[]
}

const AREA_CONTEXT: Record<string, string> = {
  childhood: 'Das war in deiner Kindheit.',
  family: 'Das hat mit deiner Familie zu tun.',
  school: 'Das war in deiner Schulzeit.',
  work: 'Das war in deiner Zeit bei der Arbeit.',
  friendships: 'Das hat mit deinen Freunden zu tun.',
  homes: 'Das hat mit einem Ort zu tun, an dem du gewohnt hast.',
  decisions: 'Das war eine wichtige Entscheidung in deinem Leben.',
  values: 'Das ist dir im Leben wichtig.',
  habits: 'Das gehört zu deinem Alltag.',
  taste: 'Das hat mit etwas zu tun, das du gern magst.',
}

export function firstSound(word: string): string {
  const w = word.replace(/^[^\p{L}]+/u, '')
  return w.slice(0, Math.min(2, w.length))
}

const firstSentence = (t: string) => (t.match(/^[^.!?]+[.!?]?/u)?.[0] ?? t).trim()
const clip = (t: string, words: number) => {
  const w = t.split(/\s+/).filter(Boolean)
  return w.length > words ? w.slice(0, words).join(' ') + ' …' : t
}

export function memoryLadder(m: LadderMemory, maxLevel = MAX_LEVEL_MEMORY): Step[] {
  const ids = [m.id]
  const person = m.people[0]
  const key = person?.name.split(' ')[0] ?? m.place ?? m.title.split(/\s+/)[0] ?? m.title
  const close = [m.when_text && `Es war ${/^\d/.test(m.when_text) ? 'um ' : ''}${m.when_text}.`, m.place && `Es war in ${m.place}.`]
    .filter(Boolean)
    .join(' ')
  const steps: Step[] = [
    { level: 1, text: AREA_CONTEXT[m.life_area ?? ''] ?? 'Das ist eine schöne Erinnerung von dir.', item_ids: ids },
    { level: 2, text: close || clip(firstSentence(m.summary ?? m.title), 12), item_ids: ids },
    { level: 3, text: `Es beginnt mit „${firstSound(key)}“ …`, item_ids: ids },
    {
      level: 4,
      text: person?.hasPhoto ? `Schau, das ist ein Foto davon.` : clip(firstSentence(m.quote ?? m.summary ?? m.title), 15),
      item_ids: person ? [m.id, person.id] : ids,
      photo_person_id: person?.hasPhoto ? person.id : null,
    },
    { level: 5, text: clip(`${m.title}. ${firstSentence(m.quote ?? m.summary ?? '')}`.trim(), 20), item_ids: ids },
  ]
  return steps.slice(0, maxLevel).map((s, i) => ({ ...s, level: i + 1 }))
}

export interface LadderPerson {
  id: string
  name: string
  relation: string | null
  relation_group: string
  notes: string | null
}

const GROUP_CONTEXT: Record<string, string> = {
  partner: 'Ihr gehört ganz eng zusammen.',
  family: 'Ihr seid eine Familie.',
  friends: 'Ihr seid befreundet.',
  neighbours: 'Ihr wohnt nah beieinander.',
  care: 'Diese Person hilft dir im Alltag.',
  other: 'Ihr kennt euch gut.',
}

/** "Wer ist das?" (§12 phase 5): the photo is the prompt; context → closer → first sound → answer. */
export function personLadder(p: LadderPerson): Step[] {
  const first = p.name.split(' ')[0] ?? p.name
  const closer = p.notes ? clip(firstSentence(p.notes), 14) : p.relation ? `Für dich ist das deine ${p.relation}.`.replace('deine Sohn', 'dein Sohn') : 'Ihr seht euch oft.'
  return [
    { level: 1, text: GROUP_CONTEXT[p.relation_group] ?? GROUP_CONTEXT.other!, item_ids: [p.id] },
    { level: 2, text: closer, item_ids: [p.id] },
    { level: 3, text: `Der Name beginnt mit „${firstSound(first)}“ …`, item_ids: [p.id] },
    { level: 4, text: p.relation ? `Das ist ${first}, ${relationPhrase(p.relation)}.` : `Das ist ${first}.`, item_ids: [p.id] },
  ]
}

const MASCULINE = /^(Sohn|Enkel|Bruder|Vater|Ehemann|Partner|Freund|Schulfreund|Kollege|Nachbar|Neffe|Schwiegersohn|Hausarzt|Betreuer)$/i
export function relationPhrase(relation: string): string {
  return MASCULINE.test(relation.trim()) ? `dein ${relation}` : `deine ${relation}`
}
