import { describe, expect, it } from 'vitest'
import { groupPeople, initials } from './types'

describe('relationship map', () => {
  it('groups in a fixed order and drops empty groups', () => {
    const g = groupPeople([
      { name: 'Michael', relation_group: 'friends' },
      { name: 'Thomas', relation_group: 'family' },
      { name: 'Julia', relation_group: 'family' },
      { name: 'Anna', relation_group: 'partner' },
    ])
    expect(g.map((x) => x.group)).toEqual(['partner', 'family', 'friends'])
    expect(g[1]?.people.map((p) => p.name)).toEqual(['Julia', 'Thomas'])
  })
  it('makes initials', () => {
    expect(initials('Julia Brandt')).toBe('JB')
    expect(initials('Ayşe')).toBe('A')
  })
})
