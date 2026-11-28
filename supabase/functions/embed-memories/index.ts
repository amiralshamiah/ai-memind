// Embeddings for memories that have none yet (manual entries, edited texts). Needs ai_processing.
import { z } from 'zod'
import { handle, json } from '../_shared/http.ts'
import { parseBody, requireConsents, requireMember, requireUser } from '../_shared/context.ts'
import { auditAiCall, getProvider } from '../_shared/ai/index.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({ circle_id: z.string().uuid() })

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`embed-memories:${ctx.userId}`, 30, 60_000)
    const { circle_id } = await parseBody(req, Body)
    await requireMember(ctx, circle_id, ['subject', 'family'])
    await requireConsents(ctx, circle_id, ['core_storage', 'ai_processing'])

    const { data, error } = await ctx.admin
      .from('memories')
      .select('id, title, summary, quote')
      .eq('circle_id', circle_id)
      .is('embedding', null)
      .limit(100)
    if (error) throw error
    if (!data?.length) return json({ embedded: 0 })
    const provider = getProvider()
    const res = await provider.embed(data.map((m) => [m.title, m.summary, m.quote].filter(Boolean).join('\n')))
    for (let i = 0; i < data.length; i++) {
      const { error: upError } = await ctx.admin.from('memories').update({ embedding: `[${res.vectors[i]!.join(',')}]` }).eq('id', data[i]!.id)
      if (upError) throw upError
    }
    await auditAiCall(ctx.admin, circle_id, ctx.userId, 'memories.embed', res.provider, res.model, res.usage, { items: data.length })
    return json({ embedded: data.length })
  }),
)
