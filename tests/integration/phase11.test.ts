import { beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admin, callFn, newUser, signIn, stack } from './helpers'

const yesterday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() - 86_400_000))

/** Everything the night may change, as one comparable value (not the audit or run log). */
async function snapshot(circleId: string) {
  const a = admin()
  const q = async (table: string, cols: string, order: string) =>
    (await a.from(table).select(cols).eq('circle_id', circleId).order(order)).data
  return JSON.stringify({
    memories: await q('memories', 'id, strength, archived, pinned, repetitions, quote', 'id'),
    links: await q('memory_links', 'memory_a, memory_b, similarity', 'memory_a'),
    archive: await q('memory_archive_log', 'memory_id, archived_at', 'memory_id'),
    summaries: await q('daily_summaries', 'day, people_met, hints_used, text', 'day'),
    prepared: await q('prepared_hints', 'appointment_id, for_day', 'appointment_id'),
    rules: await q('constitution_rules', 'text, status, evidence_memory_ids', 'text'),
    drift: await q('drift_checks', 'month, score, alert, details', 'month'),
    hints: await q('hint_requests', 'id, question_text, steps', 'id'),
  })
}

describe('nightly job (§7.6, §12 phase 11)', () => {
  let client: SupabaseClient
  let circleId: string

  beforeAll(async () => {
    const user = await newUser('Gustav Nacht')
    client = await signIn(user.email)
    const { data } = await client.rpc('create_circle', { p_subject_name: 'Gustav Nacht', p_nickname: 'Gustav', p_birth_year: 1941, p_core_storage: true })
    circleId = data as string
    for (const key of ['ai_processing', 'family_access']) await client.rpc('set_consent', { p_circle_id: circleId, p_key: key, p_granted: true })
    const rows: [string, string, string | null][] = [
      ['Samstags in der Werkstatt', 'Samstags reparierte ich Fahrräder für die Nachbarskinder, ohne Geld dafür zu nehmen.', 'Wer was kaputt hatte, kam zu mir in die Werkstatt.'],
      ['Witz vor der Prüfung', 'Vor der Prüfung erzählte ich einen Witz.', 'Wenn ich nervös bin, erzähle ich erst mal einen Witz.'],
      ['Rosen im Garten', 'Jeden Abend goss ich die Rosen im Garten.', 'Im Garten finde ich Ruhe.'],
    ]
    for (const [title, summary, quote] of rows) {
      const { error } = await client.from('memories').insert({ circle_id: circleId, title, summary, quote, source: 'subject', source_user_id: user.id, trust_tag: 'remember' })
      if (error) throw error
    }
    // drift questions: two answered like the memories, the rest unrelated
    const answers = ['Im Garten finde ich Ruhe.', 'Wenn ich nervös bin, erzähle ich erst mal einen Witz.', 'Ich liebe Jazz aus New Orleans.', 'Pfannkuchen mit Apfelmus.', 'Am Meer bei Wind.']
    const questions = ['Wo bist du am liebsten?', 'Was machst du, wenn du nervös bist?', 'Welche Musik hörst du gern?', 'Was isst du am liebsten?', 'Was tröstet dich, wenn du traurig bist?']
    for (let i = 0; i < answers.length; i++) {
      const { error } = await client.rpc('save_drift_answer', { p_circle_id: circleId, p_idx: i + 1, p_question: questions[i], p_answer: answers[i] })
      if (error) throw error
    }
  })

  it('runs for the subject\'s own circle: embeds, proposes, checks drift, writes the summary', async () => {
    const res = await callFn(client, 'nightly', { circle_id: circleId, day: yesterday() })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ day: yesterday(), embedded: 3 })
    expect(res.body!.proposed).toBeGreaterThan(0)
    expect(res.body!.drift).toMatchObject({ alert: true }) // three of five answers have nothing in the memories
    const { data: rules } = await admin().from('constitution_rules').select('status').eq('circle_id', circleId)
    expect(rules!.every((r) => r.status === 'proposed')).toBe(true) // never confirmed (§7.6)
    const { data: summary } = await admin().from('daily_summaries').select('text').eq('circle_id', circleId).eq('day', yesterday())
    expect(summary).toHaveLength(1)
  })

  it('Done when: run twice, same result', async () => {
    const before = await snapshot(circleId)
    const res = await callFn(client, 'nightly', { circle_id: circleId, day: yesterday() })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ merged: 0, strength_updated: 0, archived: 0, deleted: 0, embedded: 0, linked: 0 })
    expect(await snapshot(circleId)).toBe(before)
    const { data: run } = await admin().from('nightly_runs').select('runs').eq('circle_id', circleId).eq('day', yesterday()).single()
    expect(run!.runs).toBe(2)
  })

  it('the family sees the drift alert with the difference', async () => {
    const { data } = await client.from('drift_checks').select('score, alert, details').eq('circle_id', circleId)
    expect(data).toHaveLength(1)
    expect(data![0]!.score).toBeLessThan(0.7)
    const details = data![0]!.details as { question: string; subject_answer: string; twin_answer: string; similarity: number }[]
    // the rule-based twin finds memories by shared words: "nervös" is in question and memory
    const nervous = details.find((d) => d.question === 'Was machst du, wenn du nervös bist?')!
    expect(nervous.twin_answer).toContain('Witz')
    expect(nervous.similarity).toBeGreaterThan(0.7)
    expect(details.find((d) => d.question === 'Welche Musik hörst du gern?')!.similarity).toBeLessThan(0.7)
  })

  it('the service key runs it for all circles (pg_cron); nobody else may', async () => {
    const res = await fetch(`${stack().API_URL}/functions/v1/nightly`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${stack().SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ circle_id: circleId }),
    })
    const body = (await res.json()) as { circles: number; results: Record<string, { error?: boolean }> }
    expect(res.status).toBe(200)
    expect(body.circles).toBe(1)
    expect(body.results[circleId]!.error).toBeUndefined()
    const stranger = await signIn((await newUser('Fremd Nacht')).email)
    expect((await callFn(stranger, 'nightly', { circle_id: circleId })).status).toBe(403)
    expect((await callFn(client, 'nightly', { circle_id: circleId, day: '2999-01-01' })).status).toBe(400)
  })

  it('a locked circle (core storage revoked) is not processed', async () => {
    const u = await newUser('Lena Gesperrt')
    const c = await signIn(u.email)
    const { data } = await c.rpc('create_circle', { p_subject_name: 'Lena Gesperrt', p_nickname: 'Lena', p_birth_year: 1950, p_core_storage: true })
    await c.rpc('set_consent', { p_circle_id: data, p_key: 'core_storage', p_granted: false })
    const res = await callFn(c, 'nightly', { circle_id: data, day: yesterday() })
    expect(res.body).toMatchObject({ skipped: 'locked' })
  })
})
