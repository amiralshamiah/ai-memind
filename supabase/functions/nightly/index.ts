// Nightly job "digitales Schlafen" (§7.6), called at 02:00 Europe/Berlin by pg_cron (service role) for all
// circles, or by the subject / active guardian for their own circle ("Jetzt ausführen", tests).
// Idempotent per circle and day: database steps use the end of the day as reference time; steps with a model
// (proposals, drift check) run only on the first run of a day, so a rerun leaves everything as it was.
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@supabase/supabase-js'
import { handle, HttpError, json } from '../_shared/http.ts'
import { parseBody, requireManager, requireMember, requireUser } from '../_shared/context.ts'
import { writeAudit } from '../_shared/audit.ts'
import { getProvider } from '../_shared/ai/index.ts'
import { AiUnavailable } from '../_shared/ai/types.ts'
import { embedMissing } from '../_shared/memories/embed.ts'
import { proposeForCircle } from '../_shared/constitution/propose.ts'
import { runDriftCheck } from '../_shared/drift/check.ts'
import { deleteCircle } from '../_shared/circleDelete.ts'
import { purgeVoice } from '../_shared/voice/index.ts'
import { digest as ambientDigest } from '../_shared/ambient/run.ts'

const Body = z.object({
  circle_id: z.string().uuid().optional(),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

const berlinDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d)
export const yesterdayBerlin = () => berlinDate(new Date(Date.now() - 86_400_000))

async function consents(a: SupabaseClient, circleId: string) {
  const { data } = await a.from('consents_current').select('key, granted').eq('circle_id', circleId)
  return new Set((data ?? []).filter((r) => r.granted).map((r) => r.key as string))
}

async function sweepInterviewAudio(a: SupabaseClient, circleId: string, before: string): Promise<number> {
  // raw audio is deleted after transcription unless audio_keep (§1 principle 4); this catches leftovers
  const { data: rows } = await a.from('interview_turns').select('id, audio_path').eq('circle_id', circleId).not('audio_path', 'is', null).lt('created_at', before)
  const paths = (rows ?? []).map((r) => r.audio_path as string)
  if (!paths.length) return 0
  const { error } = await a.storage.from('audio').remove(paths)
  if (error) throw error
  await a.from('interview_turns').update({ audio_path: null }).in('id', (rows ?? []).map((r) => r.id))
  return paths.length
}

export async function runNight(a: SupabaseClient, circleId: string, day: string, actor: string | null) {
  const result: Record<string, unknown> = { day }
  const granted = await consents(a, circleId)
  if (!granted.has('core_storage')) return { ...result, skipped: 'locked' } // no processing without core storage (§6.1)

  // after death: the voice goes, and the will "delete" runs when its time has come (phase 10)
  const { data: legacy } = await a.from('legacy_state').select('status, applied_option, delete_after').eq('circle_id', circleId).maybeSingle()
  if (legacy?.status === 'confirmed') {
    result.voice_deleted = await purgeVoice(a, circleId, actor)
    if (legacy.applied_option === 'delete' && legacy.delete_after && new Date(legacy.delete_after).getTime() <= Date.now()) {
      const { data: g } = await a.from('guardianship').select('guardian_user_id').eq('circle_id', circleId).maybeSingle()
      await deleteCircle(a, circleId, g?.guardian_user_id ?? actor ?? '', 'guardian', 'will')
      return { ...result, circle_deleted: true }
    }
  }

  const { data: before } = await a.from('nightly_runs').select('runs').eq('circle_id', circleId).eq('day', day).maybeSingle()
  const firstRun = !before
  const ai = granted.has('ai_processing')
  const provider = getProvider()

  if (ai) result.embedded = await embedMissing(a, provider, circleId, actor)
  const { data: sql, error: sqlError } = await a.rpc('nightly_sql', { p_circle_id: circleId, p_day: day })
  if (sqlError) throw new Error(`nightly_sql: ${sqlError.message}`)
  Object.assign(result, sql)
  if (ai) {
    const { data: links } = await a.rpc('link_memories', { p_circle_id: circleId })
    result.linked = links ?? 0
  }
  // PROTOTYP Begleitmodus: what was not digested during the day, and the protocol's retention
  result.ambient = (await ambientDigest(a, circleId, actor)).memories
  const { data: expired } = await a.rpc('ambient_expired', { p_circle_id: circleId })
  if (expired?.length) {
    const paths = (expired as { storage_path: string | null }[]).map((e) => e.storage_path).filter(Boolean) as string[]
    if (paths.length) await a.storage.from('photos').remove(paths.filter((p) => !p.endsWith('.webm')))
    if (paths.length) await a.storage.from('audio').remove(paths.filter((p) => p.endsWith('.webm')))
    await a.from('ambient_segments').delete().in('id', (expired as { id: string }[]).map((e) => e.id))
  }
  result.ambient_expired = expired?.length ?? 0

  const dayEnd = new Date(`${day}T23:59:59+01:00`).toISOString()
  result.audio_removed = granted.has('audio_keep') ? 0 : await sweepInterviewAudio(a, circleId, dayEnd)

  // model steps: only on the first run of a day (a model may answer differently the second time)
  if (ai && firstRun) {
    try {
      const weekAgo = new Date(Date.parse(dayEnd) - 7 * 86_400_000).toISOString()
      const { count } = await a.from('constitution_rules').select('id', { count: 'exact', head: true })
        .eq('circle_id', circleId).eq('source', 'ai').gte('created_at', weekAgo)
      result.proposed = (count ?? 0) > 0 ? 0 : (await proposeForCircle(a, provider, circleId, actor)).proposed // at most weekly (§12 phase 7)
      result.drift = await runDriftCheck(a, provider, circleId, `${day.slice(0, 7)}-01`, actor)
    } catch (err) {
      if (!(err instanceof AiUnavailable)) throw err
      result.ai = 'unavailable' // the database steps are done; the model steps wait for tomorrow
    }
  }

  await a.rpc('record_nightly_run', { p_circle_id: circleId, p_day: day, p_result: result })
  await writeAudit(a, { circle_id: circleId, actor_user_id: actor, action: 'nightly.run', details: { ...result, first_run: firstRun } })
  return result
}

Deno.serve(
  handle(async (req) => {
    const body = await parseBody(req.clone(), Body)
    const day = body.day ?? yesterdayBerlin()
    if (day > yesterdayBerlin()) throw new HttpError(400, 'day_not_finished')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const isSystem = req.headers.get('Authorization') === `Bearer ${serviceKey}`

    if (isSystem) {
      const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
      let ids: string[]
      if (body.circle_id) ids = [body.circle_id]
      else ids = ((await admin.from('circles').select('id')).data ?? []).map((c) => c.id as string)
      const results: Record<string, unknown> = {}
      for (const id of ids) {
        try {
          results[id] = await runNight(admin, id, day, null)
        } catch (err) {
          // one circle never stops the others; the error is logged without content
          console.error('nightly failed', id.slice(0, 8), err instanceof Error ? err.message.slice(0, 120) : 'unknown')
          results[id] = { error: true }
        }
      }
      return json({ day, circles: ids.length, results })
    }

    const ctx = await requireUser(req)
    if (!body.circle_id) throw new HttpError(400, 'invalid_input')
    requireManager(await requireMember(ctx, body.circle_id))
    return json(await runNight(ctx.admin, body.circle_id, day, ctx.userId))
  }),
)
