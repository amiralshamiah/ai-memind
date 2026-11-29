import { describe, expect, it } from 'vitest'
import { allowedPatientPage, stageView, todaySentence } from './stage'

describe('adaptive patient mode (§11)', () => {
  it('well: full view with three tabs', () => {
    const v = stageView('well')
    expect(v).toMatchObject({ tabs: true, ask: true, evening: true, faces: true, sizeClass: 'patient-size-base' })
  })
  it('early: the same, larger', () => {
    expect(stageView('early')).toMatchObject({ tabs: true, ask: true, sizeClass: 'patient-size-large' })
  })
  it('moderate: one button and the faces, nothing else', () => {
    const v = stageView('moderate')
    expect(v).toMatchObject({ tabs: false, ask: true, faces: true, visit: false, medication: false, evening: false })
    expect(allowedPatientPage(v, 'evening')).toBe(false)
    expect(allowedPatientPage(v, 'remember')).toBe(true)
  })
  it('advanced: today only, read aloud', () => {
    const v = stageView('advanced')
    expect(v).toMatchObject({ tabs: false, ask: false, autoRead: true, visit: true })
    expect(allowedPatientPage(v, 'remember')).toBe(false)
    expect(allowedPatientPage(v, 'today')).toBe(true)
  })
  it('unknown or missing: full view', () => {
    expect(stageView(null)).toEqual(stageView('well'))
  })
  it('builds the sentence for reading aloud', () => {
    expect(todaySentence('Guten Morgen, Peter.', 'Sonntag, 29. November', 'Heute um 15 Uhr kommt Julia.')).toBe(
      'Guten Morgen, Peter. Heute ist Sonntag, 29. November. Heute um 15 Uhr kommt Julia.',
    )
  })
})
