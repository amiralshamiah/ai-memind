import { beforeAll, describe, expect, it } from 'vitest'
import { admin, callFn, newUser, signIn } from './helpers'

const MOCK_BUCKET = 'mock-voice-provider'
async function providerVoices(): Promise<string[]> {
  const { data } = await admin().storage.from(MOCK_BUCKET).list('voices', { limit: 1000 })
  return (data ?? []).map((o) => o.name.replace(/\.json$/, ''))
}

/** A circle with a subject, a guardian and two more family members (fictitious). */
async function family(name: string) {
  const users = await Promise.all(['Person', 'Tochter', 'Sohn', 'Nichte'].map((r) => newUser(`${name} ${r}`)))
  const [subject, guardian, son, niece] = await Promise.all(users.map((u) => signIn(u.email)))
  const { data } = await subject!.rpc('create_circle', { p_subject_name: `${name} Person`, p_nickname: name, p_birth_year: 1940, p_core_storage: true })
  const circleId = data as string
  const { error } = await admin().from('circle_members').insert(users.slice(1).map((u) => ({ circle_id: circleId, user_id: u.id, role: 'family' })))
  if (error) throw error
  await subject!.rpc('set_guardian', { p_circle_id: circleId, p_user_id: users[1]!.id })
  for (const key of ['family_access', 'legacy', 'ai_processing']) await subject!.rpc('set_consent', { p_circle_id: circleId, p_key: key, p_granted: true })
  return { circleId, users, subject: subject!, guardian: guardian!, son: son!, niece: niece! }
}

describe('after death: will "delete" (§12 phase 10)', () => {
  let f: Awaited<ReturnType<typeof family>>
  let voiceId: string

  beforeAll(async () => {
    f = await family('Erna')
    const { error } = await f.subject.rpc('save_will', { p_circle_id: f.circleId, p_option: 'delete', p_allowed: [], p_twin_months: 12 })
    expect(error).toBeNull()
    await f.subject.from('sealed_messages').insert({ circle_id: f.circleId, kind: 'after_death', title: 'Zum Abschied', text: 'Danke für alles.' })
    await f.subject.from('sealed_messages').insert({ circle_id: f.circleId, kind: 'date', open_on: '2030-01-01', recipient_user_id: f.users[2]!.id, title: 'Später', text: 'Noch nicht.' })
    // a cloned voice (mock provider)
    await f.subject.rpc('set_consent', { p_circle_id: f.circleId, p_key: 'voice_clone', p_granted: true })
    const path = `${f.circleId}/voice/${crypto.randomUUID()}.webm`
    await f.subject.storage.from('audio').upload(path, new Blob([new Uint8Array(2048).fill(7)], { type: 'audio/webm' }))
    expect((await callFn(f.subject, 'voice', { action: 'clone', circle_id: f.circleId, sample_paths: [path] })).status).toBe(200)
    voiceId = (await admin().from('voice_profiles').select('provider_voice_id').eq('circle_id', f.circleId).single()).data!.provider_voice_id
  })

  it('only the guardian reports; the subject can withdraw a report', async () => {
    expect((await f.son.rpc('report_death', { p_circle_id: f.circleId, p_date: '2026-11-28' })).error?.message).toBe('guardian_only')
    expect((await f.guardian.rpc('report_death', { p_circle_id: f.circleId, p_date: '2026-11-28' })).error).toBeNull()
    expect((await f.subject.rpc('withdraw_death_report', { p_circle_id: f.circleId })).error).toBeNull()
    expect((await admin().from('legacy_state').select('status').eq('circle_id', f.circleId)).data).toEqual([])
  })

  it('two confirmations apply the will; after-death messages open, others stay sealed', async () => {
    await f.guardian.rpc('report_death', { p_circle_id: f.circleId, p_date: '2026-11-28' })
    const { data: sealedBefore } = await f.son.from('sealed_messages').select('title')
    expect(sealedBefore).toEqual([])
    expect((await f.son.rpc('confirm_death', { p_circle_id: f.circleId })).data).toBe('reported')
    expect((await f.niece.rpc('confirm_death', { p_circle_id: f.circleId })).data).toBe('confirmed')
    const { data: open } = await f.son.from('sealed_messages').select('title, text')
    expect(open).toEqual([{ title: 'Zum Abschied', text: 'Danke für alles.' }])
    const { data: st } = await admin().from('legacy_state').select('applied_option, delete_after').eq('circle_id', f.circleId).single()
    expect(st!.applied_option).toBe('delete')
    expect(new Date(st!.delete_after).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000)
  })

  it('the voice is deleted at the provider; the circle stays for the 30 days of farewell', async () => {
    expect(await providerVoices()).toContain(voiceId)
    const res = await callFn(f.guardian, 'legacy', { circle_id: f.circleId, action: 'run_due' })
    expect(res.status).toBe(200)
    expect(res.body!.done).toEqual(['voice_deleted'])
    expect(await providerVoices()).not.toContain(voiceId)
    expect((await admin().from('circles').select('id').eq('id', f.circleId)).data).toHaveLength(1)
  })

  it('when the time is over, the circle is deleted completely', async () => {
    await admin().from('legacy_state').update({ delete_after: new Date(Date.now() - 60_000).toISOString() }).eq('circle_id', f.circleId)
    const res = await callFn(f.guardian, 'legacy', { circle_id: f.circleId, action: 'run_due' })
    expect(res.body!.done).toEqual(['circle_deleted'])
    expect((await admin().from('circles').select('id').eq('id', f.circleId)).data).toEqual([])
    expect((await admin().from('sealed_messages').select('id').eq('circle_id', f.circleId)).data).toEqual([])
  })
})

describe('after death: will "twin"', () => {
  let f: Awaited<ReturnType<typeof family>>

  beforeAll(async () => {
    f = await family('Kurt')
    await f.subject.from('memories').insert({ circle_id: f.circleId, title: 'Samstags in der Werkstatt', summary: 'Samstags reparierte ich Fahrräder.', quote: 'Wer was kaputt hatte, kam zu mir.', source: 'subject', source_user_id: f.users[0]!.id, trust_tag: 'remember' })
    await callFn(f.subject, 'embed-memories', { circle_id: f.circleId })
    expect((await f.subject.rpc('save_will', { p_circle_id: f.circleId, p_option: 'twin', p_allowed: [f.users[2]!.id], p_twin_months: 6 })).error).toBeNull()
    await f.guardian.rpc('report_death', { p_circle_id: f.circleId, p_date: '2026-11-27' })
    await f.son.rpc('confirm_death', { p_circle_id: f.circleId })
    await f.niece.rpc('confirm_death', { p_circle_id: f.circleId })
  })

  it('only the people the will names may talk to the twin, with the legacy notice', async () => {
    const ok = await callFn(f.son, 'twin', { circle_id: f.circleId, question: 'Was hast du samstags in der Werkstatt gemacht?' })
    expect(ok.status).toBe(200)
    expect(ok.body).toMatchObject({ legacy: true, ai_notice: true, trust: 'remember' })
    const closed = await callFn(f.niece, 'twin', { circle_id: f.circleId, question: 'Was hast du samstags gemacht?' })
    expect(closed.status).toBe(403)
    expect(closed.body!.error).toBe('twin_closed')
  })

  it('has a daily limit', async () => {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date())
    await admin().from('twin_usage').update({ questions: 20 }).eq('circle_id', f.circleId).eq('user_id', f.users[2]!.id).eq('day', day)
    const res = await callFn(f.son, 'twin', { circle_id: f.circleId, question: 'Was hast du samstags gemacht?' })
    expect(res.status).toBe(429)
    expect(res.body).toMatchObject({ error: 'twin_daily_limit', limit: 20 })
  })

  it('closes when the time in the will is over', async () => {
    await admin().from('legacy_state').update({ twin_until: new Date(Date.now() - 60_000).toISOString() }).eq('circle_id', f.circleId)
    expect((await callFn(f.son, 'twin', { circle_id: f.circleId, question: 'Was hast du gemacht?' })).status).toBe(403)
  })

  it('a will "twin" needs the consent legacy and named people', async () => {
    const g = await family('Hilde')
    expect((await g.subject.rpc('save_will', { p_circle_id: g.circleId, p_option: 'twin', p_allowed: [], p_twin_months: 6 })).error?.message).toBe('twin_needs_people')
    await g.subject.rpc('set_consent', { p_circle_id: g.circleId, p_key: 'legacy', p_granted: false })
    expect((await g.subject.rpc('save_will', { p_circle_id: g.circleId, p_option: 'archive', p_allowed: [], p_twin_months: 6 })).error?.message).toBe('consent_required')
  })
})
