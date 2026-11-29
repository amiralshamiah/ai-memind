import { describe, expect, it } from 'vitest'
import { isRunning, periodDates, totalHints } from './types'

describe('report periods', () => {
  it('labels a week Monday to Sunday and a month by name', () => {
    expect(periodDates({ period: 'week', period_start: '2026-11-23', period_end: '2026-11-30' })).toEqual({ from: '23. Nov.', to: '29. Nov. 2026' })
    expect(periodDates({ period: 'month', period_start: '2026-11-01', period_end: '2026-12-01' })).toEqual({ month: 'November 2026' })
  })
  it('knows whether a period is still running', () => {
    const today = new Date(2026, 10, 29)
    expect(isRunning({ period_end: '2026-11-30' }, today)).toBe(true)
    expect(isRunning({ period_end: '2026-11-23' }, today)).toBe(false)
  })
  it('adds the hint kinds', () => {
    expect(totalHints({ days: 7, days_with_use: 1, hints: { question: 2, person: 1, evening: 3 }, interviews: 0, new_memories: 0, visits: 0, doctor_appointments: 0, medications: { recorded: 0, confirmed: 0 } })).toBe(6)
  })
})
