// Full delete (§9.1): storage objects, provider voice, all rows; then one final entry outside the circle.
import { z } from "zod"
import { handle, HttpError, json } from '../_shared/http.ts'
import { parseBody, requireManager, requireMember, requireRecentAuth, requireUser } from '../_shared/context.ts'
import { rateLimit } from '../_shared/ratelimit.ts'
import { purgeVoice } from '../_shared/voice/index.ts'

const Body = z.object({ circle_id: z.string().uuid(), confirm_name: z.string().min(1).max(120) })
const BUCKETS = ['photos', 'audio'] as const

// deno-lint-ignore no-explicit-any
async function listAll(storage: any, prefix: string): Promise<string[]> {
  const out: string[] = []
  const { data, error } = await storage.list(prefix, { limit: 1000 })
  if (error) throw error
  for (const item of data ?? []) {
    const path = `${prefix}/${item.name}`
    if (item.id === null) out.push(...(await listAll(storage, path)))
    else out.push(path)
  }
  return out
}

async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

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

    // 1. storage objects (voice samples included)
    const counts: Record<string, number> = {}
    for (const bucket of BUCKETS) {
      const storage = a.storage.from(bucket)
      const paths = await listAll(storage, circle_id)
      for (let i = 0; i < paths.length; i += 100) {
        const { error } = await storage.remove(paths.slice(i, i + 100))
        if (error) throw error
      }
      counts[`storage_${bucket}`] = paths.length
    }

    // 2. cloned voice at the provider, before any row goes: if the provider refuses, nothing else is deleted
    try {
      counts.provider_voices = (await purgeVoice(a, circle_id, ctx.userId)) ? 1 : 0
    } catch {
      throw new HttpError(503, 'voice_unavailable')
    }

    // 3. rows (every table references circles with on delete cascade, the audit log included)
    for (const t of ['circle_members', 'consent_events', 'sensitive_topics', 'close_people', 'interviews', 'memories', 'self_messages', 'hint_requests', 'review_queue', 'medications', 'appointments', 'daily_summaries', 'constitution_rules', 'audit_log', 'invites']) {
      const { count } = await a.from(t).select('*', { count: 'exact', head: true }).eq('circle_id', circle_id)
      counts[t] = count ?? 0
    }
    const { error: delErr } = await a.from('circles').delete().eq('id', circle_id)
    if (delErr) throw delErr

    // 4. final entry outside the circle: who, when, no content
    const { error: logErr } = await a.from('deletion_log').insert({
      circle_ref: await sha256(circle_id),
      deleted_by: ctx.userId,
      actor_role: actorRole,
      counts,
    })
    if (logErr) throw logErr

    return json({ deleted: true })
  }),
)
