import { describe, expect, it } from 'vitest'
import { admin, callFn, signIn } from './helpers'

// PROTOTYP Begleitmodus: digest of the day's protocol and direct answers from it.
const CIRCLE = '00000000-0000-4000-b000-000000000001'

describe('Begleitmodus (prototype)', () => {
  it('the digest turns the protocol into memories once; questions answer directly from it', async () => {
    const a = admin()
    await a.from('patient_settings').update({ ambient_enabled: true }).eq('circle_id', CIRCLE)
    const peter = await signIn('peter.brandt@demo.memind.test')
    const { error } = await peter.from('ambient_segments').insert({ circle_id: CIRCLE, kind: 'speech', transcript: 'Der Schlüssel hängt am Haken neben der Haustür.' })
    expect(error).toBeNull()

    const first = await callFn(peter, 'ambient', { action: 'digest', circle_id: CIRCLE })
    expect(first.status).toBe(200)
    expect(first.body!.memories).toBeGreaterThan(0)
    const again = await callFn(peter, 'ambient', { action: 'digest', circle_id: CIRCLE })
    expect(again.body).toEqual({ memories: 0, segments: 0 }) // idempotent

    const { data: mem } = await a.from('memories').select('title, summary, source, trust_tag').eq('circle_id', CIRCLE).eq('source', 'ambient')
    expect(mem!.some((m) => m.summary?.includes('Schlüssel hängt am Haken') && m.trust_tag === 'told')).toBe(true)

    const res = await callFn(peter, 'hints', { action: 'ask', circle_id: CIRCLE, question: 'Wo hängt der Schlüssel?' })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ from_protocol: true, max_level: 1 })
    expect(JSON.stringify(res.body!.steps)).toContain('Schlüssel hängt am Haken')
  })

  it('"Wo sind meine Zigaretten?" finds the newest photo that showed the pack', async () => {
    const a = admin()
    const peter = await signIn('peter.brandt@demo.memind.test')
    await a.from('ambient_segments').insert({ circle_id: CIRCLE, kind: 'photo', at: new Date(Date.now() - 120_000).toISOString(), objects: [{ name: 'Zigarettenschachtel', place: 'im Flur auf der Kommode' }] })
    await a.from('ambient_segments').insert({ circle_id: CIRCLE, kind: 'photo', at: new Date(Date.now() - 30_000).toISOString(), objects: [{ name: 'Zigarettenschachtel', place: 'auf dem Wohnzimmertisch neben der Tasse' }] })
    const res = await callFn(peter, 'hints', { action: 'ask', circle_id: CIRCLE, question: 'Wo sind meine Zigaretten?' })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ from_protocol: true, max_level: 1 })
    expect(JSON.stringify(res.body!.steps)).toContain('auf dem Wohnzimmertisch neben der Tasse')
  })

  it('"Wer ist Julia?" is answered from the close person\'s record, even misspelled', async () => {
    const peter = await signIn('peter.brandt@demo.memind.test')
    for (const q of ['wer ist Julia', 'wer ist Julja']) {
      const res = await callFn(peter, 'hints', { action: 'ask', circle_id: CIRCLE, question: q })
      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({ from_people: true, max_level: 1 })
      expect(JSON.stringify(res.body!.steps)).toMatch(/Julia (ist|war) deine/)
    }
    // someone who declined is never named
    const no = await callFn(peter, 'hints', { action: 'ask', circle_id: CIRCLE, question: 'wer ist Ayşe' })
    expect(no.body).not.toMatchObject({ from_people: true })
  })

  it('photo descriptions need a model with vision (the local mock has none)', async () => {
    const peter = await signIn('peter.brandt@demo.memind.test')
    const { data: seg } = await peter.from('ambient_segments').insert({ circle_id: CIRCLE, kind: 'photo', storage_path: `${CIRCLE}/ambient/none.jpg` }).select('id').single()
    const res = await callFn(peter, 'ambient', { action: 'describe', segment_id: seg!.id })
    expect(res.body).toMatchObject({ description: null, reason: 'no_vision' })
  })

  it('family may digest, the doctor may not', async () => {
    const thomas = await signIn('thomas.brandt@demo.memind.test')
    expect((await callFn(thomas, 'ambient', { action: 'digest', circle_id: CIRCLE })).status).toBe(200)
    const doctor = await signIn('dr.keller@demo.memind.test')
    expect((await callFn(doctor, 'ambient', { action: 'digest', circle_id: CIRCLE })).status).toBe(403)
  })
})
