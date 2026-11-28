import { beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admin, callFn, newUser, signIn, stack } from './helpers'

const MOCK_BUCKET = 'mock-voice-provider'

async function providerVoices(): Promise<string[]> {
  const { data } = await admin().storage.from(MOCK_BUCKET).list('voices', { limit: 1000 })
  return (data ?? []).map((o) => o.name.replace(/\.json$/, ''))
}

async function profileVoiceId(circleId: string): Promise<string | null> {
  const { data } = await admin().from('voice_profiles').select('provider_voice_id').eq('circle_id', circleId).maybeSingle()
  return (data?.provider_voice_id as string | undefined) ?? null
}

async function callRaw(client: SupabaseClient, name: string, body: unknown) {
  const { data } = await client.auth.getSession()
  return fetch(`${stack().API_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${data.session!.access_token}`, apikey: stack().ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('voice clone (§6.1, §12 phase 8)', () => {
  let client: SupabaseClient
  let circleId: string

  async function uploadSamples(n = 2) {
    const paths: string[] = []
    for (let i = 0; i < n; i++) {
      const path = `${circleId}/voice/${crypto.randomUUID()}.webm`
      const { error } = await client.storage.from('audio').upload(path, new Blob([new Uint8Array(2048).fill(i + 1)], { type: 'audio/webm' }))
      if (error) throw error
      paths.push(path)
    }
    return paths
  }

  beforeAll(async () => {
    const user = await newUser('Otto Stimme')
    client = await signIn(user.email)
    const { data } = await client.rpc('create_circle', { p_subject_name: 'Otto Stimme', p_nickname: 'Otto', p_birth_year: 1946, p_core_storage: true })
    circleId = data as string
  })

  it('needs the consent voice_clone', async () => {
    const res = await callFn(client, 'voice', { action: 'clone', circle_id: circleId, sample_paths: await uploadSamples(1) })
    expect(res.status).toBe(403)
    expect(res.body!.consent).toBe('voice_clone')
  })

  it('clones at the provider, then deletes the raw samples', async () => {
    await client.rpc('set_consent', { p_circle_id: circleId, p_key: 'voice_clone', p_granted: true })
    const paths = await uploadSamples(2)
    const res = await callFn(client, 'voice', { action: 'clone', circle_id: circleId, sample_paths: paths })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ready', samples_kept: false })
    const voiceId = await profileVoiceId(circleId)
    expect(await providerVoices()).toContain(voiceId)
    const { data: left } = await admin().storage.from('audio').list(`${circleId}/voice`)
    expect((left ?? []).filter((o) => paths.some((p) => p.endsWith(o.name)))).toEqual([])
  })

  it('rejects sample paths outside the circle', async () => {
    const res = await callFn(client, 'voice', { action: 'clone', circle_id: circleId, sample_paths: ['00000000-0000-4000-b000-000000000001/voice/x.webm'] })
    expect(res.status).toBe(400)
  })

  it('"Bin das ich?" speaks only fixed phrases, marked as AI voice', async () => {
    const res = await callRaw(client, 'voice', { action: 'speak_game', circle_id: circleId, phrase: 0 })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('audio/wav')
    expect(res.headers.get('x-memind-ai-voice')).toBe('1')
    expect((await callFn(client, 'voice', { action: 'speak_game', circle_id: circleId, phrase: 99 })).status).toBe(400)
    expect((await callFn(client, 'voice', { action: 'speak', circle_id: circleId, text: 'Ich überweise das Geld.' })).status).toBe(400)
  })

  it('hints use the clone only after the subject approved it', async () => {
    const { data: before } = await client.rpc('voice_usable', { p_circle_id: circleId })
    expect(before).toBe(false)
    await client.rpc('set_voice_approval', { p_circle_id: circleId, p_approved: true })
    const { data: after } = await client.rpc('voice_usable', { p_circle_id: circleId })
    expect(after).toBe(true)
  })

  it('Done when: revoking voice_clone deletes the provider voice', async () => {
    const voiceId = await profileVoiceId(circleId)
    expect(await providerVoices()).toContain(voiceId)
    await client.rpc('set_consent', { p_circle_id: circleId, p_key: 'voice_clone', p_granted: false })
    // from now on the voice is never used, even before the provider call
    expect((await callFn(client, 'voice', { action: 'speak_game', circle_id: circleId, phrase: 1 })).status).toBe(403)
    const res = await callFn(client, 'voice', { action: 'purge', circle_id: circleId })
    expect(res.body).toEqual({ deleted: true })
    expect(await providerVoices()).not.toContain(voiceId)
    expect(await profileVoiceId(circleId)).toBeNull()
    const { data: audit } = await admin().from('audit_log').select('action').eq('circle_id', circleId).eq('action', 'voice.provider_deleted')
    expect(audit).toHaveLength(1)
  })

  it('a full circle delete removes the provider voice too', async () => {
    await client.rpc('set_consent', { p_circle_id: circleId, p_key: 'voice_clone', p_granted: true })
    await callFn(client, 'voice', { action: 'clone', circle_id: circleId, sample_paths: await uploadSamples(1) })
    const voiceId = await profileVoiceId(circleId)
    expect(await providerVoices()).toContain(voiceId)
    const res = await callFn(client, 'delete-circle', { circle_id: circleId, confirm_name: 'Otto Stimme' })
    expect(res.status).toBe(200)
    expect(await providerVoices()).not.toContain(voiceId)
  })
})

describe('digital twin "Was würde er sagen?" (§8.5)', () => {
  let subject: SupabaseClient
  let circleId: string

  beforeAll(async () => {
    const user = await newUser('Hans Kopie')
    subject = await signIn(user.email)
    const { data } = await subject.rpc('create_circle', { p_subject_name: 'Hans Kopie', p_nickname: 'Hans', p_birth_year: 1944, p_core_storage: true })
    circleId = data as string
    await subject.rpc('set_consent', { p_circle_id: circleId, p_key: 'ai_processing', p_granted: true })
    const rows: [string, string, string | null, string, boolean][] = [
      ['Samstags in der Werkstatt', 'Samstags reparierte ich Fahrräder für die Nachbarskinder.', 'Wer was kaputt hatte, kam zu mir in die Werkstatt.', 'remember', false],
      ['Sonntagsbraten bei Oma', 'Bei Oma gab es sonntags Braten mit Rotkohl.', null, 'told', false],
      ['Geheimes Sparbuch', 'Ich hatte ein geheimes Sparbuch bei der Sparkasse.', null, 'remember', true],
    ]
    for (const [title, summary, quote, trust_tag, hidden] of rows) {
      const { error } = await subject.from('memories').insert({ circle_id: circleId, title, summary, quote, source: 'subject', source_user_id: user.id, trust_tag, hidden_from_family: hidden })
      if (error) throw error
    }
    await callFn(subject, 'embed-memories', { circle_id: circleId })
  })

  it('every answer carries a trust label and the AI notice', async () => {
    const res = await callFn(subject, 'twin', { circle_id: circleId, question: 'Was hast du samstags in der Werkstatt gemacht?' })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ trust: 'remember', ai_notice: true, kind: 'answer' })
    expect(res.body!.answer).toContain('Werkstatt')
    const told = await callFn(subject, 'twin', { circle_id: circleId, question: 'Was gab es sonntags bei Oma zu essen?' })
    expect(told.body).toMatchObject({ trust: 'told', ai_notice: true })
    const none = await callFn(subject, 'twin', { circle_id: circleId, question: 'Welches Auto fuhr er 1990?' })
    expect(none.body).toMatchObject({ trust: 'unknown', answer: 'Das weiß ich nicht.', ai_notice: true })
  })

  it('never decides for the person', async () => {
    const res = await callFn(subject, 'twin', { circle_id: circleId, question: 'Würde er ins Pflegeheim umziehen wollen?' })
    expect(res.body).toMatchObject({ kind: 'no_decision', trust: 'unknown', ai_notice: true })
  })

  it('needs ai_processing', async () => {
    await subject.rpc('set_consent', { p_circle_id: circleId, p_key: 'ai_processing', p_granted: false })
    expect((await callFn(subject, 'twin', { circle_id: circleId, question: 'Was mochtest du?' })).status).toBe(403)
    await subject.rpc('set_consent', { p_circle_id: circleId, p_key: 'ai_processing', p_granted: true })
  })

  it('family never gets hidden memories through the twin', async () => {
    const julia = await signIn('julia.brandt@demo.memind.test')
    const own = await callFn(julia, 'twin', { circle_id: circleId, question: 'Was weißt du über das Sparbuch?' })
    expect(own.status).toBe(403) // not in this circle
    const demo = await callFn(julia, 'twin', { circle_id: '00000000-0000-4000-b000-000000000001', question: 'Was war mit den Schulden nach dem Hausbau?' })
    expect(demo.status).toBe(200)
    expect(demo.body!.answer).not.toMatch(/Schulden/)
    expect(demo.body!.ai_notice).toBe(true)
  })
})
