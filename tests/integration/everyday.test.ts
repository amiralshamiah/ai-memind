// Everyday questions of people with memory loss, as they are spoken (no "?"). Each has the right answer
// for a realistic morning in the protocol (fictitious), or null when nothing is stored ("I don't know" is right).
import { writeFileSync } from 'node:fs'
import { afterAll, expect, it } from 'vitest'
import { admin, callFn, signIn } from './helpers'
import { classifyUtterance } from '../../src/features/companion/logic'

const CIRCLE = '00000000-0000-4000-b000-000000000001'
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()

const Q: [string, string, RegExp | null][] = [
  ['Orientierung', 'welcher Tag ist heute', /^Heute ist (Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag), der/],
  ['Orientierung', 'was für ein Datum haben wir heute', /^Heute ist .+ \d{4}\.$/],
  ['Orientierung', 'wie spät ist es', /^Es ist \d{2}:\d{2} Uhr/],
  ['Termine', 'wann kommt Julia', /Morgen um 15:00 Uhr: Julia kommt zum Kaffee/],
  ['Termine', 'habe ich heute einen Termin', /Julia kommt zum Kaffee/],
  ['Termine', 'wann muss ich zum Arzt', /Dr\. Keller/],
  ['Medikamente', 'habe ich meine Tabletten schon genommen', /Blutdrucktablette|keine Einnahme fällig/],
  ['Medikamente', 'welche Tabletten muss ich nehmen', /Blutdrucktablette .*Vitamin D/],
  ['Gegenstände', 'wo ist meine Brille', /^Um \d{2}:\d{2} Uhr hast du gesagt: „Ich lege meine Brille auf das Sideboard/],
  ['Gegenstände', 'wo sind meine Schlüssel', /Schale im Flur/],
  ['Gegenstände', 'wo ist mein Portemonnaie', null],
  ['Menschen', 'wer ist Julia', /Tochter/],
  ['Menschen', 'kennst du Thomas', /Sohn/],
  ['Menschen', 'wer ist Anna', /Ehefrau/],
  ['Menschen', 'wer ist Michael', /Schulfreund/],
  ['Heute', 'habe ich heute schon gegessen', /„Ich habe gerade gefrühstückt/],
  ['Heute', 'wer hat heute angerufen', /Julia hat angerufen/],
  ['Heute', 'war heute jemand hier', /Julia/],
  ['Heute', 'was habe ich heute gemacht', /gefrühstückt.*spazieren|spazieren/],
  ['Lebensgeschichte', 'wo habe ich früher gearbeitet', /Werft|Schiffbauer/],
  ['Lebensgeschichte', 'wann habe ich geheiratet', /1972|Mai/],
  ['Lebensgeschichte', 'wo haben Anna und ich geheiratet', /Stephanikirche|Bremen/],
  ['Lebensgeschichte', 'was gab es sonntags bei Oma', /Braten|Rotkohl/],
  // Michael has not consented yet: a memory with him is never used, so "I don't know" is right
  ['Lebensgeschichte', 'wer hat mir in der Schule sein Butterbrot geschenkt', null],
  ['Alltag', 'was soll ich jetzt machen', null],
  ['Alltag', 'was steht heute noch an', /Julia kommt zum Kaffee|kein Termin/],
  ['Gefühle', 'ich habe Angst', /Atme ruhig/],
  ['Gefühle', 'ich weiß nicht mehr wo ich bin', /Atme ruhig/],
  ['Wiederholung', 'wo ist meine Brille', /Sideboard/],
  ['Wiederholung', 'wer ist Julia', /Tochter/],
]

afterAll(async () => {
  const a = admin()
  await a.from('memories').delete().eq('circle_id', CIRCLE).eq('source', 'ambient')
  await a.from('ambient_segments').delete().eq('circle_id', CIRCLE)
})

it('answers everyday questions from stored data, and never with an unrelated memory', async () => {
  const a = admin()
  for (const [m, t] of [
    [12, 'Ich habe gerade gefrühstückt, Brot mit Käse und Kaffee.'],
    [10, 'Julia hat angerufen, sie kommt morgen zum Kaffee.'],
    [8, 'Ich lege meine Brille auf das Sideboard neben das grüne Buch.'],
    [6, 'Ich habe meine Morgentabletten genommen.'],
    [4, 'Ich gehe jetzt eine Runde spazieren im Garten.'],
  ] as const) await a.from('ambient_segments').insert({ circle_id: CIRCLE, kind: 'speech', at: ago(m), transcript: t })
  await a.from('ambient_segments').insert({ circle_id: CIRCLE, kind: 'presence', at: ago(7), people: ['00000000-0000-4000-c000-000000000002'] })
  await a.from('ambient_segments').insert({ circle_id: CIRCLE, kind: 'photo', at: ago(3), objects: [{ name: 'Schlüssel', place: 'in der Schale im Flur' }] })

  const peter = await signIn('peter.brandt@demo.memind.test')
  await callFn(peter, 'ambient', { action: 'digest', circle_id: CIRCLE })
  const out = []
  const pause = () => new Promise((r) => setTimeout(r, 1100))
  for (const [cat, q, want] of Q) {
    await pause()
    const kind = classifyUtterance(q, ['Julia', 'Thomas', 'Anna', 'Michael'])
    const res = await callFn(peter, 'hints', { action: 'ask', circle_id: CIRCLE, question: q })
    let body = (res.body ?? {}) as { request_id?: string; status?: string; level?: number; max_level?: number; steps?: { text: string }[] }
    // graded hints start vague on purpose: follow them to the answer
    while (body.status === 'open' && body.request_id && (body.level ?? 1) < (body.max_level ?? 1)) {
      await pause()
      body = (await callFn(peter, 'hints', { action: 'next', request_id: body.request_id })).body as typeof body
    }
    const all = (body.steps ?? []).map((s) => s.text).join(' ')
    const answered = body.status === 'open'
    const correct = want ? answered && want.test(all) : !answered
    out.push({ cat, q, kind, heard: !['statement', 'filler', 'recognised'].includes(kind), status: body.status, answer: all, correct, wrong: answered && !correct })
  }
  if (process.env.SIM_OUT) writeFileSync(process.env.SIM_OUT, JSON.stringify(out, null, 1))
  const failed = out.filter((r) => !r.correct || !r.heard).map((r) => `${r.q} → ${r.answer || r.status}`)
  expect(out.filter((r) => r.wrong), 'no answer from an unrelated memory').toEqual([])
  expect(failed, failed.join('\n')).toEqual([])
}, 600_000)
