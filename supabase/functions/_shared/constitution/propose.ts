// Constitution proposals for one circle (§8.4). Shared by the "constitution" function and the nightly job.
// Never confirms: proposals wait for the subject.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AiProvider } from '../ai/types.ts'
import { auditAiCall } from '../ai/index.ts'
import { proposeRules } from '../ai/constitutionTasks.ts'
import { matchTopicsLexically, type Topic } from '../hints/sensitive.ts'
import type { EvidenceMemory } from './rules.ts'

const MIN_MEMORIES = 2
const MAX_MEMORIES = 120

export type ProposeResult = { proposed: number; reason?: 'not_enough_memories' }

/** Throws AiUnavailable when the model fails; nothing is stored then. */
export async function proposeForCircle(a: SupabaseClient, provider: AiProvider, circleId: string, actor: string | null): Promise<ProposeResult> {
  const [mem, rules, topics, people] = await Promise.all([
    a.from('memories')
      .select('id, title, summary, quote, life_area, feeling')
      .eq('circle_id', circleId)
      .in('trust_tag', ['remember', 'told'])
      .eq('archived', false)
      .eq('hidden_from_family', false) // rules are visible to the family: no evidence they may not see
      .order('strength', { ascending: false })
      .limit(MAX_MEMORIES),
    a.from('constitution_rules').select('text, status').eq('circle_id', circleId),
    a.from('sensitive_topics').select('id, topic, mode, gentle_reply').eq('circle_id', circleId),
    a.from('close_people').select('name, relation').eq('circle_id', circleId),
  ])
  if (mem.error || rules.error || topics.error || people.error) throw new Error('load failed')

  const topicList = (topics.data ?? []) as Topic[]
  const memories = ((mem.data ?? []) as EvidenceMemory[]).filter(
    (m) => !matchTopicsLexically([m.title, m.summary, m.quote].filter(Boolean).join(' '), topicList, people.data ?? []).length,
  )
  if (memories.length < MIN_MEMORIES) return { proposed: 0, reason: 'not_enough_memories' }

  const result = await proposeRules(provider, memories, rules.data ?? [], topicList.map((t) => t.topic))
  if (result.provider !== 'rules') {
    await auditAiCall(a, circleId, actor, 'constitution.propose', result.provider, result.model, result.usage, {
      prompt_version: result.promptVersion,
      items: result.value.length,
    })
  }
  // one by one: the unique index is on lower(btrim(text)); a rule that already exists is skipped
  let proposed = 0
  for (const r of result.value) {
    const { error } = await a
      .from('constitution_rules')
      .insert({ circle_id: circleId, text: r.text, evidence_memory_ids: r.evidence_ids, status: 'proposed', source: 'ai' })
    if (!error) proposed++
    else if (error.code !== '23505') throw new Error('insert failed')
  }
  return { proposed }
}
