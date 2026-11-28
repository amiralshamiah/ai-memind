// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  isPatientSafe, memoryLadder, nextInterval, personLadder, recallOutcome, relationPhrase, startLevel, strength,
  validateLadder, ARCHIVE_BELOW, MAX_LEVEL_MEMORY, type LadderMemory,
} from './ladder.ts'
import { expandWithPeople, lexicalTopicMatch, matchTopicsLexically, strictest, type Topic } from './sensitive.ts'

describe('hint ladder rules (§7.3)', () => {
  it('starts one level below the level that worked last time, at least 1', () => {
    expect(startLevel(null)).toBe(1)
    expect(startLevel(1)).toBe(1)
    expect(startLevel(3)).toBe(2)
    expect(startLevel(5)).toBe(4)
  })
  it('strengthens only when remembered before the full answer', () => {
    expect(recallOutcome(1, 5)).toEqual({ kind: 'self_recall', repetitionsDelta: 1 })
    expect(recallOutcome(4, 5)).toEqual({ kind: 'self_recall', repetitionsDelta: 1 })
    expect(recallOutcome(5, 5)).toEqual({ kind: 'needed_answer' })
    expect(recallOutcome(4, 4)).toEqual({ kind: 'needed_answer' })
    expect(recallOutcome(3, 4)).toEqual({ kind: 'self_recall', repetitionsDelta: 1 })
  })
})

describe('memory strength (§7.2)', () => {
  it('follows S = (1 + r)(1 + e) exp(-t/30)', () => {
    expect(strength(0, 0, 0)).toBe(1)
    expect(strength(1, 0.5, 0)).toBe(3)
    expect(strength(0, 0, 30)).toBeCloseTo(Math.exp(-1))
  })
  it('archives weak, old, unrepeated memories', () => {
    expect(strength(0, 0, 60)).toBeLessThan(ARCHIVE_BELOW)
    expect(strength(2, 0.9, 60)).toBeGreaterThan(ARCHIVE_BELOW)
  })
})

describe('evening review intervals (§7.4)', () => {
  it('goes 4 h → 1 d → 3 d → 7 d → 14 d and resets to 1 d on failure', () => {
    let i = nextInterval(null, true)
    expect(i).toBeCloseTo(4 / 24)
    for (const want of [1, 3, 7, 14, 14]) expect((i = nextInterval(i, true))).toBe(want)
    expect(nextInterval(7, false)).toBe(1)
  })
})

const memory: LadderMemory = {
  id: 'm1',
  title: 'Michael und das Butterbrot',
  summary: 'In der Volksschule in Bremen saß Michael jeden Morgen neben Peter.',
  quote: 'Michael saß jeden Morgen neben mir.',
  place: 'Bremen',
  when_text: '1950er',
  life_area: 'school',
  people: [{ id: 'p1', name: 'Michael Weber', relation: 'Schulfreund', hasPhoto: true }],
}

describe('rule-based ladders', () => {
  it('goes from vague to specific; the answer comes last', () => {
    const steps = memoryLadder(memory)
    expect(steps.map((s) => s.level)).toEqual([1, 2, 3, 4, 5])
    expect(steps[0]!.text).toBe('Das war in deiner Schulzeit.')
    expect(steps[2]!.text).toBe('Es beginnt mit „Mi“ …')
    expect(steps[3]).toMatchObject({ photo_person_id: 'p1' })
    expect(steps[4]!.text).toContain('Michael und das Butterbrot')
    for (const s of steps.slice(0, 4)) expect(s.text).not.toContain('Michael und das Butterbrot')
    expect(validateLadder(steps, new Set(['m1', 'p1']), MAX_LEVEL_MEMORY, new Set(['p1']))).toBe(true)
  })
  it('is capped for gentle topics', () => {
    expect(memoryLadder(memory, 3)).toHaveLength(3)
  })
  it('person card: context, closer, first sound, name', () => {
    const steps = personLadder({ id: 'p2', name: 'Julia Brandt', relation: 'Tochter', relation_group: 'family', notes: null })
    expect(steps.map((s) => s.text)).toEqual(['Ihr seid eine Familie.', 'Für dich ist das deine Tochter.', 'Der Name beginnt mit „Ju“ …', 'Das ist Julia, deine Tochter.'])
    expect(personLadder({ id: 'p3', name: 'Thomas Brandt', relation: 'Sohn', relation_group: 'family', notes: null })[3]!.text).toBe('Das ist Thomas, dein Sohn.')
    expect(relationPhrase('Schulfreund')).toBe('dein Schulfreund')
  })
})

describe('validation (§8.1, §8.2)', () => {
  const ok = [{ level: 1, text: 'Das war in deiner Schulzeit.', item_ids: ['m1'] }]
  it('rejects ungrounded steps, unknown ids, gaps and unshown photos', () => {
    expect(validateLadder(ok, new Set(['m1']), 5, new Set())).toBe(true)
    expect(validateLadder([{ ...ok[0]!, item_ids: [] }], new Set(['m1']), 5, new Set())).toBe(false)
    expect(validateLadder([{ ...ok[0]!, item_ids: ['x'] }], new Set(['m1']), 5, new Set())).toBe(false)
    expect(validateLadder([{ ...ok[0]!, level: 2 }], new Set(['m1']), 5, new Set())).toBe(false)
    expect(validateLadder([{ ...ok[0]!, photo_person_id: 'p9' }], new Set(['m1']), 5, new Set(['p1']))).toBe(false)
  })
  it('rejects reproach, medical words and long sentences', () => {
    expect(isPatientSafe('Du hast es schon wieder vergessen.')).toBe(false)
    expect(isPatientSafe('Das gehört zu deiner Demenz.')).toBe(false)
    expect(isPatientSafe(Array(25).fill('Wort').join(' ') + '.')).toBe(false)
    expect(isPatientSafe('Das war in Bremen. Es war ein sonniger Tag.')).toBe(true)
  })
})

describe('sensitive topics (§7.5)', () => {
  const people = [{ name: 'Anna Brandt', relation: 'Ehefrau' }]
  const topics: Topic[] = [
    { id: 't1', topic: 'Tod seiner Frau Anna', mode: 'gentle', gentle_reply: null },
    { id: 't2', topic: 'Der Unfall 1979', mode: 'never', gentle_reply: 'Darüber sprechen wir heute nicht.' },
  ]
  it('matches "Als Anna starb" to "Tod seiner Frau" via concepts and relations', () => {
    expect(lexicalTopicMatch('Als Anna starb, war alles still.', 'Tod seiner Frau', people)).toBe(true)
    expect(expandWithPeople('Anna kam', people)).toContain('Ehefrau')
  })
  it('does not match unrelated stories', () => {
    expect(lexicalTopicMatch('Anna trug ein schönes Kleid.', 'Tod seiner Frau', people)).toBe(false)
    expect(lexicalTopicMatch('Der Hund starb im Winter.', 'Tod seiner Frau', people)).toBe(false)
    expect(lexicalTopicMatch('Wir fuhren nach Paris.', 'Der Unfall 1979', people)).toBe(false)
  })
  it('lets "never" win over "gentle"', () => {
    const m = matchTopicsLexically('Nach dem Unfall, als Anna starb', topics, people)
    expect(m.map((t) => t.id).sort()).toEqual(['t1', 't2'])
    expect(strictest(m)?.id).toBe('t2')
  })
})

describe('first sound points at the person in the story', () => {
  it('uses the first linked or mentioned person', () => {
    const wedding: LadderMemory = { ...memory, id: 'm2', title: 'Hochzeit mit Anna', place: 'Bremen', life_area: 'family', people: [{ id: 'a', name: 'Anna Brandt', relation: 'Ehefrau', hasPhoto: false }] }
    expect(memoryLadder(wedding)[2]!.text).toBe('Es beginnt mit „An“ …')
  })
})
