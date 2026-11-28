import { describe, expect, it } from 'vitest'
import { applyFilters, canEditMemory, NO_FILTERS, sortForLibrary, type Memory } from './types'

const m = (over: Partial<Memory>): Memory => ({
  id: Math.random().toString(),
  title: 't',
  summary: null,
  quote: null,
  place: null,
  when_text: null,
  life_area: 'school',
  feeling: null,
  source: 'subject',
  source_user_id: 'u1',
  trust_tag: 'remember',
  hidden_from_family: false,
  pinned: false,
  created_at: '2026-01-01',
  memory_people: [],
  ...over,
})

describe('library helpers', () => {
  it('filters by area, trust, person, pinned and hidden', () => {
    const items = [m({ life_area: 'work' }), m({ trust_tag: 'told' }), m({ memory_people: [{ person_id: 'p1' }] }), m({ pinned: true }), m({ hidden_from_family: true })]
    expect(applyFilters(items, { ...NO_FILTERS, area: 'work' })).toHaveLength(1)
    expect(applyFilters(items, { ...NO_FILTERS, trust: 'told' })).toHaveLength(1)
    expect(applyFilters(items, { ...NO_FILTERS, person: 'p1' })).toHaveLength(1)
    expect(applyFilters(items, { ...NO_FILTERS, pinned: true })).toHaveLength(1)
    expect(applyFilters(items, { ...NO_FILTERS, hidden: true })).toHaveLength(1)
    expect(applyFilters(items, NO_FILTERS)).toHaveLength(5)
  })
  it('puts pinned first, then newest', () => {
    const sorted = sortForLibrary([m({ id: 'old', created_at: '2020' }), m({ id: 'new', created_at: '2026' }), m({ id: 'pin', pinned: true, created_at: '2000' })])
    expect(sorted.map((x) => x.id)).toEqual(['pin', 'new', 'old'])
  })
  it('lets family edit only their own entries', () => {
    expect(canEditMemory({ source_user_id: 'x' }, 'subject', 'u1')).toBe(true)
    expect(canEditMemory({ source_user_id: 'u1' }, 'family', 'u1')).toBe(true)
    expect(canEditMemory({ source_user_id: 'x' }, 'family', 'u1')).toBe(false)
  })
})
