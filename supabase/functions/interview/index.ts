// Biography interview (§7.1, §8.3). Only the person themselves, with core_storage + ai_processing.
// Voice answers additionally need interviews_audio; raw audio is deleted after transcription unless audio_keep.
import { z } from 'zod'
import { handle, HttpError, json } from '../_shared/http.ts'
import { requireConsents, requireMember, requireUser, type Ctx } from '../_shared/context.ts'
import { auditAiCall, getProvider } from '../_shared/ai/index.ts'
import { extractMemories, followUp } from '../_shared/ai/tasks.ts'
import { AiUnavailable } from '../_shared/ai/types.ts'
import { rateLimit } from '../_shared/ratelimit.ts'
import { LIFE_AREAS, type LifeArea } from '../_shared/interview/areas.ts'
import { chooseArea, CLOSING, detectSadness, openingQuestion, SAD_REPLY, type Coverage } from '../_shared/interview/engine.ts'
import { validateExtraction } from '../_shared/interview/extract.ts'

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), circle_id: z.string().uuid(), again: z.boolean().optional() }),
  z.object({
    action: z.literal('answer'),
    interview_id: z.string().uuid(),
    text: z.string().min(1).max(4000).optional(),
    audio_path: z.string().max(300).optional(),
  }),
  z.object({ action: z.literal('change_area'), interview_id: z.string().uuid() }),
  z.object({ action: z.literal('end'), interview_id: z.string().uuid() }),
])

type Turn = { speaker: 'ai' | 'subject'; text: string; life_area: LifeArea | null }

async function loadInterview(ctx: Ctx, id: string) {
  const { data } = await ctx.admin.from('interviews').select('id, circle_id, life_area, started_at, ended_at').eq('id', id).maybeSingle()
  if (!data) throw new HttpError(404, 'not_found')
  await requireMember(ctx, data.circle_id, ['subject'])
  await requireConsents(ctx, data.circle_id, ['core_storage', 'ai_processing'])
  if (data.ended_at) throw new HttpError(409, 'interview_ended')
  return data as { id: string; circle_id: string; life_area: LifeArea; started_at: string; ended_at: string | null }
}

async function turns(ctx: Ctx, interviewId: string): Promise<Turn[]> {
  const { data } = await ctx.admin
    .from('interview_turns')
    .select('speaker, text, life_area')
    .eq('interview_id', interviewId)
    .order('created_at')
  return ((data ?? []) as Turn[]).filter((t) => t.text)
}

async function addTurn(ctx: Ctx, interviewId: string, circleId: string, speaker: 'ai' | 'subject', text: string, area: LifeArea, audioPath: string | null = null) {
  const { error } = await ctx.admin
    .from('interview_turns')
    .insert({ interview_id: interviewId, circle_id: circleId, speaker, text, life_area: area, audio_path: audioPath })
  if (error) throw error
}

async function circleContext(ctx: Ctx, circleId: string) {
  const [people, topics, coverage] = await Promise.all([
    ctx.admin.from('close_people').select('id, name').eq('circle_id', circleId),
    ctx.admin.from('sensitive_topics').select('topic, mode').eq('circle_id', circleId),
    ctx.admin.from('memories').select('life_area').eq('circle_id', circleId).eq('archived', false),
  ])
  const counts: Coverage[] = LIFE_AREAS.map((a) => ({
    life_area: a,
    memories: (coverage.data ?? []).filter((m: { life_area: string }) => m.life_area === a).length,
  }))
  return { people: (people.data ?? []) as { id: string; name: string }[], topics: topics.data ?? [], coverage: counts }
}

const berlinDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d)

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`interview:${ctx.userId}`, 60, 60_000)
    const parsed = Body.safeParse(await req.json().catch(() => null))
    if (!parsed.success) throw new HttpError(400, 'invalid_input')
    const body = parsed.data
    const provider = getProvider()

    if (body.action === 'start') {
      await requireMember(ctx, body.circle_id, ['subject'])
      await requireConsents(ctx, body.circle_id, ['core_storage', 'ai_processing'])
      const { data: recent } = await ctx.admin
        .from('interviews')
        .select('id, life_area, started_at, ended_at')
        .eq('circle_id', body.circle_id)
        .order('started_at', { ascending: false })
        .limit(1)
      const last = recent?.[0] as { id: string; life_area: LifeArea; started_at: string; ended_at: string | null } | undefined
      // One session per day (§7.1): resume today's open one; after it ended, only on explicit request.
      if (last && berlinDay(new Date(last.started_at)) === berlinDay(new Date())) {
        if (!last.ended_at) return json({ interview_id: last.id, life_area: last.life_area, turns: await turns(ctx, last.id), resumed: true, ai: provider.name })
        if (!body.again) return json({ status: 'done_today' })
      }
      const c = await circleContext(ctx, body.circle_id)
      let area = chooseArea(c.coverage)
      let previousStory: string | null = null
      // Follow up on a story from the previous session when its area is still thin (§7.1).
      if (last?.ended_at) {
        const { data: mem } = await ctx.admin
          .from('memories')
          .select('title, life_area')
          .eq('interview_id', last.id)
          .order('created_at', { ascending: false })
          .limit(1)
        const story = mem?.[0] as { title: string; life_area: LifeArea } | undefined
        if (story && (c.coverage.find((x) => x.life_area === story.life_area)?.memories ?? 0) < 3) {
          area = story.life_area
          previousStory = story.title.replace(/ …$/, '')
        }
      }
      const { data: created, error } = await ctx.admin.from('interviews').insert({ circle_id: body.circle_id, life_area: area }).select('id').single()
      if (error) throw error
      const question = openingQuestion(area, previousStory)
      await addTurn(ctx, created.id, body.circle_id, 'ai', question, area)
      return json({ interview_id: created.id, life_area: area, turns: [{ speaker: 'ai', text: question, life_area: area }], resumed: false, ai: provider.name })
    }

    const interview = await loadInterview(ctx, body.interview_id)
    const area = interview.life_area

    if (body.action === 'answer') {
      let text = body.text?.trim() ?? ''
      let keptAudio: string | null = null
      if (body.audio_path) {
        if (!body.audio_path.startsWith(`${interview.circle_id}/interviews/${interview.id}/`)) throw new HttpError(400, 'invalid_audio_path')
        await requireConsents(ctx, interview.circle_id, ['interviews_audio'])
        const bucket = ctx.admin.storage.from('audio')
        const { data: file, error: dlError } = await bucket.download(body.audio_path)
        if (dlError || !file) throw new HttpError(400, 'audio_not_found')
        const stt = await provider.transcribe(new Uint8Array(await file.arrayBuffer()), file.type || 'audio/webm')
        await auditAiCall(ctx.admin, interview.circle_id, ctx.userId, 'interview.transcribe', stt.provider, stt.model, stt.usage)
        const { data: keep } = await ctx.admin
          .from('consents_current')
          .select('granted')
          .eq('circle_id', interview.circle_id)
          .eq('key', 'audio_keep')
          .maybeSingle()
        if (keep?.granted) keptAudio = body.audio_path
        else {
          const { error: rmError } = await bucket.remove([body.audio_path]) // raw audio is deleted after transcription (§4)
          if (rmError) throw rmError
        }
        text = stt.text.trim()
        if (!text) return json({ transcribed: false, audio_deleted: keptAudio === null })
      }
      if (!text) throw new HttpError(400, 'invalid_input')
      await addTurn(ctx, interview.id, interview.circle_id, 'subject', text, area, keptAudio)

      if (detectSadness(text)) {
        // slow down, acknowledge, offer to change the subject or add a sensitive topic (§7.1)
        await addTurn(ctx, interview.id, interview.circle_id, 'ai', SAD_REPLY, area)
        return json({ question: SAD_REPLY, sad: true, transcribed: Boolean(body.audio_path) || undefined })
      }
      const history = await turns(ctx, interview.id)
      const c = await circleContext(ctx, interview.circle_id)
      const subjectTurns = history.filter((t) => t.speaker === 'subject').length
      const q = await followUp(provider, area, history, subjectTurns - 1, c.people, c.topics)
      await auditAiCall(ctx.admin, interview.circle_id, ctx.userId, 'interview.follow_up', q.provider, q.model, q.usage, {
        prompt: q.promptVersion,
        ...(q.fallback ? { fallback: 'rules' } : {}),
      })
      await addTurn(ctx, interview.id, interview.circle_id, 'ai', q.value, area)
      return json({ question: q.value, sad: false, transcribed: Boolean(body.audio_path) || undefined, text: body.audio_path ? text : undefined })
    }

    if (body.action === 'change_area') {
      const c = await circleContext(ctx, interview.circle_id)
      const next = chooseArea(c.coverage, [area])
      await ctx.admin.from('interviews').update({ life_area: next }).eq('id', interview.id)
      const question = openingQuestion(next)
      await addTurn(ctx, interview.id, interview.circle_id, 'ai', question, next)
      return json({ question, life_area: next })
    }

    // end: extract memories (§8.3), link people, coverage follows from the memories
    const history = await turns(ctx, interview.id)
    const subjectTurns = history
      .filter((t) => t.speaker === 'subject')
      .map((t) => ({ text: t.text, life_area: (t.life_area ?? area) as LifeArea }))
    const c = await circleContext(ctx, interview.circle_id)
    let extracted
    try {
      extracted = await extractMemories(provider, subjectTurns, c.people)
    } catch (err) {
      if (err instanceof AiUnavailable) {
        await auditAiCall(ctx.admin, interview.circle_id, ctx.userId, 'interview.extract', provider.name, 'unknown', { inputTokens: 0, outputTokens: 0 }, {
          failed: err.reason,
        })
        // the interview stays open; nothing is lost, the person can end it again later
        throw new HttpError(503, 'ai_unavailable')
      }
      throw err
    }
    await auditAiCall(ctx.admin, interview.circle_id, ctx.userId, 'interview.extract', extracted.provider, extracted.model, extracted.usage, {
      prompt: extracted.promptVersion,
      items: extracted.value.length,
    })
    const valid = validateExtraction(extracted.value, subjectTurns.map((t) => t.text).join('\n'), c.people, LIFE_AREAS)

    const created: { id: string; title: string; quote: string; people: string[] }[] = []
    const proposed = new Map<string, string[]>()
    if (valid.length) {
      const emb = await provider.embed(valid.map((m) => `${m.title}\n${m.summary}`))
      await auditAiCall(ctx.admin, interview.circle_id, ctx.userId, 'memories.embed', emb.provider, emb.model, emb.usage, { items: valid.length })
      for (let i = 0; i < valid.length; i++) {
        const m = valid[i]!
        const { data: row, error } = await ctx.admin
          .from('memories')
          .insert({
            circle_id: interview.circle_id,
            title: m.title,
            summary: m.summary,
            quote: m.quote,
            place: m.place,
            when_text: m.when_text,
            life_area: m.life_area,
            feeling: m.feeling,
            intensity: m.intensity,
            source: 'interview',
            source_user_id: ctx.userId,
            interview_id: interview.id,
            trust_tag: 'remember',
            embedding: `[${emb.vectors[i]!.join(',')}]`,
          })
          .select('id')
          .single()
        if (error) throw error
        if (m.personIds.length) {
          const { error: linkError } = await ctx.admin
            .from('memory_people')
            .insert(m.personIds.map((person_id) => ({ memory_id: row.id, person_id, circle_id: interview.circle_id })))
          if (linkError) throw linkError
        }
        for (const name of m.proposed) proposed.set(name, [...(proposed.get(name) ?? []), row.id])
        created.push({ id: row.id, title: m.title, quote: m.quote, people: c.people.filter((p) => m.personIds.includes(p.id)).map((p) => p.name) })
      }
    }
    const proposedPeople = [...proposed].map(([name, memory_ids]) => ({ name, memory_ids }))
    await addTurn(ctx, interview.id, interview.circle_id, 'ai', CLOSING, area)
    await ctx.admin.from('interviews').update({ ended_at: new Date().toISOString(), proposed_people: proposedPeople }).eq('id', interview.id)
    return json({ memories: created, proposed: proposedPeople.map((p) => p.name) })
  }),
)
