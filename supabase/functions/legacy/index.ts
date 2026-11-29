// After death (§12 phase 10): carries out what the database decided — the voice is deleted at the provider,
// and the will "delete" runs once its 30 days of farewell (after-death messages readable) are over.
import { z } from 'zod'
import { handle, HttpError, json } from '../_shared/http.ts'
import { parseBody, requireManager, requireMember, requireUser } from '../_shared/context.ts'
import { deleteCircle, VoiceDeleteFailed } from '../_shared/circleDelete.ts'
import { purgeVoice } from '../_shared/voice/index.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({ circle_id: z.string().uuid(), action: z.literal('run_due') })

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`legacy:${ctx.userId}`, 10, 60_000)
    const { circle_id } = await parseBody(req, Body)
    const role = requireManager(await requireMember(ctx, circle_id)) // the guardian, active since the death was confirmed

    const { data: st } = await ctx.admin.from('legacy_state').select('status, applied_option, delete_after').eq('circle_id', circle_id).maybeSingle()
    if (!st || st.status !== 'confirmed') return json({ done: [] })
    const done: string[] = []

    // the person's voice is never used after death; it is deleted at the provider
    const { data: v } = await ctx.admin.from('voice_profiles').select('status').eq('circle_id', circle_id).maybeSingle()
    if (v) {
      try {
        if (await purgeVoice(ctx.admin, circle_id, ctx.userId)) done.push('voice_deleted')
      } catch {
        throw new HttpError(503, 'voice_unavailable')
      }
    }

    if (st.applied_option === 'delete' && st.delete_after && new Date(st.delete_after).getTime() <= Date.now()) {
      try {
        await deleteCircle(ctx.admin, circle_id, ctx.userId, role, 'will')
      } catch (err) {
        if (err instanceof VoiceDeleteFailed) throw new HttpError(503, 'voice_unavailable')
        throw err
      }
      done.push('circle_deleted')
    }
    return json({ done, delete_after: st.applied_option === 'delete' ? st.delete_after : null })
  }),
)
