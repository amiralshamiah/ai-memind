import { describe, expect, it } from 'vitest'
import { DRIFT_QUESTIONS as BROWSER } from './driftQuestionList'
import { DRIFT_QUESTIONS as SERVER } from '../../../supabase/functions/_shared/drift/questions'
import { canDecide, groupRules, lastReviewed, type Rule } from './logic'

const rule = (id: string, status: Rule['status'], extra: Partial<Rule> = {}): Rule => ({
  id, text: id, status, source: 'ai', note: null, evidence_memory_ids: [], reviewed_at: null, on_behalf: false, created_at: `2026-11-0${id}`, ...extra,
})

describe('constitution screen logic', () => {
  it('groups by status, oldest proposal first', () => {
    const g = groupRules([rule('3', 'proposed'), rule('1', 'proposed'), rule('2', 'confirmed'), rule('4', 'rejected'), rule('5', 'not_always')])
    expect(g.proposed.map((r) => r.id)).toEqual(['1', '3'])
    expect(g.confirmed.map((r) => r.id)).toEqual(['2'])
    expect(g.rejected).toHaveLength(1)
    expect(g.not_always).toHaveLength(1)
  })
  it('only the subject or the active guardian decides', () => {
    const base = { is_guardian: false, guardianship_active: false, locked: false }
    expect(canDecide({ ...base, role: 'subject' })).toBe(true)
    expect(canDecide({ ...base, role: 'family' })).toBe(false)
    expect(canDecide({ ...base, role: 'family', is_guardian: true })).toBe(false)
    expect(canDecide({ ...base, role: 'family', is_guardian: true, guardianship_active: true })).toBe(true)
    expect(canDecide({ ...base, role: 'doctor' })).toBe(false)
    expect(canDecide({ ...base, role: 'subject', locked: true })).toBe(false)
  })
  it('finds the last review', () => {
    expect(lastReviewed([rule('1', 'confirmed', { reviewed_at: '2026-11-01' }), rule('2', 'rejected', { reviewed_at: '2026-11-20' }), rule('3', 'proposed')])).toBe('2026-11-20')
    expect(lastReviewed([rule('1', 'proposed')])).toBeNull()
  })
})


describe('drift questions (§7.7)', () => {
  it('the browser asks exactly the questions the server compares', () => {
    expect([...BROWSER]).toEqual([...SERVER])
  })
})
