import { beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admin, callFn, newUser, signIn } from './helpers'

// Twelve fictitious memories and ten questions (§12 phase 4 done-criterion).
const MEMORIES: [string, string, string][] = [
  ['school', 'Michael und das Butterbrot', 'In der Volksschule in Bremen saß Michael jeden Morgen neben mir und schenkte mir sein Butterbrot.'],
  ['family', 'Hochzeit mit Anna', 'Im Mai 1972 haben Anna und ich in der Stephanikirche geheiratet, sie trug ein selbstgenähtes Kleid.'],
  ['work', 'Lehre auf der Werft', 'Mit siebzehn begann ich eine Lehre als Schiffbauer auf der Werft in Vegesack, die Halle war laut.'],
  ['taste', 'Sonntagsbraten', 'Bei Oma gab es jeden Sonntag Schweinebraten mit Rotkohl und Kartoffelklößen.'],
  ['homes', 'Das Haus in Schwachhausen', 'Unser erstes eigenes Haus stand in Schwachhausen, mit einem Kirschbaum im Garten.'],
  ['habits', 'Kaffee am Morgen', 'Jeden Morgen trinke ich zuerst schwarzen Kaffee und lese die Zeitung am Küchentisch.'],
  ['friendships', 'Skatabend', 'Freitags spielten wir in der Kneipe Skat, Heinz verlor fast immer.'],
  ['values', 'Ehrlichkeit', 'Mein Vater sagte immer, ein ehrliches Wort ist mehr wert als ein volles Portemonnaie.'],
  ['childhood', 'Schlittschuhlaufen', 'Im Winter liefen wir auf dem zugefrorenen Teich im Bürgerpark Schlittschuh.'],
  ['decisions', 'Umzug nach Bremen', 'Nach dem Krieg entschieden meine Eltern, von Ostpreußen nach Bremen zu ziehen.'],
  ['taste', 'Lieblingsmusik', 'Am liebsten höre ich Hans Albers, vor allem das Lied über die Reeperbahn.'],
  ['family', 'Geburt von Julia', 'Als Julia 1975 geboren wurde, regnete es den ganzen Tag, und ich war so aufgeregt.'],
]
const QUESTIONS: [string, string][] = [
  ['Wer saß in der Schule neben mir?', 'Michael und das Butterbrot'],
  ['Wann war die Hochzeit?', 'Hochzeit mit Anna'],
  ['Wo habe ich meine Lehre gemacht?', 'Lehre auf der Werft'],
  ['Was gab es sonntags zu essen?', 'Sonntagsbraten'],
  ['Wo stand unser erstes Haus?', 'Das Haus in Schwachhausen'],
  ['Was trinke ich morgens?', 'Kaffee am Morgen'],
  ['Mit wem habe ich Skat gespielt?', 'Skatabend'],
  ['Was hat mein Vater über Ehrlichkeit gesagt?', 'Ehrlichkeit'],
  ['Wo sind wir Schlittschuh gelaufen?', 'Schlittschuhlaufen'],
  ['Welche Musik mag ich?', 'Lieblingsmusik'],
]

describe('memory library search', () => {
  let client: SupabaseClient
  let circleId: string
  const titles = new Map<string, string>()

  beforeAll(async () => {
    const user = await newUser('Paul Suche')
    client = await signIn(user.email)
    const { data } = await client.rpc('create_circle', { p_subject_name: 'Paul Suche', p_nickname: 'Paul', p_birth_year: 1947, p_core_storage: true })
    circleId = data as string
    await client.rpc('set_consent', { p_circle_id: circleId, p_key: 'ai_processing', p_granted: true })
    for (const [life_area, title, summary] of MEMORIES) {
      const { data: row, error } = await client
        .from('memories')
        .insert({ circle_id: circleId, title, summary, life_area, source: 'subject', source_user_id: user.id, trust_tag: 'remember' })
        .select('id')
        .single()
      if (error) throw error
      titles.set(row.id, title)
    }
    const res = await callFn(client, 'embed-memories', { circle_id: circleId })
    expect(res.body).toEqual({ embedded: MEMORIES.length })
  })

  it.each(QUESTIONS)('“%s” finds “%s” in the top 3', async (question, expected) => {
    const res = await callFn(client, 'search-memories', { circle_id: circleId, query: question })
    expect(res.status).toBe(200)
    expect(res.body!.semantic).toBe(true)
    const top = (res.body!.results as { id: string }[]).slice(0, 3).map((r) => titles.get(r.id))
    expect(top).toContain(expected)
  })

  it('falls back to text search without ai_processing', async () => {
    await client.rpc('set_consent', { p_circle_id: circleId, p_key: 'ai_processing', p_granted: false })
    const res = await callFn(client, 'search-memories', { circle_id: circleId, query: 'Kirschbaum' })
    expect(res.body!.semantic).toBe(false)
    expect((res.body!.results as { id: string }[]).map((r) => titles.get(r.id))).toEqual(['Das Haus in Schwachhausen'])
    await client.rpc('set_consent', { p_circle_id: circleId, p_key: 'ai_processing', p_granted: true })
  })

  it('an edited text gets a new embedding', async () => {
    const id = [...titles].find(([, t]) => t === 'Kaffee am Morgen')![0]
    await client.from('memories').update({ summary: 'Jeden Morgen trinke ich Tee mit Honig.' }).eq('id', id)
    const { data } = await admin().from('memories').select('embedding').eq('id', id).single()
    expect(data?.embedding).toBeNull()
    expect((await callFn(client, 'embed-memories', { circle_id: circleId })).body).toEqual({ embedded: 1 })
  })
})

describe('search respects visibility', () => {
  it('family never finds hidden memories, doctors cannot search', async () => {
    const subject = await newUser('Vera Sicht')
    const s = await signIn(subject.email)
    const { data: cid } = await s.rpc('create_circle', { p_subject_name: 'Vera Sicht', p_nickname: null, p_birth_year: null, p_core_storage: true })
    for (const key of ['ai_processing', 'family_access']) await s.rpc('set_consent', { p_circle_id: cid, p_key: key, p_granted: true })
    // every row names the same columns: a multi-row insert would otherwise send NULL for missing ones
    const ins = await s.from('memories').insert([
      { circle_id: cid, title: 'Geheimes Tagebuch', summary: 'Das Tagebuch liegt im Schrank.', source: 'subject', source_user_id: subject.id, trust_tag: 'remember', hidden_from_family: true },
      { circle_id: cid, title: 'Offenes Tagebuch', summary: 'Das Tagebuch liegt auf dem Tisch.', source: 'subject', source_user_id: subject.id, trust_tag: 'remember', hidden_from_family: false },
    ])
    expect(ins.error).toBeNull()
    await callFn(s, 'embed-memories', { circle_id: cid })
    const join = async (role: string) => {
      const { data: token } = await s.rpc('create_invite', { p_circle_id: cid, p_role: role })
      const c = await signIn((await newUser(role)).email)
      await c.rpc('accept_invite', { p_token: token })
      return c
    }
    const fam = await join('family')
    const res = await callFn(fam, 'search-memories', { circle_id: cid, query: 'Tagebuch' })
    expect(res.body!.results).toHaveLength(1)
    const doc = await join('doctor')
    expect((await callFn(doc, 'search-memories', { circle_id: cid, query: 'Tagebuch' })).status).toBe(403)
  })
})
