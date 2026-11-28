import { beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { callFn, newUser, signIn } from './helpers'

// Personality constitution (§8.4, §12 phase 7), with fictitious memories.
describe('constitution proposals', () => {
  let client: SupabaseClient
  let circleId: string
  const ids: Record<string, string> = {}

  beforeAll(async () => {
    const user = await newUser('Karl Verfassung')
    client = await signIn(user.email)
    const { data } = await client.rpc('create_circle', { p_subject_name: 'Karl Verfassung', p_nickname: 'Karl', p_birth_year: 1945, p_core_storage: true })
    circleId = data as string
    await client.rpc('set_consent', { p_circle_id: circleId, p_key: 'ai_processing', p_granted: true })
    const { error: topicError } = await client.from('sensitive_topics').insert({ circle_id: circleId, topic: 'Tod seines Bruders', mode: 'never' })
    if (topicError) throw topicError
    const rows: [string, string, string, boolean][] = [
      ['witz', 'Witz vor der Prüfung', 'Wenn ich nervös bin, erzähle ich erst mal einen Witz.', false],
      ['garten', 'Rosen im Garten', 'Jeden Abend goss ich die Rosen im Garten.', false],
      ['hidden', 'Musik heimlich', 'Ich habe heimlich Klavier gespielt und gesungen.', true],
      ['trauer', 'Beerdigung des Bruders', 'Nach dem Tod meines Bruders war ich oft im Wald spazieren.', false],
    ]
    for (const [key, title, summary, hidden] of rows) {
      const { data: row, error } = await client
        .from('memories')
        .insert({ circle_id: circleId, title, summary, life_area: 'habits', source: 'subject', source_user_id: user.id, trust_tag: 'remember', hidden_from_family: hidden })
        .select('id')
        .single()
      if (error) throw error
      ids[key] = row.id
    }
  })

  it('proposes rules with evidence, never confirmed', async () => {
    const res = await callFn(client, 'constitution', { circle_id: circleId, action: 'propose' })
    expect(res.status).toBe(200)
    expect(res.body!.proposed).toBeGreaterThan(0)
    const { data } = await client.from('constitution_rules').select('text, status, evidence_memory_ids').eq('circle_id', circleId)
    expect(data!.every((r) => r.status === 'proposed')).toBe(true)
    expect(data!.every((r) => r.evidence_memory_ids.length > 0)).toBe(true)
    expect(data!.map((r) => r.text)).toContain('Begegnet schwierigen Momenten mit Humor.')
  })

  it('uses no hidden memory and nothing about a sensitive topic as evidence', async () => {
    const { data } = await client.from('constitution_rules').select('text, evidence_memory_ids').eq('circle_id', circleId)
    const evidence = data!.flatMap((r) => r.evidence_memory_ids as string[])
    expect(evidence).not.toContain(ids.hidden)
    expect(evidence).not.toContain(ids.trauer)
    expect(data!.map((r) => r.text)).not.toContain('Freut sich über Musik.')
  })

  it('does not propose the same rules twice', async () => {
    const res = await callFn(client, 'constitution', { circle_id: circleId, action: 'propose' })
    expect(res.body!.proposed).toBe(0)
  })

  it('the twin sees a rule only after the subject confirmed it', async () => {
    const { data: rules } = await client.from('constitution_rules').select('id, text').eq('circle_id', circleId)
    const { data: before } = await client.rpc('twin_constitution', { p_circle_id: circleId })
    expect(before).toEqual([])
    const humor = rules!.find((r) => r.text.includes('Humor'))!
    const { error } = await client.rpc('review_constitution_rule', { p_rule_id: humor.id, p_status: 'confirmed' })
    expect(error).toBeNull()
    const garden = rules!.find((r) => r.text.includes('Garten'))
    if (garden) await client.rpc('review_constitution_rule', { p_rule_id: garden.id, p_status: 'not_always', p_note: 'Nur im Sommer' })
    const { data: after } = await client.rpc('twin_constitution', { p_circle_id: circleId })
    expect(after).toEqual([{ id: humor.id, text: humor.text }])
  })

  it('needs ai_processing', async () => {
    await client.rpc('set_consent', { p_circle_id: circleId, p_key: 'ai_processing', p_granted: false })
    const res = await callFn(client, 'constitution', { circle_id: circleId, action: 'propose' })
    expect(res.status).toBe(403)
    expect(res.body!.error).toBe('consent_required')
    await client.rpc('set_consent', { p_circle_id: circleId, p_key: 'ai_processing', p_granted: true })
  })

  it('strangers cannot propose and invalid input is refused', async () => {
    const other = await signIn((await newUser('Fremd')).email)
    expect((await callFn(other, 'constitution', { circle_id: circleId, action: 'propose' })).status).toBe(403)
    expect((await callFn(client, 'constitution', { circle_id: circleId, action: 'confirm' })).status).toBe(400)
  })
})
