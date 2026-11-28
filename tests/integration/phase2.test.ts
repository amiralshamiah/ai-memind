import { beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admin, newUser, signIn, stack } from './helpers'

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])

async function decide(token: string, granted: boolean, decider_name?: string) {
  // no Authorization header: the consent page is used without an account
  const res = await fetch(`${stack().API_URL}/functions/v1/person-consent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: stack().ANON_KEY },
    body: JSON.stringify({ token, granted, decider_name }),
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

describe('close people consent (§6.2)', () => {
  let client: SupabaseClient
  let circleId: string

  async function addPerson(name: string, extra: Record<string, unknown> = {}) {
    const { data, error } = await client
      .from('close_people')
      .insert({ circle_id: circleId, name, relation: 'Freund', relation_group: 'friends', ...extra })
      .select('id')
      .single()
    if (error) throw error
    return data.id as string
  }
  async function addPhoto(personId: string) {
    const path = `${circleId}/people/${personId}/photo.png`
    const up = await client.storage.from('photos').upload(path, png, { contentType: 'image/png' })
    if (up.error) throw up.error
    const { error } = await client.from('close_people').update({ photo_path: path }).eq('id', personId)
    if (error) throw error
    return path
  }
  async function link(personId: string) {
    const { data, error } = await client.rpc('create_person_consent_link', { p_person_id: personId })
    if (error) throw error
    return data as string
  }
  const files = async (personId: string) =>
    (await admin().storage.from('photos').list(`${circleId}/people/${personId}`)).data ?? []
  const patientNames = async () => ((await client.rpc('patient_people', { p_circle_id: circleId })).data ?? []).map((p: { name: string }) => p.name)

  beforeAll(async () => {
    const user = await newUser('Otto Beispiel')
    client = await signIn(user.email)
    const { data, error } = await client.rpc('create_circle', { p_subject_name: 'Otto Beispiel', p_nickname: 'Otto', p_birth_year: 1946, p_core_storage: true })
    if (error) throw error
    circleId = data as string
  })

  it('pending people never reach patient mode, granted ones do', async () => {
    const id = await addPerson('Gerda Pending')
    await addPhoto(id)
    expect(await patientNames()).not.toContain('Gerda Pending')
    const res = await decide(await link(id), true)
    expect(res).toMatchObject({ status: 200, body: { status: 'granted' } })
    expect(await patientNames()).toContain('Gerda Pending')
    expect(await files(id)).toHaveLength(1) // granting keeps the photo
  })

  it('declining deletes the photo immediately and keeps them out of patient mode', async () => {
    const id = await addPerson('Hugo Nein')
    await addPhoto(id)
    expect(await files(id)).toHaveLength(1)
    const res = await decide(await link(id), false)
    expect(res).toMatchObject({ status: 200, body: { status: 'declined' } })
    expect(await files(id)).toHaveLength(0)
    const { data } = await client.from('close_people').select('photo_path, consent_status').eq('id', id).single()
    expect(data).toEqual({ photo_path: null, consent_status: 'declined' })
    expect(await patientNames()).not.toContain('Hugo Nein')
    // no new photo for a declined person
    const again = await client.from('close_people').update({ photo_path: `${circleId}/people/${id}/x.png` }).eq('id', id)
    expect(again.error).not.toBeNull()
  })

  it('links are single-use, and a new link lets the person change their mind', async () => {
    const id = await addPerson('Ilse Umentschieden')
    await addPhoto(id)
    const first = await link(id)
    expect((await decide(first, true)).status).toBe(200)
    expect(await decide(first, false)).toMatchObject({ status: 400, body: { error: 'link_not_found' } })
    expect((await decide(await link(id), false)).body).toEqual({ status: 'declined' })
    expect(await files(id)).toHaveLength(0)
    expect(await patientNames()).not.toContain('Ilse Umentschieden')
  })

  it('a minor needs the deciding parent’s name', async () => {
    const id = await addPerson('Mia Klein', { is_minor: true, relation: 'Enkelin', relation_group: 'family' })
    const token = await link(id)
    expect(await decide(token, true)).toMatchObject({ status: 400, body: { error: 'guardian_name_required' } })
    expect((await decide(token, true, 'Sabine Klein')).status).toBe(200)
    const { data } = await client.from('close_people').select('consent_status, consent_decider_name').eq('id', id).single()
    expect(data).toEqual({ consent_status: 'granted', consent_decider_name: 'Sabine Klein' })
  })

  it('late people need no link and appear in patient mode', async () => {
    const id = await addPerson('Rosa Erinnerung', { life_status: 'deceased', relation: 'Ehefrau', relation_group: 'partner' })
    const { data } = await client.from('close_people').select('consent_status').eq('id', id).single()
    expect(data?.consent_status).toBe('not_required')
    const { error } = await client.rpc('create_person_consent_link', { p_person_id: id })
    expect(error?.message).toBe('not_required')
    expect(await patientNames()).toContain('Rosa Erinnerung')
  })

  it('rejects unknown links without revealing anything', async () => {
    expect(await decide('x'.repeat(32), true)).toMatchObject({ status: 400, body: { error: 'link_not_found' } })
  })
})
