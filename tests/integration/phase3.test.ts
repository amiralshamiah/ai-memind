import { beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admin, callFn, newUser, signIn } from './helpers'

async function setup(consents: string[]) {
  const user = await newUser('Walter Probe')
  const client = await signIn(user.email)
  const { data, error } = await client.rpc('create_circle', { p_subject_name: 'Walter Probe', p_nickname: 'Walter', p_birth_year: 1944, p_core_storage: true })
  if (error) throw error
  const circleId = data as string
  for (const key of consents) await client.rpc('set_consent', { p_circle_id: circleId, p_key: key, p_granted: true })
  return { client, circleId }
}

describe('interview needs ai_processing (§12 phase 3)', () => {
  it('cannot start without it', async () => {
    const { client, circleId } = await setup([])
    const res = await callFn(client, 'interview', { action: 'start', circle_id: circleId })
    expect(res.status).toBe(403)
    expect(res.body).toMatchObject({ error: 'consent_required', consent: 'ai_processing' })
  })

  it('is only for the person themselves, not for family', async () => {
    const { client, circleId } = await setup(['ai_processing'])
    const { data: token } = await client.rpc('create_invite', { p_circle_id: circleId, p_role: 'family' })
    const fam = await signIn((await newUser('Tochter Probe')).email)
    await fam.rpc('accept_invite', { p_token: token })
    const res = await callFn(fam, 'interview', { action: 'start', circle_id: circleId })
    expect(res.status).toBe(403)
  })
})

describe('a 5-turn interview', () => {
  let client: SupabaseClient
  let circleId: string
  let interviewId: string

  beforeAll(async () => {
    ;({ client, circleId } = await setup(['ai_processing']))
    await client.from('close_people').insert({ circle_id: circleId, name: 'Gisela Probe', relation: 'Schwester', relation_group: 'family' })
  })

  it('starts in the area with the lowest coverage, once per day', async () => {
    const res = await callFn(client, 'interview', { action: 'start', circle_id: circleId })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ life_area: 'childhood', resumed: false })
    interviewId = res.body!.interview_id as string
    const again = await callFn(client, 'interview', { action: 'start', circle_id: circleId })
    expect(again.body).toMatchObject({ interview_id: interviewId, resumed: true })
  })

  it('asks one follow-up per answer and slows down on sad answers', async () => {
    const answers = [
      'Als Kind war ich jeden Sommer mit Gisela in Cuxhaven am Strand.',
      'Wir haben Sandburgen gebaut und Gisela hat immer gewonnen, ich war so glücklich.',
      'Mein Freund Heinz kam manchmal mit und brachte Kirschen mit.',
      'Später ist unser Hund gestorben, das war sehr traurig für uns alle.',
      'Im Winter sind wir in Hamburg Schlittschuh gelaufen, das war 1952.',
    ]
    for (const [i, text] of answers.entries()) {
      const res = await callFn(client, 'interview', { action: 'answer', interview_id: interviewId, text })
      expect(res.status).toBe(200)
      expect(typeof res.body!.question).toBe('string')
      expect(res.body!.sad).toBe(i === 3)
    }
  })

  it('ends with memories that quote verbatim and link people', async () => {
    const res = await callFn(client, 'interview', { action: 'end', interview_id: interviewId })
    expect(res.status).toBe(200)
    const created = res.body!.memories as { id: string; quote: string; people: string[] }[]
    expect(created.length).toBeGreaterThanOrEqual(4)

    const { data: turns } = await client.from('interview_turns').select('speaker, text').eq('interview_id', interviewId)
    const transcript = (turns ?? []).filter((t) => t.speaker === 'subject').map((t) => t.text).join('\n')
    const { data: memories } = await client.from('memories').select('id, quote, trust_tag, source, life_area').eq('interview_id', interviewId)
    for (const m of memories ?? []) {
      expect(transcript).toContain(m.quote)
      expect(m).toMatchObject({ trust_tag: 'remember', source: 'interview', life_area: 'childhood' })
    }
    const { data: links } = await client.from('memory_people').select('memory_id, close_people(name)').in('memory_id', (memories ?? []).map((m) => m.id))
    expect((links ?? []).length).toBeGreaterThanOrEqual(2)
    expect(res.body!.proposed).toEqual(['Heinz'])

    const { data: coverage } = await client.rpc('life_area_coverage', { p_circle_id: circleId })
    expect(coverage?.find((c: { life_area: string }) => c.life_area === 'childhood')?.memories).toBe(created.length)
  })

  it('lets the person confirm a proposed person, linked to the memory', async () => {
    const { data: pid, error } = await client.rpc('confirm_proposed_person', {
      p_interview_id: interviewId, p_name: 'Heinz', p_relation_group: 'friends', p_relation: 'Freund',
    })
    expect(error).toBeNull()
    const { data: person } = await client.from('close_people').select('name, consent_status').eq('id', pid).single()
    expect(person).toEqual({ name: 'Heinz', consent_status: 'pending' })
    const { count } = await client.from('memory_people').select('*', { count: 'exact', head: true }).eq('person_id', pid)
    expect(count).toBe(1)
  })

  it('audits every AI call without content', async () => {
    const { data } = await client.from('audit_log').select('details').eq('circle_id', circleId).eq('action', 'ai.call')
    const purposes = (data ?? []).map((d) => (d.details as { purpose: string }).purpose)
    expect(purposes).toEqual(expect.arrayContaining(['interview.follow_up', 'interview.extract', 'memories.embed']))
    expect(JSON.stringify(data)).not.toContain('Cuxhaven')
  })
})

describe('voice answers (§4, §6.1)', () => {
  const audio = new Uint8Array([26, 69, 223, 163, 1, 0, 0, 0])

  async function voiceTurn(client: SupabaseClient, circleId: string) {
    const start = await callFn(client, 'interview', { action: 'start', circle_id: circleId })
    const interviewId = start.body!.interview_id as string
    const path = `${circleId}/interviews/${interviewId}/a.webm`
    const up = await client.storage.from('audio').upload(path, audio, { contentType: 'audio/webm' })
    if (up.error) throw up.error
    const res = await callFn(client, 'interview', { action: 'answer', interview_id: interviewId, audio_path: path })
    return { res, path, interviewId }
  }
  const exists = async (path: string) => {
    const [dir, file] = [path.slice(0, path.lastIndexOf('/')), path.slice(path.lastIndexOf('/') + 1)]
    return ((await admin().storage.from('audio').list(dir)).data ?? []).some((f) => f.name === file)
  }

  it('need interviews_audio', async () => {
    const { client, circleId } = await setup(['ai_processing'])
    const { res } = await voiceTurn(client, circleId).catch(() => ({ res: { status: 0, body: null } }))
    expect(res.status).toBe(403)
  })

  it('delete the raw audio after transcription without audio_keep', async () => {
    const { client, circleId } = await setup(['ai_processing', 'interviews_audio'])
    const { res, path } = await voiceTurn(client, circleId)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ audio_deleted: true })
    expect(await exists(path)).toBe(false)
  })

  it('keep it with audio_keep, and revoking audio_keep deletes it', async () => {
    const { client, circleId } = await setup(['ai_processing', 'interviews_audio', 'audio_keep'])
    const { res, path } = await voiceTurn(client, circleId)
    expect(res.body).toMatchObject({ audio_deleted: false })
    expect(await exists(path)).toBe(true)
    await client.rpc('set_consent', { p_circle_id: circleId, p_key: 'audio_keep', p_granted: false })
    const purge = await callFn(client, 'purge-audio', { circle_id: circleId })
    expect(purge).toMatchObject({ status: 200, body: { deleted: 1 } })
    expect(await exists(path)).toBe(false)
  })
})
