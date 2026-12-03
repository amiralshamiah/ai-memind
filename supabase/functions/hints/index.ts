// Patient mode: hint ladder (§7.3), sensitive topics (§7.5), evening review (§7.4), grounding (§8.2).
// Only the person's own account (patient mode runs on it). Only remember/told memories and people whose
// consent is granted (or not required) ever reach the patient. On any AI failure: a calm fixed text, no hint.
import { appointmentIntent, appointmentText, didText, feelingIntent, feelingText, medicationIntent, medicationText, orientationIntent, orientationText, pickQuote, relevant, relevanceScore, todayIntent, visitorsText, type Med, type MedEvent } from '../_shared/hints/daily.ts'
import { findPerson, whoIsText } from '../_shared/hints/whoIs.ts'
import { findObject, isWhereQuestion, type Sighting } from '../_shared/ambient/objects.ts'
import { z } from 'zod'
import { handle, HttpError, json } from '../_shared/http.ts'
import { requireConsents, requireMember, requireUser, type Ctx } from '../_shared/context.ts'
import { auditAiCall, getProvider } from '../_shared/ai/index.ts'
import { AiUnavailable } from '../_shared/ai/types.ts'
import { judgeSensitive, writeLadder } from '../_shared/ai/hintTasks.ts'
import { rateLimit } from '../_shared/ratelimit.ts'
import {
  DEFAULT_GENTLE_REPLY, GENTLE_MAX_LEVEL, MAX_LEVEL_MEMORY, MAX_REVIEWS_PER_EVENING, UNKNOWN_TEXT,
  memoryLadder, nextInterval, personLadder, recallOutcome, startLevel, strength, validateLadder,
  type LadderMemory, type Step,
} from '../_shared/hints/ladder.ts'
import { matchTopicsLexically, strictest, type KnownPerson, type Topic } from '../_shared/hints/sensitive.ts'
import { mentionedPeople } from '../_shared/interview/engine.ts'
import { SIGNED_URL_SECONDS } from '../_shared/storage.ts'

const Id = z.string().uuid()
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('ask'), circle_id: Id, question: z.string().trim().min(2).max(300) }),
  z.object({ action: z.literal('person'), circle_id: Id, person_id: Id }),
  z.object({ action: z.literal('evening'), circle_id: Id }),
  z.object({ action: z.literal('next'), request_id: Id }),
  z.object({ action: z.literal('remembered'), request_id: Id }),
  z.object({ action: z.literal('close'), request_id: Id }),
])

interface Person {
  id: string
  name: string
  relation: string | null
  relation_group: string
  notes: string | null
  photo_path: string | null
  consent_status: string
  life_status: string
}
interface Memory {
  id: string
  title: string
  summary: string | null
  quote: string | null
  place: string | null
  when_text: string | null
  life_area: string | null
  intensity: number | null
  repetitions: number
  last_recalled_at: string | null
  created_at: string
  embedding: string | null
  source: string
  memory_people: { person_id: string }[]
}
interface Request {
  id: string
  circle_id: string
  kind: 'question' | 'person' | 'evening'
  person_id: string | null
  memory_id: string | null
  level: number
  max_level: number
  steps: Step[]
  status: string
}

// Below this a memory is not considered an answer: better "nothing found" than a wrong hint.
const MIN_SIMILARITY = 0.22

const shown = (p: Person) => p.consent_status === 'granted' || p.consent_status === 'not_required'
const cos = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0)
const parseVec = (v: string | null) => (v ? (JSON.parse(v) as number[]) : null)
const days = (iso: string) => (Date.now() - new Date(iso).getTime()) / 86_400_000

async function loadContext(ctx: Ctx, circleId: string) {
  const [settings, topics, people, memories] = await Promise.all([
    ctx.admin.from('patient_settings').select('hint_wait_seconds, read_aloud').eq('circle_id', circleId).maybeSingle(),
    ctx.admin.from('sensitive_topics').select('id, topic, mode, gentle_reply').eq('circle_id', circleId),
    ctx.admin.from('close_people').select('id, name, relation, relation_group, notes, photo_path, consent_status, life_status').eq('circle_id', circleId),
    ctx.admin
      .from('memories')
      .select('id, title, summary, quote, place, when_text, life_area, intensity, repetitions, last_recalled_at, created_at, embedding, source, memory_people(person_id)')
      .eq('circle_id', circleId)
      .eq('archived', false)
      .in('trust_tag', ['remember', 'told']), // never guess/unknown (principle 2)
  ])
  const allPeople = (people.data ?? []) as Person[]
  const visiblePeople = allPeople.filter(shown)
  const hiddenPeople = new Set(allPeople.filter((p) => !shown(p)).map((p) => p.id))
  // a memory that involves someone who has not consented is never used in hints (§7.3)
  const usable = ((memories.data ?? []) as Memory[]).filter((m) => m.memory_people.every((mp) => !hiddenPeople.has(mp.person_id)))
  return {
    wait: settings.data?.hint_wait_seconds ?? 8,
    readAloud: settings.data?.read_aloud ?? true,
    topics: (topics.data ?? []) as Topic[],
    people: visiblePeople,
    allPeople,
    known: allPeople.map((p) => ({ name: p.name, relation: p.relation })) as KnownPerson[],
    memories: usable,
  }
}

const memoryText = (m: Memory) => [m.title, m.summary, m.quote, m.place, m.when_text].filter(Boolean).join(' · ')

function toLadderMemory(m: Memory, people: Person[]): LadderMemory {
  // linked people first, then consented people the text mentions by name (e.g. "Anna" in a wedding story)
  const linked = m.memory_people.map((mp) => people.find((p) => p.id === mp.person_id)).filter((p): p is Person => Boolean(p))
  const mentioned = mentionedPeople(memoryText(m), people).filter((p) => !linked.includes(p))
  return {
    ...m,
    people: [...linked, ...mentioned].map((p) => ({ id: p.id, name: p.name, relation: p.relation, hasPhoto: Boolean(p.photo_path) && p.life_status === 'living' })),
  }
}

async function publicView(ctx: Ctx, r: Request, extra: Record<string, unknown> = {}) {
  const visible = r.steps.slice(0, Math.max(1, r.level))
  const photoIds = [...new Set(visible.map((s) => s.photo_person_id).filter(Boolean) as string[])]
  const urls: Record<string, string> = {}
  if (photoIds.length) {
    const { data: ppl } = await ctx.admin.from('close_people').select('id, photo_path, consent_status').in('id', photoIds)
    for (const p of ppl ?? []) {
      if (!p.photo_path || !['granted', 'not_required'].includes(p.consent_status)) continue
      const { data } = await ctx.admin.storage.from('photos').createSignedUrl(p.photo_path, SIGNED_URL_SECONDS)
      if (data?.signedUrl) urls[p.id] = data.signedUrl
    }
  }
  return {
    request_id: r.id,
    kind: r.kind,
    status: r.status,
    level: r.level,
    max_level: r.max_level,
    person_id: r.person_id,
    steps: visible.map((s) => ({ level: s.level, text: s.text, photo_url: s.photo_person_id ? (urls[s.photo_person_id] ?? null) : null })),
    ...extra,
  }
}

async function insertRequest(ctx: Ctx, row: Omit<Request, 'id'> & Record<string, unknown>) {
  const { data, error } = await ctx.admin
    .from('hint_requests')
    .insert(row)
    .select('id, circle_id, kind, person_id, memory_id, level, max_level, steps, status')
    .single()
  if (error) throw error
  return data as Request
}

async function lastWorkedLevel(ctx: Ctx, circleId: string, col: 'memory_id' | 'person_id', id: string) {
  const { data } = await ctx.admin
    .from('hint_requests')
    .select('remembered_at_level')
    .eq('circle_id', circleId)
    .eq(col, id)
    .not('remembered_at_level', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
  return (data?.[0]?.remembered_at_level as number | undefined) ?? null
}

async function scheduleReview(ctx: Ctx, r: Request, success: boolean) {
  const col = r.memory_id ? 'memory_id' : 'person_id'
  const id = r.memory_id ?? r.person_id
  if (!id) return
  const { data: existing } = await ctx.admin.from('review_queue').select('id, interval_days').eq('circle_id', r.circle_id).eq(col, id).maybeSingle()
  if (!existing && success) return // only items that needed the full answer enter the queue
  const interval = nextInterval(existing ? Number(existing.interval_days) : null, success)
  const due = new Date(Date.now() + interval * 86_400_000).toISOString()
  if (existing) await ctx.admin.from('review_queue').update({ interval_days: interval, due_at: due }).eq('id', existing.id)
  else await ctx.admin.from('review_queue').insert({ circle_id: r.circle_id, [col]: id, interval_days: interval, due_at: due })
}

const berlinDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d)

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`hints:${ctx.userId}`, 60, 60_000)
    const parsed = Body.safeParse(await req.json().catch(() => null))
    if (!parsed.success) throw new HttpError(400, 'invalid_input')
    const body = parsed.data

    // ---------------- follow-up actions on an existing request ----------------
    if (body.action === 'next' || body.action === 'remembered' || body.action === 'close') {
      const { data } = await ctx.admin
        .from('hint_requests')
        .select('id, circle_id, kind, person_id, memory_id, level, max_level, steps, status')
        .eq('id', body.request_id)
        .maybeSingle()
      if (!data) throw new HttpError(404, 'not_found')
      const r = data as Request
      await requireMember(ctx, r.circle_id, ['subject'])
      await requireConsents(ctx, r.circle_id, ['core_storage'])
      const settings = await ctx.admin.from('patient_settings').select('hint_wait_seconds, read_aloud').eq('circle_id', r.circle_id).maybeSingle()
      const { data: cloned } = await ctx.admin.rpc('voice_usable', { p_circle_id: r.circle_id })
      const extra = { wait_seconds: settings.data?.hint_wait_seconds ?? 8, read_aloud: settings.data?.read_aloud ?? true, cloned_voice: Boolean(cloned) }
      if (r.status !== 'open') return json(await publicView(ctx, r, extra))

      if (body.action === 'next') {
        const level = Math.min(r.level + 1, r.max_level)
        await ctx.admin.from('hint_requests').update({ level }).eq('id', r.id)
        return json(await publicView(ctx, { ...r, level }, extra))
      }

      const closedAt = new Date().toISOString()
      if (body.action === 'remembered') {
        const outcome = recallOutcome(r.level, r.max_level)
        await ctx.admin.from('hint_requests').update({ status: 'closed', remembered_at_level: r.level, closed_at: closedAt }).eq('id', r.id)
        if (outcome.kind === 'self_recall' && r.memory_id) {
          const { data: m } = await ctx.admin.from('memories').select('repetitions, intensity').eq('id', r.memory_id).single()
          const repetitions = (m?.repetitions ?? 0) + 1
          await ctx.admin
            .from('memories')
            .update({ repetitions, last_recalled_at: closedAt, strength: strength(repetitions, m?.intensity ?? 0.5, 0) })
            .eq('id', r.memory_id)
        } else if (outcome.kind === 'self_recall' && r.person_id) {
          const { data: p } = await ctx.admin.from('close_people').select('knowledge_strength').eq('id', r.person_id).single()
          await ctx.admin.from('close_people').update({ knowledge_strength: (p?.knowledge_strength ?? 0) + 1 }).eq('id', r.person_id)
        }
        await scheduleReview(ctx, r, outcome.kind === 'self_recall')
        return json(await publicView(ctx, { ...r, status: 'closed' }, { ...extra, remembered: true, outcome: outcome.kind }))
      }

      // close without "Ich erinnere mich": if the answer was shown, it was needed
      await ctx.admin.from('hint_requests').update({ status: 'closed', closed_at: closedAt }).eq('id', r.id)
      if (r.level >= r.max_level) await scheduleReview(ctx, r, false)
      return json(await publicView(ctx, { ...r, status: 'closed' }, extra))
    }

    // ---------------- new requests ----------------
    await requireMember(ctx, body.circle_id, ['subject'])
    await requireConsents(ctx, body.circle_id, ['core_storage'])
    const c = await loadContext(ctx, body.circle_id)
    const { data: cloned } = await ctx.admin.rpc('voice_usable', { p_circle_id: body.circle_id })
    // cloned voice only with consent, a ready voice and the subject's own approval; otherwise the device voice (§4)
    const extra = { wait_seconds: c.wait, read_aloud: c.readAloud, cloned_voice: Boolean(cloned) }

    // "Wer ist das?" — rules only, from the person's own record (consent granted)
    if (body.action === 'person') {
      const p = c.people.find((x) => x.id === body.person_id)
      if (!p) throw new HttpError(404, 'not_found')
      const steps = personLadder(p)
      const level = startLevel(await lastWorkedLevel(ctx, body.circle_id, 'person_id', p.id))
      const r = await insertRequest(ctx, { circle_id: body.circle_id, kind: 'person', person_id: p.id, memory_id: null, level, max_level: steps.length, steps, status: 'open' })
      return json(await publicView(ctx, r, extra))
    }

    // Evening review (§7.4): due items, at most five per evening
    if (body.action === 'evening') {
      const endOfDay = new Date(`${berlinDay(new Date())}T23:59:59+01:00`).toISOString()
      const today = `${berlinDay(new Date())}T00:00:00+01:00`
      const [{ data: due }, { data: doneToday }] = await Promise.all([
        ctx.admin.from('review_queue').select('id, memory_id, person_id').eq('circle_id', body.circle_id).lte('due_at', endOfDay).order('due_at'),
        ctx.admin.from('hint_requests').select('memory_id, person_id').eq('circle_id', body.circle_id).eq('kind', 'evening').gte('created_at', today),
      ])
      const done = new Set((doneToday ?? []).map((d) => d.memory_id ?? d.person_id))
      const left = MAX_REVIEWS_PER_EVENING - (doneToday?.length ?? 0)
      for (const item of due ?? []) {
        if (left <= 0) break
        if (done.has(item.memory_id ?? item.person_id)) continue
        const memory = item.memory_id ? c.memories.find((m) => m.id === item.memory_id) : undefined
        const person = item.person_id ? c.people.find((p) => p.id === item.person_id) : undefined
        const neverHit = memory && matchTopicsLexically(memoryText(memory), c.topics, c.known).some((t) => t.mode === 'never')
        if ((!memory && !person) || neverHit) {
          await ctx.admin.from('review_queue').delete().eq('id', item.id) // no longer usable: drop it
          continue
        }
        const steps = memory ? memoryLadder(toLadderMemory(memory, c.people)) : personLadder(person!)
        const r = await insertRequest(ctx, {
          circle_id: body.circle_id, kind: 'evening', memory_id: memory?.id ?? null, person_id: person?.id ?? null,
          level: 1, max_level: steps.length, steps, status: 'open',
        })
        return json(await publicView(ctx, r, { ...extra, remaining: Math.max(0, Math.min(left, (due?.length ?? 0) - done.size) - 1) }))
      }
      return json({ done: true })
    }

    // ---------------- a question ----------------
    await requireConsents(ctx, body.circle_id, ['ai_processing'])
    const provider = getProvider()
    const question = body.question

    // Everyday questions answered directly from stored data (day/time, appointments, medication, today, feelings)
    const direct = async (text: string, flags: Record<string, boolean> = {}) => {
      const r = await insertRequest(ctx, {
        circle_id: body.circle_id, kind: 'question', question_text: question, person_id: null, memory_id: null,
        level: 1, max_level: 1, steps: [{ level: 1, text: text.slice(0, 300), item_ids: [] }], status: 'open',
      })
      return json(await publicView(ctx, r, { ...extra, from_protocol: true, ...flags }))
    }
    const neverTopic = matchTopicsLexically(question, c.topics, c.known).some((t) => t.mode === 'never')
    if (!neverTopic) {
      const orient = orientationIntent(question)
      if (orient) return await direct(orientationText(orient), { from_daily: true })
      if (feelingIntent(question)) {
        const { data: own } = await ctx.admin.from('self_messages').select('title, transcript').eq('circle_id', body.circle_id).not('transcript', 'is', null).order('created_at', { ascending: false })
        const msg = ((own ?? []) as { title: string; transcript: string }[]).find((m) => /schwer|angst|trost|traurig|mut/i.test(`${m.title} ${m.transcript}`))
        const trusted = c.people.find((p) => p.relation_group === 'family' && p.life_status === 'living')
        // the family sees in the protocol that the person needed comfort
        await ctx.admin.from('ambient_segments').insert({ circle_id: body.circle_id, kind: 'assist', transcript: `Beruhigt nach: „${question.slice(0, 160)}“` })
        return await direct(feelingText(msg?.transcript ?? null, trusted ? trusted.name.split(' ')[0]! : null), { from_daily: true, comfort: true })
      }
      const med = medicationIntent(question)
      if (med) {
        const since = new Date(Date.now() - 36 * 3_600_000).toISOString()
        const [{ data: meds }, { data: evs }] = await Promise.all([
          ctx.admin.from('medications').select('id, name, dose, times').eq('circle_id', body.circle_id).eq('active', true).order('created_at'),
          ctx.admin.from('medication_events').select('medication_id, due_at, confirmed_at').eq('circle_id', body.circle_id).gte('due_at', since),
        ])
        return await direct(medicationText(med, (meds ?? []) as Med[], (evs ?? []) as MedEvent[]), { from_daily: true })
      }
      const appt = appointmentIntent(question)
      if (appt) {
        const { data: list } = await ctx.admin.from('appointments').select('title, kind, starts_at, notes, close_people(name)')
          .eq('circle_id', body.circle_id).gte('starts_at', new Date(Date.now() - 3_600_000).toISOString())
          .lte('starts_at', new Date(Date.now() + 14 * 86_400_000).toISOString()).order('starts_at')
        const appts = ((list ?? []) as { title: string; kind: string; starts_at: string; notes: string | null; close_people: { name: string } | null }[])
          .map((a) => ({ title: a.title, kind: a.kind, starts_at: a.starts_at, notes: a.notes, person_name: a.close_people?.name ?? null }))
        return await direct(appointmentText(appts, appt), { from_daily: true })
      }
      const today = todayIntent(question)
      if (today) {
        const start = new Date(`${berlinDay(new Date())}T00:00:00+01:00`).toISOString()
        if (today === 'visitors') {
          const { data: seg } = await ctx.admin.from('ambient_segments').select('people, at').eq('circle_id', body.circle_id).eq('kind', 'presence').gte('at', start).order('at')
          const names = ((seg ?? []) as { people: string[]; at: string }[]).flatMap((x) => x.people.map((id) => ({ id, at: x.at })))
            .map((x) => ({ name: c.people.find((p) => p.id === x.id)?.name.split(' ')[0] ?? '', at: x.at })).filter((x) => x.name)
          return await direct(visitorsText(names), { from_daily: true })
        }
        const { data: seg } = await ctx.admin.from('ambient_segments').select('transcript, at').eq('circle_id', body.circle_id).eq('kind', 'speech').eq('is_question', false).gte('at', start).order('at')
        const items = ((seg ?? []) as { transcript: string | null; at: string }[]).filter((x) => x.transcript && x.transcript.length > 12).map((x) => ({ at: x.at, text: x.transcript! }))
        return await direct(didText(items), { from_daily: true })
      }
    }

    // PROTOTYP Begleitmodus: where is a thing? The newest photo that showed it answers directly,
    // before any slower AI step (lexical sensitive-topic check only).
    if (isWhereQuestion(question) && !matchTopicsLexically(question, c.topics, c.known).length) {
      const since = new Date(Date.now() - 2 * 86_400_000).toISOString()
      const { data: photos } = await ctx.admin.from('ambient_segments').select('at, objects')
        .eq('circle_id', body.circle_id).eq('kind', 'photo').gte('at', since).not('objects', 'is', null)
      const hit = findObject(question, ((photos ?? []) as Sighting[]).filter((p) => Array.isArray(p.objects)))
      if (hit) {
        const time = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(new Date(hit.at))
        const text = `${hit.name[0]!.toUpperCase()}${hit.name.slice(1)}: um ${time} Uhr lag es ${hit.place}.`.slice(0, 300)
        const r = await insertRequest(ctx, {
          circle_id: body.circle_id, kind: 'question', question_text: question, person_id: null, memory_id: null,
          level: 1, max_level: 1, steps: [{ level: 1, text, item_ids: [] }], status: 'open',
        })
        return json(await publicView(ctx, r, { ...extra, from_protocol: true }))
      }
    }
    // PROTOTYP Begleitmodus: "Wer ist Luisa?" — answered directly from the person's record
    // (relation always; the note only when the person has consented).
    if (!matchTopicsLexically(question, c.topics, c.known).some((t) => t.mode === 'never')) {
      const who = findPerson(question, c.allPeople.filter((p) => p.consent_status !== 'declined').map((p) => ({ id: p.id, name: p.name, relation: p.relation, notes: p.notes, life_status: p.life_status, shown: shown(p) })))
      if (who) {
        const r = await insertRequest(ctx, {
          circle_id: body.circle_id, kind: 'question', question_text: question, person_id: null, memory_id: null,
          level: 1, max_level: 1, steps: [{ level: 1, text: whoIsText(who), item_ids: [] }], status: 'open',
        })
        return json(await publicView(ctx, r, { ...extra, from_protocol: true, from_people: true }))
      }
    }

    // Retrieval (§8.2): top 8 by similarity × strength, only usable memories
    const missing = c.memories.filter((m) => !m.embedding)
    if (missing.length) {
      const emb = await provider.embed(missing.map(memoryText))
      await auditAiCall(ctx.admin, body.circle_id, ctx.userId, 'memories.embed', emb.provider, emb.model, emb.usage, { items: missing.length })
      for (let i = 0; i < missing.length; i++) {
        missing[i]!.embedding = JSON.stringify(emb.vectors[i])
        await ctx.admin.from('memories').update({ embedding: `[${emb.vectors[i]!.join(',')}]` }).eq('id', missing[i]!.id)
      }
    }
    const qEmb = await provider.embed([question])
    await auditAiCall(ctx.admin, body.circle_id, ctx.userId, 'hints.embed_question', qEmb.provider, qEmb.model, qEmb.usage)
    const qv = qEmb.vectors[0]!
    const ranked = c.memories
      .map((m) => {
        // meaning (embedding) plus shared words: a memory that shares words with the question is found even
        // when the embedding is weak (local/mock embeddings, different wording)
        const lex = relevanceScore(question, memoryText(m), m.life_area)
        const sim = Math.max(cos(qv, parseVec(m.embedding) ?? []), lex ? MIN_SIMILARITY + 0.12 * lex : 0)
        const s = strength(m.repetitions, m.intensity ?? 0.5, days(m.last_recalled_at ?? m.created_at))
        return { m, sim, score: sim * (0.6 + 0.4 * Math.min(1, s / 3)) }
      })
      .filter((x) => x.sim >= MIN_SIMILARITY)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)

    // Sensitive topics (§7.5) on the question and every candidate: lexical always, Claude when connected.
    const texts = [{ id: 'question', text: question }, ...ranked.map((x) => ({ id: x.m.id, text: memoryText(x.m) }))]
    const hits = new Map<string, Set<string>>(texts.map((t) => [t.id, new Set(matchTopicsLexically(t.text, c.topics, c.known).map((x) => x.id))]))
    if (c.topics.length && provider.name !== 'mock') {
      try {
        const judged = await judgeSensitive(provider, texts, c.topics, c.known)
        await auditAiCall(ctx.admin, body.circle_id, ctx.userId, 'hints.sensitive', judged.provider, judged.model, judged.usage, { prompt: judged.promptVersion })
        for (const [id, set] of judged.matches) for (const t of set) hits.get(id)?.add(t)
      } catch (err) {
        if (!(err instanceof AiUnavailable)) throw err
        // fail safe: without the meaning check no hint is given
        const r = await insertRequest(ctx, { circle_id: body.circle_id, kind: 'question', question_text: question, person_id: null, memory_id: null, level: 1, max_level: 1, steps: [{ level: 1, text: UNKNOWN_TEXT, item_ids: [] }], status: 'error' })
        return json(await publicView(ctx, r, extra))
      }
    }
    const topicOf = (id: string) => strictest(c.topics.filter((t) => hits.get(id)?.has(t.id)))
    const qTopic = topicOf('question')

    if (qTopic?.mode === 'never') {
      const steps = [{ level: 1, text: qTopic.gentle_reply || DEFAULT_GENTLE_REPLY, item_ids: [qTopic.id] }]
      const r = await insertRequest(ctx, { circle_id: body.circle_id, kind: 'question', question_text: question, person_id: null, memory_id: null, level: 1, max_level: 1, steps, status: 'gentle', matched_topic_id: qTopic.id })
      return json(await publicView(ctx, r, extra))
    }
    // only memories that really have to do with the question: "I don't know" is better than a wrong answer
    const candidates = ranked.filter((x) => topicOf(x.m.id)?.mode !== 'never' && relevant(question, memoryText(x.m), x.m.life_area))
    const gentleTopic = qTopic ?? candidates.map((x) => topicOf(x.m.id)).find((t) => t?.mode === 'gentle') ?? null

    let maxLevel = MAX_LEVEL_MEMORY
    if (gentleTopic) {
      // gentle: max level 3, the full answer only when asked twice (§7.3)
      const { count } = await ctx.admin
        .from('hint_requests')
        .select('*', { count: 'exact', head: true })
        .eq('circle_id', body.circle_id)
        .eq('matched_topic_id', gentleTopic.id)
        .gte('created_at', new Date(Date.now() - 86_400_000).toISOString())
      maxLevel = (count ?? 0) >= 1 ? MAX_LEVEL_MEMORY : GENTLE_MAX_LEVEL
    }

    const unknown = async (status: 'unknown' | 'error') => {
      const r = await insertRequest(ctx, { circle_id: body.circle_id, kind: 'question', question_text: question, person_id: null, memory_id: null, level: 1, max_level: 1, steps: [{ level: 1, text: UNKNOWN_TEXT, item_ids: [] }], status, matched_topic_id: gentleTopic?.id ?? null })
      return json(await publicView(ctx, r, extra))
    }
    if (!candidates.length) return unknown('unknown')

    // PROTOTYP Begleitmodus: a fact from today's protocol ("Wo ist meine Brille?", "Wer war da?") is answered
    // directly, as a reminder; life-story memories keep the graded ladder (§7.3).
    const best = candidates[0]!
    // the newest of the close protocol facts: the glasses are where they were seen last
    const top = best.m.source === 'ambient'
      ? candidates.filter((x) => x.m.source === 'ambient' && x.sim >= best.sim * 0.85).sort((a, b) => b.m.created_at.localeCompare(a.m.created_at))[0]!.m
      : best.m
    if (top.source === 'ambient' && !gentleTopic) {
      const r = await insertRequest(ctx, {
        circle_id: body.circle_id, kind: 'question', question_text: question, person_id: null, memory_id: top.id,
        level: 1, max_level: 1, steps: [{ level: 1, text: pickQuote(question, top.summary ?? top.title).slice(0, 300), item_ids: [top.id] }], status: 'open',
      })
      return json(await publicView(ctx, r, { ...extra, from_protocol: true }))
    }

    const photoPeople = new Set(c.people.filter((p) => p.photo_path && p.life_status === 'living').map((p) => p.id))
    let steps: Step[]
    if (provider.name === 'mock') {
      steps = memoryLadder(toLadderMemory(candidates[0]!.m, c.people), maxLevel)
    } else {
      const items = [
        ...candidates.map((x) => ({ id: x.m.id, kind: 'memory' as const, text: memoryText(x.m) })),
        ...c.people.map((p) => ({ id: p.id, kind: 'person' as const, text: [p.name, p.relation, p.life_status === 'deceased' ? 'verstorben' : null, p.notes].filter(Boolean).join(' · ') })),
      ]
      try {
        const res = await writeLadder(provider, question, items, c.people.filter((p) => photoPeople.has(p.id)).map((p) => ({ id: p.id, name: p.name })), maxLevel, Boolean(gentleTopic))
        await auditAiCall(ctx.admin, body.circle_id, ctx.userId, 'hints.ladder', res.provider, res.model, res.usage, { prompt: res.promptVersion, found: res.found })
        if (!res.found) return unknown('unknown')
        steps = res.steps
      } catch (err) {
        if (err instanceof AiUnavailable) return unknown('error')
        throw err
      }
    }
    // Server-side grounding check (§8.2): otherwise discard
    if (!validateLadder(steps, new Set([...candidates.map((x) => x.m.id), ...c.people.map((p) => p.id)]), maxLevel, photoPeople)) return unknown('error')

    const counts = new Map<string, number>()
    for (const s of steps) for (const id of s.item_ids) if (candidates.some((x) => x.m.id === id)) counts.set(id, (counts.get(id) ?? 0) + 1)
    const memoryId = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? candidates[0]!.m.id
    const level = Math.min(steps.length, startLevel(await lastWorkedLevel(ctx, body.circle_id, 'memory_id', memoryId)))
    const r = await insertRequest(ctx, {
      circle_id: body.circle_id, kind: 'question', question_text: question, person_id: null, memory_id: memoryId,
      level, max_level: steps.length, steps, status: 'open', matched_topic_id: gentleTopic?.id ?? null,
    })
    return json(await publicView(ctx, r, { ...extra, gentle: Boolean(gentleTopic) }))
  }),
)
