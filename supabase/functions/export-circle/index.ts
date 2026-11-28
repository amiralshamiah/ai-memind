// Export of the whole circle as JSON (§9.1). Subject or active guardian, fresh sign-in.
// Works while the circle is locked: the right to one's data does not depend on core_storage.
import { z } from "zod"
import { handle, json } from '../_shared/http.ts'
import { parseBody, requireManager, requireMember, requireRecentAuth, requireUser } from '../_shared/context.ts'
import { writeAudit } from '../_shared/audit.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({ circle_id: z.string().uuid() })

// deno-lint-ignore no-explicit-any
async function listAll(storage: any, prefix: string): Promise<string[]> {
  const out: string[] = []
  const { data } = await storage.list(prefix, { limit: 1000 })
  for (const item of data ?? []) {
    const path = `${prefix}/${item.name}`
    if (item.id === null) out.push(...(await listAll(storage, path)))
    else out.push(path)
  }
  return out
}

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`export:${ctx.userId}`, 5, 60_000)
    const { circle_id } = await parseBody(req, Body)
    const m = await requireMember(ctx, circle_id)
    const actorRole = requireManager(m)
    await requireRecentAuth(ctx)

    const a = ctx.admin
    const byCircle = (table: string, columns = '*') => a.from(table).select(columns).eq('circle_id', circle_id)
    const [circle, members, invites, consents, guardianship, topics, audit, people, interviews, turns, memories, memoryPeople, selfMessages, hints, reviews, meds, medEvents, appts, summaries, rules, voice] = await Promise.all([
      a.from('circles').select('id, created_at, subject_name, nickname, birth_year, disease_stage, is_demo').eq('id', circle_id).single(),
      byCircle('circle_members', 'user_id, role, is_guardian, joined_at, created_at'),
      byCircle('invites', 'id, role, email, created_at, expires_at, accepted_at'),
      byCircle('consent_events', 'key, granted, on_behalf, note, actor_user_id, created_at'),
      byCircle('guardianship', 'guardian_user_id, active, activated_at, doctor_confirmed_at, family_confirmed_at'),
      byCircle('sensitive_topics', 'id, topic, mode, gentle_reply, created_by, created_at'),
      byCircle('audit_log', 'action, actor_user_id, target_table, target_id, details, at'),
      byCircle('close_people', 'id, name, relation, relation_group, life_status, is_minor, photo_path, consent_status, consent_at, consent_decider_name, notes, created_at'),
      byCircle('interviews', 'id, life_area, started_at, ended_at'),
      byCircle('interview_turns', 'interview_id, speaker, text, life_area, audio_path, created_at'),
      byCircle('memories', 'id, title, summary, quote, place, when_text, life_area, feeling, intensity, source, trust_tag, hidden_from_family, pinned, created_at'),
      byCircle('memory_people', 'memory_id, person_id'),
      byCircle('self_messages', 'id, title, audio_path, transcript, hidden_from_family, created_at'),
      byCircle('hint_requests', 'id, kind, question_text, memory_id, person_id, level, max_level, status, remembered_at_level, created_at, closed_at'),
      byCircle('review_queue', 'memory_id, person_id, due_at, interval_days'),
      byCircle('medications', 'id, name, dose, times, notes, active, created_at'),
      byCircle('medication_events', 'medication_id, due_at, confirmed_at, confirmed_by'),
      byCircle('appointments', 'id, title, kind, person_id, starts_at, notes, created_at'),
      byCircle('daily_summaries', 'day, people_met, hints_used, mood, mood_entered_by, text'),
      byCircle('constitution_rules', 'id, text, evidence_memory_ids, status, source, note, reviewed_at, reviewed_by, on_behalf, created_at'),
      byCircle('voice_profiles', 'provider, provider_voice_id, status, approved_at, game_yes, game_no, created_at'),
    ])
    const userIds = (members.data ?? []).map((r: { user_id: string }) => r.user_id)
    const { data: profiles } = await a.from('profiles').select('user_id, display_name').in('user_id', userIds)
    const media = {
      photos: await listAll(a.storage.from('photos'), circle_id),
      audio: await listAll(a.storage.from('audio'), circle_id),
    }

    await writeAudit(a, { circle_id, actor_user_id: ctx.userId, action: 'circle.export', details: { as: actorRole } })
    return json(
      {
        format: 'memind-export/1',
        exported_at: new Date().toISOString(),
        circle: circle.data,
        members: members.data,
        profiles,
        invites: invites.data,
        consent_events: consents.data,
        guardianship: guardianship.data,
        sensitive_topics: topics.data,
        close_people: people.data,
        interviews: interviews.data,
        interview_turns: turns.data,
        memories: memories.data,
        memory_people: memoryPeople.data,
        self_messages: selfMessages.data,
        hint_requests: hints.data,
        review_queue: reviews.data,
        medications: meds.data,
        medication_events: medEvents.data,
        appointments: appts.data,
        daily_summaries: summaries.data,
        constitution_rules: rules.data,
        voice_profile: voice.data?.[0] ?? null,
        audit_log: audit.data,
        media_files: media, // media zip follows with phase 2/3 when there are files
      },
      200,
      { 'Content-Disposition': `attachment; filename="memind-export-${circle_id}.json"` },
    )
  }),
)
