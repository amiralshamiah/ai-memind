// Full delete of a circle (§9.1, §1 principle 5): provider voice, storage objects, all rows, then one
// final entry outside the circle. Used by "delete-circle" and by the will "delete" after death (phase 10).
import type { SupabaseClient } from '@supabase/supabase-js'
import { purgeVoice } from './voice/index.ts'

const BUCKETS = ['photos', 'audio'] as const
const COUNTED = ['circle_members', 'consent_events', 'sensitive_topics', 'close_people', 'interviews', 'memories', 'self_messages', 'hint_requests',
  'review_queue', 'medications', 'appointments', 'daily_summaries', 'constitution_rules', 'reports', 'doctor_notes', 'sealed_messages', 'audit_log', 'invites']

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

export class VoiceDeleteFailed extends Error {}

export async function deleteCircle(a: SupabaseClient, circleId: string, actor: string, actorRole: 'subject' | 'guardian', reason = 'request') {
  const counts: Record<string, number> = {}

  // 1. the cloned voice at the provider first: if the provider refuses, nothing else is deleted
  try {
    counts.provider_voices = (await purgeVoice(a, circleId, actor)) ? 1 : 0
  } catch {
    throw new VoiceDeleteFailed()
  }

  // 2. storage objects (voice samples, sealed audio, photos)
  for (const bucket of BUCKETS) {
    const storage = a.storage.from(bucket)
    const paths = await listAll(storage, circleId)
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await storage.remove(paths.slice(i, i + 100))
      if (error) throw error
    }
    counts[`storage_${bucket}`] = paths.length
  }

  // 3. rows (every table references circles with on delete cascade, the audit log included)
  for (const t of COUNTED) {
    const { count } = await a.from(t).select('*', { count: 'exact', head: true }).eq('circle_id', circleId)
    counts[t] = count ?? 0
  }
  const { error: delErr } = await a.from('circles').delete().eq('id', circleId)
  if (delErr) throw delErr

  // 4. final entry outside the circle: who, when, why, no content
  const { error: logErr } = await a.from('deletion_log').insert({
    circle_ref: await sha256(circleId),
    deleted_by: actor,
    actor_role: actorRole,
    counts: { ...counts, reason },
  })
  if (logErr) throw logErr
}
