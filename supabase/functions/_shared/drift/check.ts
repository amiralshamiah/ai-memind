// Drift check (§7.7): once a month the twin answers the subject's 20 questions; a judge compares them.
// Below 0.7 the family is alerted and sees the difference. Idempotent: one check per circle and month.
import type { SupabaseClient } from '@supabase/supabase-js'
import { AiUnavailable, type AiProvider } from '../ai/types.ts'
import { auditAiCall } from '../ai/index.ts'
import { mockEmbedding } from '../ai/mock.ts'
import { twinAnswer } from '../ai/twinTasks.ts'
import { DRIFT_PROMPT_VERSION, DRIFT_SCHEMA, driftJudgePrompt } from '../ai/prompts/drift.ts'
import { mockTwinAnswer, type TwinAnswer, type TwinMemory } from '../twin/answer.ts'
import { constitutionSection, type ConstitutionRow } from '../twin/constitution.ts'
import { DRIFT_MIN_ANSWERS, DRIFT_THRESHOLD } from './questions.ts'

const cos = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0)
const parseVec = (v: unknown): number[] | null => (typeof v === 'string' ? (JSON.parse(v) as number[]) : Array.isArray(v) ? (v as number[]) : null)

export interface DriftItem {
  idx: number
  question: string
  subject_answer: string
  twin_answer: string
  trust: TwinAnswer['trust']
  similarity: number
}

/** Without a model: lexical closeness of the two answers (local embeddings), 0–1. */
export function mockJudge(a: string, b: string): number {
  return Math.max(0, Math.min(1, Math.round(cos(mockEmbedding(a), mockEmbedding(b)) * 1000) / 1000))
}

export function driftScore(items: Pick<DriftItem, 'similarity'>[]): number {
  if (!items.length) return 1
  return Math.round((items.reduce((s, i) => s + i.similarity, 0) / items.length) * 1000) / 1000
}

export async function judge(provider: AiProvider, pairs: { idx: number; question: string; a: string; b: string }[]) {
  const res = await provider.chat(
    [
      { role: 'system', content: driftJudgePrompt() },
      { role: 'user', content: pairs.map((p) => `[${p.idx}] Frage: ${p.question}\nEigene Antwort: ${p.a}\nKI-Antwort: ${p.b}`).join('\n\n') },
    ],
    { jsonSchema: DRIFT_SCHEMA, effort: 'medium', maxTokens: 4000 },
  )
  let parsed: { items?: { idx: number; similarity: number }[] }
  try {
    parsed = JSON.parse(res.text)
  } catch {
    throw new AiUnavailable('invalid_output')
  }
  const scores = new Map<number, number>()
  for (const it of parsed.items ?? []) {
    if (Number.isFinite(it.similarity)) scores.set(it.idx, Math.max(0, Math.min(1, it.similarity)))
  }
  if (pairs.some((p) => !scores.has(p.idx))) throw new AiUnavailable('invalid_output')
  return { scores, provider: res.provider, model: res.model, usage: res.usage }
}

export async function runDriftCheck(a: SupabaseClient, provider: AiProvider, circleId: string, month: string, actor: string | null) {
  const { data: existing } = await a.from('drift_checks').select('id').eq('circle_id', circleId).eq('month', month).maybeSingle()
  if (existing) return { skipped: 'done' as const }
  const { data: qs } = await a.from('drift_questions').select('idx, question, subject_answer').eq('circle_id', circleId).order('idx')
  if (!qs || qs.length < DRIFT_MIN_ANSWERS) return { skipped: 'not_enough_answers' as const }

  const [mem, rules, circle, topics] = await Promise.all([
    a.from('memories').select('id, title, summary, quote, trust_tag, embedding')
      .eq('circle_id', circleId).eq('archived', false).eq('hidden_from_family', false) // the family sees the diff
      .in('trust_tag', ['remember', 'told']).not('embedding', 'is', null),
    a.from('constitution_rules').select('id, text, status').eq('circle_id', circleId),
    a.from('circles').select('subject_name, nickname').eq('id', circleId).single(),
    a.from('sensitive_topics').select('topic, mode').eq('circle_id', circleId),
  ])
  const memories = (mem.data ?? []).map((m) => ({ ...(m as TwinMemory), vec: parseVec((m as { embedding: unknown }).embedding) }))
  const emb = await provider.embed(qs.map((q) => q.question))
  await auditAiCall(a, circleId, actor, 'drift.embed', emb.provider, emb.model, emb.usage)

  const items: DriftItem[] = []
  const name = circle.data?.nickname ?? circle.data?.subject_name ?? 'der Person'
  const constitution = constitutionSection((rules.data ?? []) as ConstitutionRow[])
  const gentle = (topics.data ?? []).filter((t) => t.mode === 'gentle').map((t) => t.topic)
  const neverTopics = (topics.data ?? []).filter((t) => t.mode === 'never').map((t) => t.topic.toLowerCase())
  for (const [i, q] of qs.entries()) {
    const ranked = memories
      .filter((m) => m.vec && !neverTopics.some((t) => `${m.title} ${m.summary ?? ''}`.toLowerCase().includes(t)))
      .map((m) => ({ memory: m as TwinMemory, score: cos(emb.vectors[i]!, m.vec!) }))
      .sort((x, y) => y.score - x.score)
      .slice(0, 8)
    let answer: TwinAnswer
    if (provider.name === 'mock') answer = mockTwinAnswer(ranked)
    else {
      const res = await twinAnswer(provider, name, q.question, ranked.map((r) => r.memory), constitution, gentle)
      await auditAiCall(a, circleId, actor, 'drift.twin', res.provider, res.model, res.usage, { prompt_version: res.promptVersion })
      answer = res.value
    }
    items.push({ idx: q.idx, question: q.question, subject_answer: q.subject_answer, twin_answer: answer.answer, trust: answer.trust, similarity: 0 })
  }

  if (provider.name === 'mock') {
    for (const it of items) it.similarity = mockJudge(it.subject_answer, it.twin_answer)
  } else {
    const j = await judge(provider, items.map((it) => ({ idx: it.idx, question: it.question, a: it.subject_answer, b: it.twin_answer })))
    await auditAiCall(a, circleId, actor, 'drift.judge', j.provider, j.model, j.usage, { prompt_version: DRIFT_PROMPT_VERSION })
    for (const it of items) it.similarity = j.scores.get(it.idx)!
  }
  const score = driftScore(items)
  const { error } = await a.from('drift_checks').insert({
    circle_id: circleId, month, score, alert: score < DRIFT_THRESHOLD, details: items, provider: provider.name,
  })
  if (error && error.code !== '23505') throw new Error('drift insert failed')
  return { score, alert: score < DRIFT_THRESHOLD }
}
