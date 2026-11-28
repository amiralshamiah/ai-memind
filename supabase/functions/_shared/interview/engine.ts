// Interview engine (§7.1): which area, which follow-up, when to slow down. Pure functions, no I/O.
import { LIFE_AREAS, OPENING_QUESTION, type LifeArea } from './areas.ts'

export interface Coverage {
  life_area: LifeArea
  memories: number
}

/** The area with the lowest coverage; ties follow the fixed order. `exclude` skips the current one. */
export function chooseArea(coverage: Coverage[], exclude: LifeArea[] = []): LifeArea {
  const counts = new Map(coverage.map((c) => [c.life_area, c.memories]))
  const candidates = LIFE_AREAS.filter((a) => !exclude.includes(a))
  const pool = candidates.length ? candidates : [...LIFE_AREAS]
  return pool.reduce((best, a) => ((counts.get(a) ?? 0) < (counts.get(best) ?? 0) ? a : best), pool[0]!)
}

export function openingQuestion(area: LifeArea, previousStory?: string | null): string {
  // Follow up on the previous session's story when there is one (§7.1).
  if (previousStory) return `Letztes Mal hast du von „${previousStory}“ erzählt. Magst du mir noch mehr davon erzählen?`
  return OPENING_QUESTION[area]
}

// Text-based only (§10: no emotion recognition from voice or face). Labelled as such in the UI.
const SAD_WORDS = [
  'traurig', 'gestorben', 'starb', 'verstorben', 'tod', 'tot', 'beerdigung', 'verloren', 'vermisse', 'vermissen',
  'weinen', 'geweint', 'abschied', 'einsam', 'krank', 'krieg', 'angst', 'schlimm', 'schmerz', 'unfall',
]
export function detectSadness(text: string): boolean {
  const words = text.toLowerCase().normalize('NFC').split(/[^\p{L}]+/u)
  return words.some((w) => SAD_WORDS.includes(w))
}

export const SAD_REPLY =
  'Das klingt schwer. Danke, dass du mir das erzählst. Wir können gern über etwas anderes sprechen.'

export const CLOSING = 'Danke für dieses Gespräch. Ich schreibe auf, was du mir erzählt hast.'

/** Names of known close people mentioned in a text (first name or full name, case-insensitive). */
export function mentionedPeople<T extends { name: string }>(text: string, people: T[]): T[] {
  const lower = text.toLowerCase()
  return people.filter((p) => {
    const full = p.name.toLowerCase()
    const first = full.split(/\s+/)[0] ?? full
    const re = (w: string) => new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'u')
    return re(full).test(lower) || (first.length >= 3 && re(first).test(lower))
  })
}

const PLACE_RE = /\b(?:in|nach|aus|bei)\s+([A-ZÄÖÜ][a-zäöüß]+(?:\s[A-ZÄÖÜ][a-zäöüß]+)?)/u
export function findPlace(text: string): string | null {
  const m = text.match(PLACE_RE)
  if (!m) return null
  const word = m[1]!
  // skip capitalised nouns that are not places
  return /^(Der|Die|Das|Den|Dem|Ich|Wir|Er|Sie|Schule|Arbeit|Familie|Kirche|Garten|Küche)$/.test(word.split(' ')[0]!) ? null : word
}

/**
 * Follow-up without a model (mock provider): one short question about a scene, a person, a place
 * or a feeling (§7.1), rotating by turn and preferring what the answer mentioned.
 */
export function followUpQuestion(answer: string, turnIndex: number, people: { name: string }[]): string {
  const person = mentionedPeople(answer, people)[0]
  const place = findPlace(answer)
  const kinds = ['scene', 'person', 'place', 'feeling'] as const
  const kind = kinds[turnIndex % kinds.length]!
  switch (kind) {
    case 'person':
      return person ? `Wie war ${person.name.split(' ')[0]} damals?` : 'Wer war damals dabei?'
    case 'place':
      return place ? `Wie war es in ${place}?` : 'Wo war das genau?'
    case 'feeling':
      return 'Wie hast du dich dabei gefühlt?'
    default:
      return 'Wie sah das aus? Beschreib mir die Szene.'
  }
}
