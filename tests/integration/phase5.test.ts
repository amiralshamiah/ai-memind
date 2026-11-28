import { beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admin, callFn, newUser, signIn } from './helpers'

type View = { request_id: string; status: string; level: number; max_level: number; steps: { level: number; text: string }[] }

describe('patient mode hints (§7.3, §7.5, §8.2)', () => {
  let client: SupabaseClient
  let userId: string
  let circleId: string
  const ids: Record<string, string> = {}

  const ask = async (question: string) => (await callFn(client, 'hints', { action: 'ask', circle_id: circleId, question })).body as unknown as View
  const act = async (action: string, request_id: string) => (await callFn(client, 'hints', { action, request_id })).body as unknown as View & Record<string, unknown>
  const mem = async (title: string, summary: string, extra: Record<string, unknown> = {}) => {
    const { data, error } = await client
      .from('memories')
      .insert({ circle_id: circleId, title, summary, quote: null, place: null, when_text: null, life_area: 'family', feeling: null, intensity: 0.5,
        source: 'subject', source_user_id: userId, trust_tag: 'remember', hidden_from_family: false, ...extra })
      .select('id').single()
    if (error) throw error
    return data.id as string
  }
  const person = async (name: string, relation: string, extra: Record<string, unknown> = {}) => {
    const { data, error } = await client.from('close_people').insert({ circle_id: circleId, name, relation, relation_group: 'family', ...extra }).select('id').single()
    if (error) throw error
    return data.id as string
  }

  beforeAll(async () => {
    const user = await newUser('Gustav Hinweis')
    userId = user.id
    client = await signIn(user.email)
    const { data } = await client.rpc('create_circle', { p_subject_name: 'Gustav Hinweis', p_nickname: 'Gustav', p_birth_year: 1945, p_core_storage: true })
    circleId = data as string
    await client.rpc('set_consent', { p_circle_id: circleId, p_key: 'ai_processing', p_granted: true })

    ids.anna = await person('Anna Hinweis', 'Ehefrau', { life_status: 'deceased', relation_group: 'partner' })
    ids.karl = await person('Karl Freund', 'Schulfreund', { relation_group: 'friends' })
    await admin().from('close_people').update({ consent_status: 'granted' }).eq('id', ids.karl)
    ids.otto = await person('Otto Wartet', 'Nachbar', { relation_group: 'neighbours' }) // pending

    ids.schule = await mem('Karl in der Schule', 'In der Volksschule in Kiel saß Karl jeden Morgen neben Gustav.', { life_area: 'school', place: 'Kiel' })
    await client.from('memory_people').insert({ memory_id: ids.schule, person_id: ids.karl, circle_id: circleId })
    ids.paris = await mem('Reise nach Paris', 'Vielleicht war Gustav 1960 in Paris, sicher ist es nicht.', { trust_tag: 'guess', place: 'Paris' })
    ids.garten = await mem('Ottos Garten', 'Otto zeigte Gustav seinen Garten mit Tomaten und Gurken.')
    await client.from('memory_people').insert({ memory_id: ids.garten, person_id: ids.otto, circle_id: circleId })
    ids.anna_tod = await mem('Abschied von Anna', 'Als Anna starb, saß Gustav lange am Fenster.')
    await client.from('memory_people').insert({ memory_id: ids.anna_tod, person_id: ids.anna, circle_id: circleId })
    ids.unfall = await mem('Der Unfall', 'Der Unfall auf der Autobahn war schrecklich.', { life_area: 'decisions' })
    await client.from('sensitive_topics').insert([
      { circle_id: circleId, topic: 'Tod seiner Frau', mode: 'gentle', gentle_reply: null },
      { circle_id: circleId, topic: 'Der Unfall 1979', mode: 'never', gentle_reply: 'Darüber reden wir ein andermal.' },
    ])
  })

  it('only remember/told reaches the patient: a "guess" memory is never used', async () => {
    const v = await ask('War ich in Paris?')
    expect(v.status).toBe('unknown')
    expect(v.steps[0]!.text).toBe('Ich finde gerade nichts dazu. Frag gern später noch einmal.')
    expect(JSON.stringify(v)).not.toContain('Paris')
  })

  it('memories with a person who has not consented are never used', async () => {
    const v = await ask('Wer hatte Tomaten im Garten?')
    expect(JSON.stringify(v)).not.toMatch(/Otto|Tomaten|Garten/)
  })

  it('"never" topics return only the gentle reply', async () => {
    const v = await ask('Was war bei dem Unfall?')
    expect(v.status).toBe('gentle')
    expect(v.steps).toEqual([{ level: 1, text: 'Darüber reden wir ein andermal.', photo_url: null }])
  })

  it('"gentle" topics stop at level 3, the full answer only when asked twice', async () => {
    const first = await ask('Was ist mit Anna passiert?')
    expect(first.status).toBe('open')
    expect(first.max_level).toBe(3)
    const second = await ask('Was ist mit Anna passiert?')
    expect(second.max_level).toBe(5)
  })

  it('reveals one step at a time; the answer comes last; the full ladder is not readable', async () => {
    const v = await ask('Wer saß in der Schule neben mir?')
    expect(v).toMatchObject({ status: 'open', level: 1, max_level: 5 })
    expect(v.steps).toHaveLength(1)
    expect(v.steps[0]!.text).not.toContain('Karl')
    const two = await act('next', v.request_id)
    expect(two.level).toBe(2)
    expect(two.steps).toHaveLength(2)
    const { error } = await client.from('hint_requests').select('steps').eq('id', v.request_id)
    expect(error).not.toBeNull() // steps column is not granted to clients

    const done = await act('remembered', v.request_id)
    expect(done).toMatchObject({ status: 'closed', outcome: 'self_recall' })
    const { data: m } = await client.from('memories').select('repetitions, last_recalled_at').eq('id', ids.schule).single()
    expect(m!.repetitions).toBe(1)
    expect(m!.last_recalled_at).not.toBeNull()

    // next time it starts one level below the level that worked (2 → 1)
    const again = await ask('Wer saß in der Schule neben mir?')
    expect(again.level).toBe(1)
  })

  it('needing the full answer puts the memory into the evening review; a good review moves it to 1 day', async () => {
    let v = await ask('Wer saß in der Schule neben mir?')
    while (v.level < v.max_level) v = await act('next', v.request_id)
    expect(v.steps.at(-1)!.text).toContain('Karl in der Schule')
    const res = await act('remembered', v.request_id)
    expect(res.outcome).toBe('needed_answer')
    const { data: m } = await client.from('memories').select('repetitions').eq('id', ids.schule).single()
    expect(m!.repetitions).toBe(1) // no increase
    const { data: q } = await admin().from('review_queue').select('id, interval_days').eq('memory_id', ids.schule).single()
    expect(Number(q!.interval_days)).toBeCloseTo(4 / 24)

    await admin().from('review_queue').update({ due_at: new Date().toISOString() }).eq('id', q!.id)
    const evening = await callFn(client, 'hints', { action: 'evening', circle_id: circleId })
    const ev = evening.body as unknown as View
    expect(ev).toMatchObject({ kind: 'evening', level: 1 })
    await act('next', ev.request_id)
    await act('remembered', ev.request_id)
    const { data: q2 } = await admin().from('review_queue').select('interval_days').eq('memory_id', ids.schule).single()
    expect(Number(q2!.interval_days)).toBe(1)
    const again = await callFn(client, 'hints', { action: 'evening', circle_id: circleId })
    expect(again.body).toEqual({ done: true })
  })

  it('"Wer ist das?" works for consented people, never for pending ones', async () => {
    const v = (await callFn(client, 'hints', { action: 'person', circle_id: circleId, person_id: ids.karl })).body as unknown as View
    expect(v).toMatchObject({ kind: 'person', max_level: 4, level: 1 })
    let last = v
    while (last.level < last.max_level) last = await act('next', v.request_id)
    expect(last.steps.at(-1)!.text).toBe('Das ist Karl, dein Schulfreund.')
    const pending = await callFn(client, 'hints', { action: 'person', circle_id: circleId, person_id: ids.otto })
    expect(pending.status).toBe(404)
  })

  it('is only for the person themselves', async () => {
    const { data: token } = await client.rpc('create_invite', { p_circle_id: circleId, p_role: 'family' })
    const fam = await signIn((await newUser('Tochter')).email)
    await fam.rpc('accept_invite', { p_token: token })
    expect((await callFn(fam, 'hints', { action: 'ask', circle_id: circleId, question: 'Wer bin ich?' })).status).toBe(403)
    const { data } = await fam.from('hint_requests').select('question_text').eq('circle_id', circleId)
    expect((data ?? []).length).toBeGreaterThan(0) // family may read the requests (§3), not the ladders
  })
})
