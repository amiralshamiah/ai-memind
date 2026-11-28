import { describe, expect, it } from 'vitest'
import { dayPart, formatPatientDate } from './greeting'

const at = (h: number) => new Date(2026, 10, 28, h, 0)

describe('dayPart', () => {
  it('greets by time of day', () => {
    expect(dayPart(at(7))).toBe('morning')
    expect(dayPart(at(11))).toBe('day')
    expect(dayPart(at(17))).toBe('day')
    expect(dayPart(at(18))).toBe('evening')
    expect(dayPart(at(2))).toBe('evening')
  })
})

describe('formatPatientDate', () => {
  it('formats the date in German', () => {
    expect(formatPatientDate(at(9))).toBe('Samstag, 28. November')
  })
})
