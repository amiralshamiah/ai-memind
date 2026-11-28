// Memory search (§12 phase 4): semantic + full text. Without ai_processing it falls back to text only.
// Visibility (hidden_from_family, family_access) is enforced by search_memories() for the calling user.
import { z } from 'zod'
import { handle, json } from '../_shared/http.ts'
import { parseBody, requireMember, requireUser } from '../_shared/context.ts'
import { auditAiCall, getProvider } from '../_shared/ai/index.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({ circle_id: z.string().uuid(), query: z.string().trim().min(1).max(300), limit: z.number().int().min(1).max(50).optional() })

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`search:${ctx.userId}`, 60, 60_000)
    const { circle_id, query, limit } = await parseBody(req, Body)
    await requireMember(ctx, circle_id, ['subject', 'family'])

    const { data: consents } = await ctx.admin
      .from('consents_current')
      .select('key, granted')
      .eq('circle_id', circle_id)
      .in('key', ['core_storage', 'ai_processing'])
    const granted = (k: string) => Boolean(consents?.find((c) => c.key === k && c.granted))

    let embedding: string | null = null
    if (granted('core_storage') && granted('ai_processing')) {
      const res = await getProvider().embed([query])
      embedding = `[${res.vectors[0]!.join(',')}]`
      await auditAiCall(ctx.admin, circle_id, ctx.userId, 'memories.search', res.provider, res.model, res.usage)
    }
    // as the user: auth.uid() decides what they may see
    const { data, error } = await ctx.user.rpc('search_memories', {
      p_circle_id: circle_id,
      p_query: query,
      p_embedding: embedding,
      p_limit: limit ?? 20,
    })
    if (error) throw error
    return json({ results: data ?? [], semantic: embedding !== null })
  }),
)
