// "Was würde er sagen?" (§8.5, §12 phase 8): family (and the subject, to try it) ask the AI copy.
// Every answer carries a trust label decided by the server, and the UI always shows the AI notice.
import { z } from 'zod'
import { handle, HttpError, json } from '../_shared/http.ts'
import { parseBody, requireConsents, requireMember, requireUser } from '../_shared/context.ts'
import { auditAiCall, getProvider } from '../_shared/ai/index.ts'
import { AiUnavailable } from '../_shared/ai/types.ts'
import { judgeSensitive } from '../_shared/ai/hintTasks.ts'
import { twinAnswer } from '../_shared/ai/twinTasks.ts'
import { matchTopicsLexically, type KnownPerson, type Topic } from '../_shared/hints/sensitive.ts'
import { constitutionSection, type ConstitutionRow } from '../_shared/twin/constitution.ts'
import { asksForDecision, mockTwinAnswer, NO_DECISION_ANSWER, PROTECTED_ANSWER, UNKNOWN_ANSWER, type TwinAnswer, type TwinMemory } from '../_shared/twin/answer.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({ circle_id: z.string().uuid(), question: z.string().trim().min(3).max(300) })
const TOP = 8
// session limits (§12 phase 10): questions per person and day
export const DAILY_LIMIT = { alive: 30, legacy: 20 } as const

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`twin:${ctx.userId}`, 10, 60_000)
    const { circle_id, question } = await parseBody(req, Body)
    const m = await requireMember(ctx, circle_id, ['subject', 'family'])
    await requireConsents(ctx, circle_id, m.role === 'family' ? ['core_storage', 'ai_processing', 'family_access'] : ['core_storage', 'ai_processing'])

    const fixed = (answer: string, kind: TwinAnswer['kind']) => respond({ answer, trust: 'unknown', evidence_ids: [], kind }, [])
    const respond = (a: TwinAnswer, memories: TwinMemory[]) =>
      json({
        ...a,
        evidence: a.evidence_ids.map((id) => ({ id, title: memories.find((x) => x.id === id)?.title ?? '' })),
        ai_notice: true, // the UI must always say this is an AI copy (§10)
        legacy,
      })

    // after death only the people the will names, only for its duration (§12 phase 10)
    const { data: access } = await ctx.user.rpc('twin_access', { p_circle_id: circle_id })
    if (access === 'closed') throw new HttpError(403, 'twin_closed')
    const legacy = access === 'legacy'
    const { data: allowed } = await ctx.user.rpc('twin_take_question', { p_circle_id: circle_id, p_limit: DAILY_LIMIT[legacy ? 'legacy' : 'alive'] })
    if (allowed === false) throw new HttpError(429, 'twin_daily_limit', { limit: DAILY_LIMIT[legacy ? 'legacy' : 'alive'] })

    if (asksForDecision(question)) return fixed(NO_DECISION_ANSWER, 'no_decision')

    const a = ctx.admin
    const [circle, topicsRes, peopleRes, rulesRes] = await Promise.all([
      a.from('circles').select('subject_name, nickname').eq('id', circle_id).single(),
      a.from('sensitive_topics').select('id, topic, mode, gentle_reply').eq('circle_id', circle_id),
      a.from('close_people').select('name, relation').eq('circle_id', circle_id),
      a.from('constitution_rules').select('id, text, status').eq('circle_id', circle_id),
    ])
    const topics = (topicsRes.data ?? []) as Topic[]
    const known = (peopleRes.data ?? []) as KnownPerson[]
    const never = topics.filter((t) => t.mode === 'never')
    if (matchTopicsLexically(question, never, known).length) return fixed(PROTECTED_ANSWER, 'protected')

    const provider = getProvider()
    const emb = await provider.embed([question])
    await auditAiCall(a, circle_id, ctx.userId, 'twin.embed', emb.provider, emb.model, emb.usage)
    // the user's client: search_memories applies the caller's visibility (family never sees hidden memories)
    const { data: hits, error } = await ctx.user.rpc('search_memories', {
      p_circle_id: circle_id,
      p_query: question,
      p_embedding: `[${emb.vectors[0]!.join(',')}]`,
      p_limit: TOP * 2,
    })
    if (error) throw new HttpError(500, 'internal')
    const scores = new Map(((hits ?? []) as { id: string; score: number }[]).map((h) => [h.id, h.score]))
    const { data: rows } = scores.size
      ? await a.from('memories').select('id, title, summary, quote, trust_tag, archived').in('id', [...scores.keys()])
      : { data: [] }
    const memories = ((rows ?? []) as (TwinMemory & { archived: boolean })[])
      .filter((x) => !x.archived && x.trust_tag !== 'unknown')
      .filter((x) => !matchTopicsLexically([x.title, x.summary, x.quote].filter(Boolean).join(' '), never, known).length)
      .sort((x, y) => (scores.get(y.id) ?? 0) - (scores.get(x.id) ?? 0))
      .slice(0, TOP)
      .map(({ archived: _archived, ...rest }) => rest as TwinMemory)

    if (provider.name === 'mock') {
      return respond(mockTwinAnswer(memories.map((memory) => ({ memory, score: scores.get(memory.id) ?? 0 }))), memories)
    }

    // meaning check for protected topics (fail safe: no answer if the judge is unavailable)
    let safe = memories
    try {
      if (never.length) {
        const judged = await judgeSensitive(provider, [{ id: 'q', text: question }, ...memories.map((x) => ({ id: x.id, text: [x.title, x.summary, x.quote].filter(Boolean).join(' ') }))], never, known)
        await auditAiCall(a, circle_id, ctx.userId, 'twin.sensitive', judged.provider, judged.model, judged.usage, { prompt_version: judged.promptVersion })
        if (judged.matches.get('q')?.size) return fixed(PROTECTED_ANSWER, 'protected')
        safe = memories.filter((x) => !judged.matches.get(x.id)?.size)
      }
      const name = circle.data?.nickname ?? circle.data?.subject_name ?? 'der Person'
      const res = await twinAnswer(provider, name, question, safe, constitutionSection((rulesRes.data ?? []) as ConstitutionRow[]), topics.filter((t) => t.mode === 'gentle').map((t) => t.topic))
      await auditAiCall(a, circle_id, ctx.userId, 'twin.answer', res.provider, res.model, res.usage, { prompt_version: res.promptVersion, trust: res.value.trust })
      return respond(res.value, safe)
    } catch (err) {
      if (err instanceof AiUnavailable) return fixed(UNKNOWN_ANSWER, 'unknown')
      throw err
    }
  }),
)
