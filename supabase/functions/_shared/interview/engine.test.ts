// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { chooseArea, detectSadness, findPlace, followUpQuestion, mentionedPeople, openingQuestion } from './engine.ts'
import { mockExtract, proposedNames, validateExtraction } from './extract.ts'
import { LIFE_AREAS } from './areas.ts'
import { extractionPrompt, followUpPrompt, FOLLOW_UP_PROMPT_VERSION } from '../ai/prompts/interview.ts'

const people = [
  { id: 'p1', name: 'Michael Weber' },
  { id: 'p2', name: 'Julia Brandt' },
]

describe('chooseArea (§7.1)', () => {
  it('picks the area with the fewest memories', () => {
    const cov = LIFE_AREAS.map((a) => ({ life_area: a, memories: a === 'work' ? 0 : 2 }))
    expect(chooseArea(cov)).toBe('work')
  })
  it('breaks ties by the fixed order and can exclude the current area', () => {
    const cov = LIFE_AREAS.map((a) => ({ life_area: a, memories: 0 }))
    expect(chooseArea(cov)).toBe('childhood')
    expect(chooseArea(cov, ['childhood'])).toBe('family')
  })
  it('opens with a follow-up on the last story when given', () => {
    expect(openingQuestion('school', 'Michael und das Butterbrot')).toContain('Michael und das Butterbrot')
  })
})

describe('follow-ups', () => {
  it('rotates scene, person, place, feeling and uses what was mentioned', () => {
    const a = 'Ich war mit Michael in Bremen am Hafen.'
    expect(followUpQuestion(a, 0, people)).toMatch(/Szene/)
    expect(followUpQuestion(a, 1, people)).toBe('Wie war Michael damals?')
    expect(followUpQuestion(a, 2, people)).toBe('Wie war es in Bremen?')
    expect(followUpQuestion(a, 3, people)).toMatch(/gefühlt/)
  })
  it('keeps questions short (max 20 words per sentence)', () => {
    for (let i = 0; i < 4; i++)
      for (const s of followUpQuestion('Irgendetwas ohne Namen', i, []).split(/[.!?]/)) expect(s.trim().split(/\s+/).length).toBeLessThanOrEqual(20)
  })
})

describe('text-based sadness detection', () => {
  it('detects sad words, not everyday words', () => {
    expect(detectSadness('Als Anna starb, war alles still.')).toBe(true)
    expect(detectSadness('Ich vermisse den Garten.')).toBe(true)
    expect(detectSadness('Wir haben im Garten Tomaten gepflanzt.')).toBe(false)
    expect(detectSadness('Totale Sonnenfinsternis')).toBe(false)
  })
})

describe('people and places', () => {
  it('matches close people by first or full name', () => {
    expect(mentionedPeople('Michael saß neben mir', people).map((p) => p.id)).toEqual(['p1'])
    expect(mentionedPeople('Julia Brandt kam zu Besuch', people).map((p) => p.id)).toEqual(['p2'])
    expect(mentionedPeople('Michaela kam', people)).toEqual([])
  })
  it('finds places and proposed names', () => {
    expect(findPlace('Wir wohnten in Bremen am Hafen')).toBe('Bremen')
    expect(findPlace('Ich war in Der Schule')).toBeNull()
    expect(proposedNames('Mein Freund Karl und Onkel Fritz kamen, und Frau Becker.')).toEqual(['Karl', 'Fritz', 'Becker'])
  })
})

describe('extraction and validation (§8.3)', () => {
  const turns = [
    { text: 'Michael saß jeden Morgen neben mir in der Schule in Bremen. Das war 1955.', life_area: 'school' as const },
    { text: 'Kurz.', life_area: 'school' as const },
    { text: 'Mein Freund Karl hat mir das Schwimmen beigebracht, ich war so stolz!', life_area: 'friendships' as const },
  ]
  const transcript = turns.map((t) => t.text).join('\n')

  it('mock extraction creates one memory per substantial answer with a verbatim quote', () => {
    const items = mockExtract(turns, people)
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ place: 'Bremen', when_text: '1955', life_area: 'school', people: ['Michael Weber'] })
    expect(items[1]).toMatchObject({ feeling: 'stolz', people: ['Karl'] })
    for (const i of items) expect(transcript).toContain(i.quote)
  })

  it('validation links known people and proposes new ones', () => {
    const v = validateExtraction(mockExtract(turns, people), transcript, people, LIFE_AREAS)
    expect(v[0]!.personIds).toEqual(['p1'])
    expect(v[1]!.personIds).toEqual([])
    expect(v[1]!.proposed).toEqual(['Karl'])
  })

  it('drops items whose quote is not verbatim (no invented memories)', () => {
    const fake = [{ ...mockExtract(turns, people)[0]!, quote: 'Michael hat mir ein Fahrrad geschenkt.' }]
    expect(validateExtraction(fake, transcript, people, LIFE_AREAS)).toEqual([])
  })

  it('drops items with an unknown life area', () => {
    const bad = [{ ...mockExtract(turns, people)[0]!, life_area: 'space' as never }]
    expect(validateExtraction(bad, transcript, people, LIFE_AREAS)).toEqual([])
  })
})

describe('prompts (§8.1)', () => {
  it('are versioned and carry the rules', () => {
    expect(FOLLOW_UP_PROMPT_VERSION).toMatch(/v\d+$/)
    const p = followUpPrompt('school', [{ topic: 'Der Unfall 1979', mode: 'never' }])
    expect(p).toContain('„du“')
    expect(p).toContain('20 Wörter')
    expect(p).toContain('Der Unfall 1979')
    expect(p).toContain('Keine medizinischen Ratschläge')
    expect(extractionPrompt(['Michael Weber'])).toContain('wörtlicher Ausschnitt')
  })
})
