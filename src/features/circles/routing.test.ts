import { describe, expect, it } from 'vitest'
import { areaPath, canOpenArea, defaultAreaFor, homeDestination } from './routing'
import type { MyCircle } from './types'

const circle = (over: Partial<MyCircle> = {}): MyCircle => ({
  circle_id: 'c1',
  subject_name: 'Peter Brandt',
  nickname: 'Peter',
  disease_stage: 'early',
  role: 'subject',
  is_guardian: false,
  guardianship_active: false,
  locked: false,
  has_patient_pin: true,
  ...over,
})

describe('homeDestination', () => {
  it('shows the empty state without circles', () => {
    expect(homeDestination([])).toEqual({ kind: 'empty' })
  })
  it('redirects to the area of the only circle', () => {
    expect(homeDestination([circle()])).toEqual({ kind: 'redirect', to: '/c/c1/me' })
    expect(homeDestination([circle({ role: 'family' })])).toEqual({ kind: 'redirect', to: '/c/c1/family' })
    expect(homeDestination([circle({ role: 'doctor' })])).toEqual({ kind: 'redirect', to: '/c/c1/doctor' })
  })
  it('shows a picker for several circles', () => {
    expect(homeDestination([circle(), circle({ circle_id: 'c2', role: 'family' })])).toEqual({ kind: 'picker' })
  })
})

describe('area access', () => {
  it('lets only the subject open patient mode', () => {
    expect(canOpenArea('subject', 'patient')).toBe(true)
    expect(canOpenArea('family', 'patient')).toBe(false)
    expect(canOpenArea('doctor', 'patient')).toBe(false)
  })
  it('keeps a doctor in the doctor area only', () => {
    expect(canOpenArea('doctor', 'doctor')).toBe(true)
    expect(canOpenArea('doctor', 'family')).toBe(false)
    expect(canOpenArea('doctor', 'subject')).toBe(false)
  })
  it('keeps family out of the subject area', () => {
    expect(canOpenArea('family', 'subject')).toBe(false)
  })
  it('builds paths', () => {
    expect(areaPath('x', 'patient')).toBe('/c/x/patient')
    expect(defaultAreaFor('family')).toBe('family')
  })
})
