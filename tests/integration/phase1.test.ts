import { beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admin, callFn, newUser, signIn } from './helpers'

// Each test builds its own fictitious circle so runs are independent of the seed.
async function newCircle(name: string) {
  const user = await newUser(name)
  const client = await signIn(user.email)
  const { data: circleId, error } = await client.rpc('create_circle', {
    p_subject_name: name,
    p_nickname: null,
    p_birth_year: 1950,
    p_core_storage: true,
  })
  if (error) throw error
  return { user, client, circleId: circleId as string }
}

describe('create_circle', () => {
  it('refuses without core_storage', async () => {
    const user = await newUser()
    const client = await signIn(user.email)
    const { error } = await client.rpc('create_circle', { p_subject_name: 'Ohne Zustimmung', p_nickname: null, p_birth_year: null, p_core_storage: false })
    expect(error?.message).toBe('core_storage_required')
  })
})

describe('consent gates the Edge Function (embed-topics)', () => {
  let c: Awaited<ReturnType<typeof newCircle>>
  beforeAll(async () => {
    c = await newCircle('Greta Testfrau')
    const { error } = await c.client.from('sensitive_topics').insert({ circle_id: c.circleId, topic: 'Umzug ins Heim', mode: 'gentle' })
    if (error) throw error
  })

  it('is blocked without ai_processing', async () => {
    const res = await callFn(c.client, 'embed-topics', { circle_id: c.circleId })
    expect(res.status).toBe(403)
    expect(res.body).toMatchObject({ error: 'consent_required', consent: 'ai_processing' })
  })

  it('works after granting, and the AI call is audited without content', async () => {
    await c.client.rpc('set_consent', { p_circle_id: c.circleId, p_key: 'ai_processing', p_granted: true })
    const res = await callFn(c.client, 'embed-topics', { circle_id: c.circleId })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ embedded: 1 })
    const { data: topic } = await c.client.from('sensitive_topics').select('embedded').eq('circle_id', c.circleId).single()
    expect(topic?.embedded).toBe(true)
    const { data: audit } = await c.client.from('audit_log').select('action, details').eq('circle_id', c.circleId).eq('action', 'ai.call')
    expect(audit).toHaveLength(1)
    expect(audit?.[0]?.details).toMatchObject({ purpose: 'sensitive_topics.embed', provider: 'mock' })
    expect(JSON.stringify(audit)).not.toContain('Umzug ins Heim')
  })

  it('is blocked again right after revoking', async () => {
    await c.client.from('sensitive_topics').insert({ circle_id: c.circleId, topic: 'Neues Thema', mode: 'never' })
    await c.client.rpc('set_consent', { p_circle_id: c.circleId, p_key: 'ai_processing', p_granted: false })
    const res = await callFn(c.client, 'embed-topics', { circle_id: c.circleId })
    expect(res.status).toBe(403)
    expect(res.body).toMatchObject({ error: 'consent_required' })
  })

  it('locks everything when core_storage is revoked', async () => {
    await c.client.rpc('set_consent', { p_circle_id: c.circleId, p_key: 'core_storage', p_granted: false })
    const { error } = await c.client.from('sensitive_topics').insert({ circle_id: c.circleId, topic: 'Gesperrt', mode: 'never' })
    expect(error).not.toBeNull()
    const grant = await c.client.rpc('set_consent', { p_circle_id: c.circleId, p_key: 'ai_processing', p_granted: true })
    expect(grant.error?.message).toBe('circle_locked')
    const { data } = await c.client.rpc('my_circles')
    expect(data?.[0]?.locked).toBe(true)
    // granting core_storage again unlocks
    await c.client.rpc('set_consent', { p_circle_id: c.circleId, p_key: 'core_storage', p_granted: true })
    const { data: again } = await c.client.rpc('my_circles')
    expect(again?.[0]?.locked).toBe(false)
  })
})

describe('export', () => {
  it('gives the subject a JSON export and audits it; family members get 403', async () => {
    const c = await newCircle('Hans Export')
    const res = await callFn(c.client, 'export-circle', { circle_id: c.circleId })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ format: 'memind-export/1', circle: { subject_name: 'Hans Export' } })
    expect(JSON.stringify(res.body)).not.toContain('patient_pin_hash')

    const { data: token } = await c.client.rpc('create_invite', { p_circle_id: c.circleId, p_role: 'family' })
    const fam = await newUser('Familie Export')
    const famClient = await signIn(fam.email)
    await famClient.rpc('accept_invite', { p_token: token })
    const denied = await callFn(famClient, 'export-circle', { circle_id: c.circleId })
    expect(denied.status).toBe(403)

    const { data: audit } = await c.client.from('audit_log').select('action').eq('circle_id', c.circleId).eq('action', 'circle.export')
    expect(audit).toHaveLength(1)
  })
})

describe('full delete', () => {
  let c: Awaited<ReturnType<typeof newCircle>>
  let a: SupabaseClient
  beforeAll(async () => {
    a = admin()
    c = await newCircle('Erna Löschtest')
    await c.client.from('sensitive_topics').insert({ circle_id: c.circleId, topic: 'Etwas', mode: 'never' })
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
    const up1 = await c.client.storage.from('photos').upload(`${c.circleId}/people/a.png`, png, { contentType: 'image/png' })
    const up2 = await c.client.storage.from('audio').upload(`${c.circleId}/interviews/b.webm`, png, { contentType: 'audio/webm' })
    if (up1.error || up2.error) throw up1.error ?? up2.error
  })

  it('refuses a wrong confirmation name', async () => {
    const res = await callFn(c.client, 'delete-circle', { circle_id: c.circleId, confirm_name: 'Jemand anderes' })
    expect(res.status).toBe(400)
    expect(res.body).toMatchObject({ error: 'confirm_name_mismatch' })
  })

  it('removes rows and storage files, and leaves one entry outside the circle', async () => {
    const res = await callFn(c.client, 'delete-circle', { circle_id: c.circleId, confirm_name: 'Erna Löschtest' })
    expect(res.status).toBe(200)

    for (const table of ['circles', 'circle_members', 'consent_events', 'sensitive_topics', 'audit_log', 'invites']) {
      const col = table === 'circles' ? 'id' : 'circle_id'
      const { count } = await a.from(table).select('*', { count: 'exact', head: true }).eq(col, c.circleId)
      expect(count, table).toBe(0)
    }
    for (const [bucket, dir] of [['photos', 'people'], ['audio', 'interviews']] as const) {
      const { data } = await a.storage.from(bucket).list(`${c.circleId}/${dir}`)
      expect(data ?? [], bucket).toHaveLength(0)
    }
    const { data: log } = await a.from('deletion_log').select('deleted_by, actor_role, counts').eq('deleted_by', c.user.id)
    expect(log).toHaveLength(1)
    expect(log?.[0]).toMatchObject({ actor_role: 'subject', counts: { storage_photos: 1, storage_audio: 1 } })
    expect(JSON.stringify(log)).not.toContain('Erna')
  })
})
