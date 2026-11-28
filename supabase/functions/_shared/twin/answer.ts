// Digital twin answers (§8.5). The trust label is decided by the server from the evidence, never by the model:
// a claim can only be lowered to what the cited memories support, never raised.
export type Trust = 'remember' | 'told' | 'guess' | 'unknown'

export interface TwinMemory {
  id: string
  title: string
  summary: string | null
  quote: string | null
  trust_tag: Trust
}

export interface TwinAnswer {
  answer: string
  trust: Trust
  evidence_ids: string[]
  kind: 'answer' | 'unknown' | 'no_decision' | 'protected'
}

const RANK: Record<Trust, number> = { unknown: 0, guess: 1, told: 2, remember: 3 }
const BY_RANK: Trust[] = ['unknown', 'guess', 'told', 'remember']

export const UNKNOWN_ANSWER = 'Das weiß ich nicht.'
export const NO_DECISION_ANSWER = 'Das kann ich nicht für ihn entscheiden. Ich bin nur eine KI-Kopie aus seinen Erinnerungen.'
export const PROTECTED_ANSWER = 'Darüber möchte ich nicht sprechen.'
const MAX_ANSWER = 600

/** Questions that ask the copy to decide (§8.5 "never makes decisions for the subject"). */
export function asksForDecision(question: string): boolean {
  const q = ` ${question.toLowerCase()} `
  const topic = /[^\p{L}](entscheid\p{L}*|zustimm\p{L}*|einwillig\p{L}*|unterschreib\p{L}*|verkauf\p{L}*|vollmacht|testament\p{L}*|pflegeheim\p{L}*|heim|umzug|umziehen|operation|behandlung|therapie|reanimation|patientenverfügung|beatmung|erbe|erben)[^\p{L}]/u
  const want = /[^\p{L}](soll|sollen|sollte|würde|würdest|möchte|möchtest|will|willst|wollen|wäre|einverstanden|dafür|dagegen|lieber)[^\p{L}]/u
  return topic.test(q) && want.test(q)
}

/** The label the evidence supports: the strongest trust tag among cited, given memories, never above the claim. */
export function resolveTrust(claim: Trust, evidenceIds: string[], given: TwinMemory[]): { trust: Trust; evidence: string[] } {
  const byId = new Map(given.map((m) => [m.id, m]))
  const evidence = [...new Set(evidenceIds)].filter((id) => byId.has(id) && byId.get(id)!.trust_tag !== 'unknown')
  if (claim === 'unknown' || !evidence.length) return { trust: 'unknown', evidence: [] }
  const supported = Math.max(...evidence.map((id) => RANK[byId.get(id)!.trust_tag]))
  return { trust: BY_RANK[Math.min(RANK[claim], supported)]!, evidence }
}

/** Final shape of an answer; unknown answers carry the fixed text, nothing invented (§1 principle 2). */
export function finalizeAnswer(raw: { answer: string; trust: Trust; evidence_ids: string[] }, given: TwinMemory[]): TwinAnswer {
  const { trust, evidence } = resolveTrust(raw.trust, raw.evidence_ids, given)
  const text = raw.answer.trim().replace(/\s+/g, ' ')
  if (trust === 'unknown' || !text || text.length > MAX_ANSWER) return { answer: UNKNOWN_ANSWER, trust: 'unknown', evidence_ids: [], kind: 'unknown' }
  return { answer: text, trust, evidence_ids: evidence, kind: 'answer' }
}

/** Rule-based answer for the mock provider: the best matching memory, in its own words. */
export function mockTwinAnswer(ranked: { memory: TwinMemory; score: number }[], minScore = 0.22): TwinAnswer {
  const best = ranked.find((r) => r.score >= minScore && r.memory.trust_tag !== 'unknown')
  if (!best) return { answer: UNKNOWN_ANSWER, trust: 'unknown', evidence_ids: [], kind: 'unknown' }
  const m = best.memory
  const answer = m.quote ? `„${m.quote}“` : `Ich denke an „${m.title}“. ${m.summary ?? ''}`.trim()
  return finalizeAnswer({ answer, trust: m.trust_tag, evidence_ids: [m.id] }, [m])
}
