// Personality constitution proposals (§8.4, §12 phase 7). Never confirms: proposals wait for the subject.
// Input: memories the family may see (remember/told, not archived, not hidden), minus anything touching a
// sensitive topic. Output: at most 5 new rules, each with evidence ids that were part of the input.
import { z } from 'zod'
import { handle, HttpError, json } from '../_shared/http.ts'
import { parseBody, requireConsents, requireManager, requireMember, requireUser } from '../_shared/context.ts'
import { auditAiCall, getProvider } from '../_shared/ai/index.ts'
import { AiUnavailable } from '../_shared/ai/types.ts'
import { proposeRules } from '../_shared/ai/constitutionTasks.ts'
import { matchTopicsLexically, type Topic } from '../_shared/hints/sensitive.ts'
import type { EvidenceMemory } from '../_shared/constitution/rules.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({ circle_id: z.string().uuid(), action: z.literal('propose') })
const MIN_MEMORIES = 2
const MAX_MEMORIES = 120

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`constitution:${ctx.userId}`, 6, 60_000)
    const { circle_id } = await parseBody(req, Body)
    requireManager(await requireMember(ctx, circle_id))
    await requireConsents(ctx, circle_id, ['core_storage', 'ai_processing'])

    const a = ctx.admin
    const [mem, rules, topics, people] = await Promise.all([
      a.from('memories')
        .select('id, title, summary, quote, life_area, feeling')
        .eq('circle_id', circle_id)
        .in('trust_tag', ['remember', 'told'])
        .eq('archived', false)
        .eq('hidden_from_family', false) // rules are visible to the family: no evidence they may not see
        .order('strength', { ascending: false })
        .limit(MAX_MEMORIES),
      a.from('constitution_rules').select('text, status').eq('circle_id', circle_id),
      a.from('sensitive_topics').select('id, topic, mode, gentle_reply').eq('circle_id', circle_id),
      a.from('close_people').select('name, relation').eq('circle_id', circle_id),
    ])
    if (mem.error || rules.error || topics.error || people.error) throw new HttpError(500, 'internal')

    const topicList = (topics.data ?? []) as Topic[]
    const memories = ((mem.data ?? []) as EvidenceMemory[]).filter(
      (m) => !matchTopicsLexically([m.title, m.summary, m.quote].filter(Boolean).join(' '), topicList, people.data ?? []).length,
    )
    if (memories.length < MIN_MEMORIES) return json({ proposed: 0, reason: 'not_enough_memories' })

    const provider = getProvider()
    let result
    try {
      result = await proposeRules(provider, memories, rules.data ?? [], topicList.map((t) => t.topic))
    } catch (err) {
      if (err instanceof AiUnavailable) throw new HttpError(503, 'ai_unavailable')
      throw err
    }
    if (result.provider !== 'rules') {
      await auditAiCall(a, circle_id, ctx.userId, 'constitution.propose', result.provider, result.model, result.usage, {
        prompt_version: result.promptVersion,
        items: result.value.length,
      })
    }
    if (!result.value.length) return json({ proposed: 0 })

    // one by one: the unique index is on lower(btrim(text)); a rule that already exists is skipped
    let proposed = 0
    for (const r of result.value) {
      const { error } = await a
        .from('constitution_rules')
        .insert({ circle_id, text: r.text, evidence_memory_ids: r.evidence_ids, status: 'proposed', source: 'ai' })
      if (!error) proposed++
      else if (error.code !== '23505') throw new HttpError(500, 'internal')
    }
    return json({ proposed })
  }),
)
