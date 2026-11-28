// Revoking audio_keep deletes kept interview audio (§6.1). Called right after the revocation;
// the nightly job (phase 11) repeats it as a safety net.
import { z } from 'zod'
import { handle, HttpError, json } from '../_shared/http.ts'
import { parseBody, requireManager, requireMember, requireUser } from '../_shared/context.ts'
import { writeAudit } from '../_shared/audit.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({ circle_id: z.string().uuid() })

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`purge:${ctx.userId}`, 10, 60_000)
    const { circle_id } = await parseBody(req, Body)
    requireManager(await requireMember(ctx, circle_id))
    const { data: keep } = await ctx.admin.from('consents_current').select('granted').eq('circle_id', circle_id).eq('key', 'audio_keep').maybeSingle()
    if (keep?.granted) throw new HttpError(409, 'audio_keep_granted')

    const { data: rows } = await ctx.admin.from('interview_turns').select('id, audio_path').eq('circle_id', circle_id).not('audio_path', 'is', null)
    const paths = (rows ?? []).map((r: { audio_path: string }) => r.audio_path)
    // also anything left in the circle's interview folders
    const bucket = ctx.admin.storage.from('audio')
    const { data: folders } = await bucket.list(`${circle_id}/interviews`, { limit: 1000 })
    for (const f of folders ?? []) {
      const { data: files } = await bucket.list(`${circle_id}/interviews/${f.name}`, { limit: 1000 })
      for (const file of files ?? []) paths.push(`${circle_id}/interviews/${f.name}/${file.name}`)
    }
    const unique = [...new Set(paths)]
    for (let i = 0; i < unique.length; i += 100) {
      const { error } = await bucket.remove(unique.slice(i, i + 100))
      if (error) throw error
    }
    if (rows?.length) await ctx.admin.from('interview_turns').update({ audio_path: null }).eq('circle_id', circle_id).not('audio_path', 'is', null)
    await writeAudit(ctx.admin, { circle_id, actor_user_id: ctx.userId, action: 'audio.purged', details: { files: unique.length } })
    return json({ deleted: unique.length })
  }),
)
