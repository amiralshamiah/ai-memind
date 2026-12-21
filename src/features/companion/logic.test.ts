import { assistStep, classifyUtterance, isFiller, isRecognition } from './logic'
import { describe, expect, it } from 'vitest'
import { brainState, looksLikeQuestion, readingMs, shouldAnnounce, yourRelation } from './logic'
import { looksLikeQuestion as serverRule } from '../../../supabase/functions/_shared/ambient/digest'

describe('Begleitmodus rules', () => {
  it('detects spoken questions like the server does', () => {
    for (const t of ['Wo ist meine Brille', 'Wer war heute da?', 'Ich lege die Brille hin.', 'wann kommt Julia', 'Ja', '']) {
      expect(looksLikeQuestion(t)).toBe(serverRule(t))
    }
    expect(looksLikeQuestion('Wo ist meine Brille')).toBe(true)
    for (const q of ['ich habe vergessen habe ich gegessen oder nicht', 'habe ich heute schon gegessen', 'ich weiß nicht mehr ob ich die Tabletten genommen habe', 'Julia kommt heute oder', 'ich weiß nicht wo meine Brille ist', 'heute Mittag habe ich gegessen oder nicht', 'sag mir wer Luisa ist', 'erzähl mir von Luisa']) {
      expect(looksLikeQuestion(q), q).toBe(true)
      expect(serverRule(q), q).toBe(true)
      expect(classifyUtterance(q), q).toBe('self_question')
    }
    for (const q of ['kennst du Luisa', 'erinnerst du dich an Anna', 'hast du meine Brille gesehen']) {
      expect(looksLikeQuestion(q), q).toBe(true)
      expect(serverRule(q), q).toBe(true)
    }
    for (const q of ['wer ist das', 'Wer ist das?', 'und wer ist die da', 'wer ist die Frau', 'kenne ich den']) expect(classifyUtterance(q), q).toBe('who_is_that')
    expect(classifyUtterance('wer ist das Kind von Julia')).not.toBe('who_is_that')
    for (const s of ['Ich habe Kuchen gebacken.', 'Ich lege die Brille auf das Sideboard', 'Das Wetter ist schön heute', 'ich bin müde']) expect(looksLikeQuestion(s), s).toBe(false)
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


describe('conversation assist (automatic)', () => {
  const names = ['Peter']
  it.each([
    ['Wo ist meine Brille?', 'self_question'],
    ['Wie heißt nochmal mein Enkel?', 'self_question'],
    ['Wo ist die Brille', 'self_question'],
    ['Weißt du, wo meine Brille ist?', 'self_question'],
    ['Erinnerst du dich an die Hochzeit?', 'question_to_patient'],
    ['Peter, wann warst du in Bremen?', 'question_to_patient'],
    ['Weißt du, wer ich bin?', 'who_am_i'],
    ['Kennst du mich noch?', 'who_am_i'],
    ['Ähm …', 'filler'],
    ['Hmm, wie heißt sie noch', 'filler'],
    ['Weiß ich nicht', 'filler'],
    ['Ach ja, natürlich!', 'recognised'],
    ['Genau, die Julia', 'recognised'],
    ['Wir waren im Mai in Bremen.', 'statement'],
  ])('"%s" → %s', (text, kind) => expect(classifyUtterance(text, names)).toBe(kind))

  it('fillers and recognition', () => {
    expect(isFiller('')).toBe(true)
    expect(isFiller('Ich habe Kuchen gebacken.')).toBe(false)
    expect(isRecognition('Stimmt, das war Julia.')).toBe(true)
    expect(isRecognition('Ich weiß es nicht')).toBe(false)
  })

  it('waits for the patient first, then hints step by step, then stops', () => {
    const base = { waitingSince: 0, hesitationMs: 4000, hintEveryMs: 8000, level: 0, maxLevel: 4 }
    expect(assistStep({ ...base, now: 2000, lastHintAt: null })).toBe('wait')
    expect(assistStep({ ...base, now: 4000, lastHintAt: null })).toBe('first_hint')
    expect(assistStep({ ...base, now: 9000, lastHintAt: 4000, level: 1 })).toBe('wait')
    expect(assistStep({ ...base, now: 12_000, lastHintAt: 4000, level: 1 })).toBe('next_hint')
    expect(assistStep({ ...base, now: 99_000, lastHintAt: 4000, level: 4 })).toBe('done')
  })
})
