// Memory extraction (§8.3): structured items, validated server-side. Pure functions.
import type { LifeArea } from './areas.ts'
import { findPlace, mentionedPeople } from './engine.ts'

export interface ExtractedMemory {
  title: string
  summary: string
  quote: string
  place: string | null
  when_text: string | null
  life_area: LifeArea
  feeling: string | null
  intensity: number
  people: string[]
}

export interface SubjectTurn {
  text: string
  life_area: LifeArea
}

const nullable = (t: 'string') => ({ anyOf: [{ type: t }, { type: 'null' }] })

/**
 * JSON schema for structured output (§8.1). Claude's structured outputs need an object root,
 * additionalProperties: false, and no numeric/length constraints (validated in code instead).
 */
export function extractionSchema(areas: readonly string[]) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['memories'],
    properties: {
      memories: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'summary', 'quote', 'place', 'when_text', 'life_area', 'feeling', 'intensity', 'people'],
          properties: {
            title: { type: 'string', description: 'kurz, höchstens 8 Wörter' },
            summary: { type: 'string', description: 'dritte Person, nur was erzählt wurde' },
            quote: { type: 'string', description: 'wörtlicher Ausschnitt aus den Antworten der Person, unverändert' },
            place: nullable('string'),
            when_text: nullable('string'),
            life_area: { type: 'string', enum: [...areas] },
            feeling: nullable('string'),
            intensity: { type: 'number', description: '0 bis 1' },
            people: { type: 'array', items: { type: 'string' } },
          },
        },
      },
    },
  } as const
}

const FEELINGS: [RegExp, string][] = [
  [/glücklich|froh|freude|schön|gelacht|lachen/i, 'glücklich'],
  [/stolz/i, 'stolz'],
  [/dankbar|geschenkt|geholfen/i, 'dankbar'],
  [/traurig|geweint|vermisse|verloren/i, 'traurig'],
  [/angst|furcht|erschrocken/i, 'ängstlich'],
  [/aufgeregt|spannend/i, 'aufgeregt'],
]

const firstSentence = (t: string) => (t.match(/^[^.!?]+[.!?]?/u)?.[0] ?? t).trim()

function whenText(text: string): string | null {
  const year = text.match(/\b(1[89]\d\d|20\d\d)\b/)
  if (year) return year[1]!
  const decade = text.match(/\b(?:in den\s+)?(\d0)er(?:n)?\b/i)
  return decade ? `${decade[1]}er Jahre` : null
}

// "mein Freund Karl", "meine Schwester Gerda", "Onkel Fritz", "Frau Becker" → proposed people
const NAME_AFTER = /\b(?:[Mm]ein(?:e|em|en)?\s+(?:Freund(?:in)?|Bruder|Schwester|Onkel|Tante|Cousin(?:e)?|Lehrer(?:in)?|Chef(?:in)?|Kolleg(?:e|in)|Nachbar(?:in)?)|Onkel|Tante|Herr|Frau)\s+([A-ZÄÖÜ][a-zäöüß]+)/gu
export function proposedNames(text: string): string[] {
  return [...text.matchAll(NAME_AFTER)].map((m) => m[1]!).filter((n, i, a) => a.indexOf(n) === i)
}

/** Mock provider: one memory per substantial answer, quote = first sentence (verbatim by construction). */
export function mockExtract(turns: SubjectTurn[], people: { name: string }[]): ExtractedMemory[] {
  return turns
    .filter((t) => t.text.trim().split(/\s+/).length >= 6)
    .map((t) => {
      const text = t.text.trim()
      const quote = firstSentence(text)
      const words = quote.replace(/[.!?]$/, '').split(/\s+/)
      const feeling = FEELINGS.find(([re]) => re.test(text))?.[1] ?? null
      return {
        title: words.slice(0, 6).join(' ') + (words.length > 6 ? ' …' : ''),
        summary: text.slice(0, 600),
        quote,
        place: findPlace(text),
        when_text: whenText(text),
        life_area: t.life_area,
        feeling,
        intensity: feeling ? 0.7 : 0.5,
        people: [...mentionedPeople(text, people).map((p) => p.name), ...proposedNames(text)],
      }
    })
}

export interface ValidatedMemory extends Omit<ExtractedMemory, 'people'> {
  personIds: string[]
  proposed: string[]
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim()

/**
 * Server-side validation (§8.3, principle 2): the quote must be a verbatim excerpt of the transcript,
 * otherwise the whole item is discarded. People are matched to close_people or proposed as new.
 */
export function validateExtraction(
  items: ExtractedMemory[],
  transcript: string,
  closePeople: { id: string; name: string }[],
  areas: readonly string[],
): ValidatedMemory[] {
  const haystack = norm(transcript)
  return items.flatMap((m) => {
    const quote = norm(m.quote ?? '')
    if (quote.length < 3 || !haystack.includes(quote)) return []
    if (!m.title?.trim() || !areas.includes(m.life_area)) return []
    const personIds = new Set<string>()
    const proposed = new Set<string>()
    for (const name of m.people ?? []) {
      const match = mentionedPeople(name, closePeople)[0] ?? closePeople.find((p) => p.name.toLowerCase() === name.toLowerCase())
      if (match) personIds.add(match.id)
      else if (/^[A-ZÄÖÜ][\p{L}-]{1,40}(\s[A-ZÄÖÜ][\p{L}-]{1,40})?$/u.test(name.trim())) proposed.add(name.trim())
    }
    return [
      {
        title: m.title.trim().slice(0, 200),
        summary: (m.summary ?? '').trim().slice(0, 2000),
        quote,
        place: m.place?.trim() || null,
        when_text: m.when_text?.trim() || null,
        life_area: m.life_area,
        feeling: m.feeling?.trim() || null,
        intensity: Math.min(1, Math.max(0, Number.isFinite(m.intensity) ? m.intensity : 0.5)),
        personIds: [...personIds],
        proposed: [...proposed],
      },
    ]
  })
}
