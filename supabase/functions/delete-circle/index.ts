// Full delete (§9.1): storage objects, provider voice, all rows; then one final entry outside the circle.
import { z } from "zod"
import { handle, HttpError, json } from '../_shared/http.ts'
import { parseBody, requireManager, requireMember, requireRecentAuth, requireUser } from '../_shared/context.ts'
import { rateLimit } from '../_shared/ratelimit.ts'
import { deleteCircle, VoiceDeleteFailed } from '../_shared/circleDelete.ts'

const Body = z.object({ circle_id: z.string().uuid(), confirm_name: z.string().min(1).max(120) })

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`delete:${ctx.userId}`, 3, 60_000)
    const { circle_id, confirm_name } = await parseBody(req, Body)
    const m = await requireMember(ctx, circle_id)
    const actorRole = requireManager(m)
    await requireRecentAuth(ctx)

    const a = ctx.admin
    const { data: circle } = await a.from('circles').select('subject_name').eq('id', circle_id).single()
    if (!circle || circle.subject_name.trim() !== confirm_name.trim()) throw new HttpError(400, 'confirm_name_mismatch')

    try {
      await deleteCircle(a, circle_id, ctx.userId, actorRole)
    } catch (err) {
      if (err instanceof VoiceDeleteFailed) throw new HttpError(503, 'voice_unavailable')
      throw err
    }

    return json({ deleted: true })
  }),
)
