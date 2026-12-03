import { describe, expect, it } from 'vitest'
import { pickQuote, appointmentIntent, appointmentText, didText, feelingIntent, feelingText, medicationIntent, medicationText, orientationIntent, orientationText, relevant, todayIntent, visitorsText } from './daily'

const now = new Date('2026-12-02T17:05:00Z') // Wednesday 18:05 in Berlin

describe('everyday questions', () => {
  it('orientation', () => {
    expect(orientationIntent('welcher Tag ist heute')).toBe('day')
    expect(orientationIntent('was für ein Datum haben wir heute')).toBe('date')
    expect(orientationIntent('wie spät ist es')).toBe('time')
    expect(orientationIntent('wo ist meine Brille')).toBeNull()
    expect(orientationText('day', now)).toBe('Heute ist Mittwoch, der 2. Dezember 2026.')
    expect(orientationText('time', now)).toBe('Es ist 18:05 Uhr, Mittwoch.')
  })
  it('appointments', () => {
    expect(appointmentIntent('wann kommt Julia')).toEqual({ doctor: false, person: 'julia' })
    expect(appointmentIntent('wann muss ich zum Arzt')).toEqual({ doctor: true, person: null })
    expect(appointmentIntent('habe ich heute einen Termin')).toEqual({ doctor: false, person: null })
    expect(appointmentIntent('wer ist Julia')).toBeNull()
    const list = [
      { title: 'Julia kommt zum Kaffee', kind: 'visit', starts_at: '2026-12-03T14:00:00Z', person_name: 'Julia Brandt', notes: 'Bringt Kuchen mit' },
      { title: 'Termin bei Dr. Keller', kind: 'doctor', starts_at: '2026-12-05T09:00:00Z', person_name: null, notes: null },
    ]
    expect(appointmentText(list, { doctor: false, person: 'julia' }, now)).toBe('Morgen um 15:00 Uhr: Julia kommt zum Kaffee. Bringt Kuchen mit.')
    expect(appointmentText(list, { doctor: true, person: null }, now)).toBe('Am Samstag, 5. Dezember um 10:00 Uhr: Termin bei Dr. Keller.')
    expect(appointmentText([], { doctor: true, person: null }, now)).toBe('Ein Arzttermin ist nicht eingetragen.')
  })
  it('medication', () => {
    expect(medicationIntent('habe ich meine Tabletten schon genommen')).toBe('taken')
    expect(medicationIntent('welche Tabletten muss ich nehmen')).toBe('which')
    const meds = [{ id: 'b', name: 'Blutdrucktablette', dose: '1 Tablette', times: ['08:00:00', '20:00:00'] }, { id: 'v', name: 'Vitamin D', dose: null, times: ['08:00:00'] }]
    expect(medicationText('which', meds, [], now)).toBe('Blutdrucktablette (1 Tablette) um 08:00 und 20:00 Uhr; Vitamin D um 08:00 Uhr.')
    const ev = [{ medication_id: 'b', due_at: '2026-12-02T07:00:00Z', confirmed_at: '2026-12-02T07:12:00Z' }]
    expect(medicationText('taken', meds, ev, now)).toBe('Blutdrucktablette (08:00 Uhr): bestätigt um 08:12 Uhr. Vitamin D (08:00 Uhr): noch nicht bestätigt.')
  })
  it('today and feelings', () => {
    expect(todayIntent('war heute jemand hier')).toBe('visitors')
    expect(todayIntent('was habe ich heute gemacht')).toBe('did')
    expect(visitorsText([{ name: 'Julia', at: '2026-12-02T09:20:00Z' }])).toBe('Heute war da: Julia (um 10:20 Uhr).')
    expect(didText([{ at: '2026-12-02T07:00:00Z', text: 'Ich habe gefrühstückt.' }])).toBe('Heute: um 08:00 Uhr – Ich habe gefrühstückt.')
    expect(feelingIntent('ich habe Angst')).toBe(true)
    expect(feelingIntent('ich weiß nicht mehr wo ich bin')).toBe(true)
    expect(feelingText('Peter, atme ruhig und ruf Julia an.', 'Julia')).toBe('Peter, atme ruhig und ruf Julia an.')
    expect(feelingText(null, 'Julia')).toBe('Du bist nicht allein. Atme ruhig ein und aus. Julia ist für dich da – ruf gern an.')
  })
  it('relevance: no answer from an unrelated memory', () => {
    expect(relevant('habe ich heute schon gegessen', 'Ich habe gerade gefrühstückt, Brot mit Käse.')).toBe(true)
    expect(relevant('habe ich heute schon gegessen', 'Ich habe meine Morgentabletten genommen.')).toBe(false)
    expect(relevant('wo habe ich früher gearbeitet', 'Mit 17 begann Peter eine Lehre als Schiffbauer bei der Werft.', 'work')).toBe(true)
    expect(relevant('wann habe ich geheiratet', 'Peter und Anna heirateten im Mai 1972.')).toBe(true)
    expect(relevant('wer hat mir in der Schule sein Butterbrot geschenkt', 'Nach dem Hausbau hatte Peter Schulden.')).toBe(false)
    expect(relevant('wer hat mir in der Schule sein Butterbrot geschenkt', 'In der Volksschule in Bremen saß Michael neben Peter.')).toBe(true)
    expect(relevant('wo ist meine Brille', 'Ich lege meine Brille auf das Sideboard.')).toBe(true)
    expect(relevant('was gab es sonntags bei Oma', 'Jeden Sonntag gab es bei der Großmutter Braten mit Rotkohl.')).toBe(true)
  })
  it('protocol answers keep only the quote that answers', () => {
    const sum = 'Um 9:12 Uhr hast du gesagt: „Ich habe gefrühstückt.“ „Ich lege meine Brille auf das Sideboard.“'
    expect(pickQuote('wo ist meine Brille', sum)).toBe('Um 9:12 Uhr hast du gesagt: „Ich lege meine Brille auf das Sideboard.“')
    expect(pickQuote('habe ich gegessen', sum)).toBe('Um 9:12 Uhr hast du gesagt: „Ich habe gefrühstückt.“')
  })
})
