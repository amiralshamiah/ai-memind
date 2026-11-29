// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { buildDigest, looksLikeQuestion, type Segment } from './digest.ts'

const seg = (id: string, at: string, extra: Partial<Segment>): Segment => ({ id, kind: 'speech', at, transcript: null, is_question: false, people: [], description: null, ...extra })
const people = [{ id: 'julia', name: 'Julia Brandt', relation: 'Tochter' }, { id: 'thomas', name: 'Thomas Brandt', relation: 'Sohn' }]

describe('Begleitmodus digest', () => {
  it('recognises spoken questions', () => {
    expect(looksLikeQuestion('Wo ist meine Brille')).toBe(true)
    expect(looksLikeQuestion('Wer war heute da?')).toBe(true)
    expect(looksLikeQuestion('Ich lege die Brille auf das Sideboard.')).toBe(false)
    expect(looksLikeQuestion('Wo')).toBe(false)
  })
  it('one memory per visit: Julia seen several times within 30 minutes is one visit', () => {
    const d = buildDigest([
      seg('a', '2026-11-29T13:32:00Z', { kind: 'presence', people: ['julia'] }),
      seg('b', '2026-11-29T13:45:00Z', { kind: 'photo', people: ['julia'] }),
      seg('c', '2026-11-29T16:00:00Z', { kind: 'presence', people: ['julia', 'unknown-id'] }),
    ], people)
    const visits = d.filter((x) => x.title === 'Julia war da')
    expect(visits).toHaveLength(2)
    expect(visits[0]).toMatchObject({ summary: 'Julia (Tochter) war am 29.11.2026 um 14:32 Uhr bei dir.', people: ['julia'], segment_ids: ['a', 'b'] })
  })
  it('things said become one memory per conversation; questions do not', () => {
    const d = buildDigest([
      seg('s1', '2026-11-29T11:18:00Z', { transcript: 'Ich lege meine Brille auf das Sideboard' }),
      seg('s2', '2026-11-29T11:20:00Z', { transcript: 'neben das grüne Buch' }),
      seg('q', '2026-11-29T11:21:00Z', { transcript: 'Wo ist meine Brille?', is_question: true }),
      seg('s3', '2026-11-29T15:00:00Z', { transcript: 'Der Kuchen war gut' }),
    ], people)
    const said = d.filter((x) => x.title.startsWith('Gesagt'))
    expect(said).toHaveLength(2)
    expect(said[0]!.summary).toBe('Um 12:18 Uhr hast du gesagt: „Ich lege meine Brille auf das Sideboard“ „neben das grüne Buch“')
    expect(said[0]!.segment_ids).toEqual(['s1', 's2'])
  })
  it('objects on photos become "where is" memories', () => {
    const d = buildDigest([seg('p', '2026-11-29T11:18:00Z', { kind: 'photo', objects: [{ name: 'Brille', place: 'auf dem Sideboard neben dem grünen Buch' }, { name: '', place: 'x' }] })], people)
    expect(d.filter((x) => x.title.startsWith('Wo:'))).toEqual([
      expect.objectContaining({ title: 'Wo: Brille', summary: 'Brille lag um 12:18 Uhr auf dem Sideboard neben dem grünen Buch.' }),
    ])
  })
  it('described photos name who was there', () => {
    const d = buildDigest([seg('p', '2026-11-29T11:18:00Z', { kind: 'photo', description: 'Eine Lesebrille liegt auf dem Sideboard.', people: ['thomas'] })], people)
    expect(d.find((x) => x.title === 'Foto um 12:18')!.summary).toBe('Um 12:18 Uhr: Eine Lesebrille liegt auf dem Sideboard. Dabei: Thomas.')
  })
})
