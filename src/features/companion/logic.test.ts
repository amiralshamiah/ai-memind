import { describe, expect, it } from 'vitest'
import { brainState, looksLikeQuestion, readingMs, shouldAnnounce, yourRelation } from './logic'
import { looksLikeQuestion as serverRule } from '../../../supabase/functions/_shared/ambient/digest'

describe('Begleitmodus rules', () => {
  it('detects spoken questions like the server does', () => {
    for (const t of ['Wo ist meine Brille', 'Wer war heute da?', 'Ich lege die Brille hin.', 'wann kommt Julia', 'Ja', '']) {
      expect(looksLikeQuestion(t)).toBe(serverRule(t))
    }
    expect(looksLikeQuestion('Wo ist meine Brille')).toBe(true)
  })
  it('says the relation in German', () => {
    expect(yourRelation('Tochter')).toBe('Deine Tochter')
    expect(yourRelation('Sohn')).toBe('Dein Sohn')
    expect(yourRelation('Freund aus der Schule')).toBe('Freund aus der Schule')
    expect(yourRelation(null)).toBeNull()
  })
  it('announces a person once per visit', () => {
    expect(shouldAnnounce(undefined, 0)).toBe(true)
    expect(shouldAnnounce(0, 5 * 60_000)).toBe(false)
    expect(shouldAnnounce(0, 11 * 60_000)).toBe(true)
  })
  it('maps stages to the brain animation', () => {
    expect(brainState('hearing')).toBe('listening')
    expect(brainState('thinking')).toBe('thinking')
    expect(brainState('speaking')).toBe('speaking')
    expect(brainState('paused')).toBe('paused')
    expect(brainState('answer')).toBe('idle')
  })
  it('gives the patient time to read', () => {
    expect(readingMs('kurz')).toBe(6000)
    expect(readingMs('eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn')).toBeGreaterThan(6000)
  })
})
