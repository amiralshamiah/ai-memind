// Computes embeddings for a circle's sensitive topics (§7.5). Needs core_storage + ai_processing.
import { z } from "zod"
import { handle, json } from '../_shared/http.ts'
import { parseBody, requireConsents, requireMember, requireUser } from '../_shared/context.ts'
import { auditAiCall, getProvider } from '../_shared/ai/index.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({ circle_id: z.string().uuid() })

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`embed:${ctx.userId}`, 20, 60_000)
    const { circle_id } = await parseBody(req, Body)
    await requireMember(ctx, circle_id, ['subject', 'family'])
    await requireConsents(ctx, circle_id, ['core_storage', 'ai_processing'])

    const { data: topics, error } = await ctx.admin
      .from('sensitive_topics')
      .select('id, topic')
      .eq('circle_id', circle_id)
      .is('embedding', null)
      .limit(100)
    if (error) throw error
    if (!topics?.length) return json({ embedded: 0 })

    const provider = getProvider()
    const result = await provider.embed(topics.map((t) => t.topic))
    for (let i = 0; i < topics.length; i++) {
      const vec = result.vectors[i]!
      const { error: upErr } = await ctx.admin
        .from('sensitive_topics')
        .update({ embedding: `[${vec.join(',')}]` })
        .eq('id', topics[i]!.id)
      if (upErr) throw upErr
    }
    await auditAiCall(ctx.admin, circle_id, ctx.userId, 'sensitive_topics.embed', result.provider, result.model, result.usage, {
      items: topics.length,
    })
    return json({ embedded: topics.length })
  }),
)
