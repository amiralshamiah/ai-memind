import { describe, expect, it } from 'vitest'
import { hhmm, localInputToIso, relativeDay } from './time'

describe('Berlin time helpers', () => {
  it('turns a local input into the right instant (winter and summer)', () => {
    expect(localInputToIso('2026-12-01T15:00')).toBe('2026-12-01T14:00:00.000Z')
    expect(localInputToIso('2026-07-01T15:00')).toBe('2026-07-01T13:00:00.000Z')
  })
  it('knows today and tomorrow in Berlin', () => {
    const now = new Date('2026-11-28T22:30:00Z') // 23:30 in Berlin
    expect(relativeDay('2026-11-28T22:45:00Z', now)).toBe('today')
    expect(relativeDay('2026-11-29T10:00:00Z', now)).toBe('tomorrow')
    expect(relativeDay('2026-12-05T10:00:00Z', now)).toBeNull()
  })
  it('formats times', () => expect(hhmm('08:00:00')).toBe('08:00'))
})
