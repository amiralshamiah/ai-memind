// Personality constitution proposals (§8.4, §12 phase 7). Never confirms: proposals wait for the subject.
// Input: memories the family may see (remember/told, not archived, not hidden), minus anything touching a
// sensitive topic. Output: at most 5 new rules, each with evidence ids that were part of the input.
import { z } from 'zod'
import { handle, HttpError, json } from '../_shared/http.ts'
import { parseBody, requireConsents, requireManager, requireMember, requireUser } from '../_shared/context.ts'
import { getProvider } from '../_shared/ai/index.ts'
import { AiUnavailable } from '../_shared/ai/types.ts'
import { proposeForCircle } from '../_shared/constitution/propose.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({ circle_id: z.string().uuid(), action: z.literal('propose') })

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`constitution:${ctx.userId}`, 6, 60_000)
    const { circle_id } = await parseBody(req, Body)
    requireManager(await requireMember(ctx, circle_id))
    await requireConsents(ctx, circle_id, ['core_storage', 'ai_processing'])
    try {
      return json(await proposeForCircle(ctx.admin, getProvider(), circle_id, ctx.userId))
    } catch (err) {
      if (err instanceof AiUnavailable) throw new HttpError(503, 'ai_unavailable')
      throw err
    }
  }),
)
