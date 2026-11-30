import { describe, expect, it } from 'vitest'
import { findObject } from './objects'

const s = (at: string, name: string, place: string) => ({ at, objects: [{ name, place }] })

describe('findObject', () => {
  it('finds a compound name from a short question word', () => {
    const r = findObject('Wo sind meine Zigaretten?', [s('2026-11-30T10:00:00Z', 'Zigarettenschachtel', 'auf dem Tisch neben der Tasse')])
    expect(r?.place).toBe('auf dem Tisch neben der Tasse')
  })
  it('the newest sighting wins', () => {
    const r = findObject('Wo ist meine Brille', [s('2026-11-30T09:00:00Z', 'Brille', 'im Bad'), s('2026-11-30T11:00:00Z', 'Lesebrille', 'auf dem Sideboard')])
    expect(r?.place).toBe('auf dem Sideboard')
  })
  it('ignores questions that are not about a place, and unknown things', () => {
    expect(findObject('Wer ist Julia?', [s('2026-11-30T10:00:00Z', 'Julia', 'da')])).toBeNull()
    expect(findObject('Wo ist mein Schlüssel?', [s('2026-11-30T10:00:00Z', 'Brille', 'im Bad')])).toBeNull()
  })
})
