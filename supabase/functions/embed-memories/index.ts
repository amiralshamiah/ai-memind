// Embeddings for memories that have none yet (manual entries, edited texts). Needs ai_processing.
import { z } from 'zod'
import { handle, json } from '../_shared/http.ts'
import { parseBody, requireConsents, requireMember, requireUser } from '../_shared/context.ts'
import { getProvider } from '../_shared/ai/index.ts'
import { embedMissing } from '../_shared/memories/embed.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({ circle_id: z.string().uuid() })

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`embed-memories:${ctx.userId}`, 30, 60_000)
    const { circle_id } = await parseBody(req, Body)
    await requireMember(ctx, circle_id, ['subject', 'family'])
    await requireConsents(ctx, circle_id, ['core_storage', 'ai_processing'])

    return json({ embedded: await embedMissing(ctx.admin, getProvider(), circle_id, ctx.userId) })
  }),
)
