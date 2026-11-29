// PROTOTYP Begleitmodus: digest of the day's protocol into memories. Shared by "ambient" and the nightly job.
import type { SupabaseClient } from '@supabase/supabase-js'
import { getProvider } from '../ai/index.ts'
import { embedMissing } from '../memories/embed.ts'
import { buildDigest, type KnownPerson, type Segment } from './digest.ts'

export async function digest(a: SupabaseClient, circleId: string, actor: string | null) {
  const { data: segs, error } = await a.from('ambient_segments')
    .select('id, kind, at, transcript, is_question, people, description, objects')
    .eq('circle_id', circleId).eq('processed', false).order('at').limit(500)
  if (error) throw new Error('load failed')
  if (!segs?.length) return { memories: 0, segments: 0 }
  const { data: ppl } = await a.from('close_people').select('id, name, relation').eq('circle_id', circleId)
  const drafts = buildDigest(segs as Segment[], (ppl ?? []) as KnownPerson[])

  let memories = 0
  for (const d of drafts) {
    const { data: m, error: insErr } = await a.from('memories').insert({
      circle_id: circleId, title: d.title, summary: d.summary, quote: d.quote, when_text: d.when_text,
      source: 'ambient', source_user_id: null, trust_tag: 'told',
    }).select('id').single()
    if (insErr || !m) throw new Error('memory insert failed')
    if (d.people.length) await a.from('memory_people').insert(d.people.map((person_id) => ({ memory_id: m.id, person_id, circle_id: circleId })))
    await a.from('ambient_segments').update({ processed: true, memory_id: m.id }).in('id', d.segment_ids)
    memories++
  }
  // everything else of this batch is processed too (questions, audio chunks, photos without content)
  await a.from('ambient_segments').update({ processed: true }).in('id', segs.map((s) => s.id)).eq('processed', false)

  const { data: c } = await a.from('consents_current').select('granted').eq('circle_id', circleId).eq('key', 'ai_processing').maybeSingle()
  if (c?.granted) await embedMissing(a, getProvider(), circleId, actor)
  return { memories, segments: segs.length }
}

