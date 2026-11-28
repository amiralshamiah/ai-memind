// Claude tasks for patient mode. Every output is validated before anything reaches the patient.
import { AiUnavailable, type AiProvider, type Usage } from './types.ts'
import { LADDER_PROMPT_VERSION, LADDER_SCHEMA, ladderPrompt, SENSITIVE_PROMPT_VERSION, SENSITIVE_SCHEMA, sensitivePrompt } from './prompts/hints.ts'
import type { Step } from '../hints/ladder.ts'
import type { KnownPerson, Topic } from '../hints/sensitive.ts'

export interface Judged {
  matches: Map<string, Set<string>>
  model: string
  provider: string
  usage: Usage
  promptVersion: string
}

/** Claude judges meaning; throws AiUnavailable so the caller can fail safe (no hint). */
export async function judgeSensitive(
  provider: AiProvider,
  texts: { id: string; text: string }[],
  topics: Topic[],
  people: KnownPerson[],
): Promise<Judged> {
  const payload = [
    `Schutzthemen:\n${topics.map((t) => `- ${t.id}: ${t.topic}`).join('\n')}`,
    `Menschen:\n${people.map((p) => `- ${p.name}${p.relation ? ` (${p.relation})` : ''}`).join('\n') || '- keine'}`,
    `Texte:\n${texts.map((t) => `- ${t.id}: ${t.text}`).join('\n')}`,
  ].join('\n\n')
  const res = await provider.chat(
    [
      { role: 'system', content: sensitivePrompt() },
      { role: 'user', content: payload },
    ],
    { jsonSchema: SENSITIVE_SCHEMA, effort: 'medium', maxTokens: 8000 },
  )
  let parsed: { items?: { id: string; topic_ids: string[] }[] }
  try {
    parsed = JSON.parse(res.text)
  } catch {
    throw new AiUnavailable('invalid_output')
  }
  if (!Array.isArray(parsed.items)) throw new AiUnavailable('invalid_output')
  const topicIds = new Set(topics.map((t) => t.id))
  const matches = new Map<string, Set<string>>()
  for (const item of parsed.items) matches.set(item.id, new Set((item.topic_ids ?? []).filter((id) => topicIds.has(id))))
  return { matches, model: res.model, provider: res.provider, usage: res.usage, promptVersion: SENSITIVE_PROMPT_VERSION }
}

export interface LadderItem {
  id: string
  kind: 'memory' | 'person'
  text: string
}

export async function writeLadder(
  provider: AiProvider,
  question: string,
  items: LadderItem[],
  photoPeople: { id: string; name: string }[],
  maxLevel: number,
  gentle: boolean,
): Promise<{ found: boolean; steps: Step[]; model: string; provider: string; usage: Usage; promptVersion: string }> {
  const payload = [
    `Frage: ${question}`,
    `Einträge:\n${items.map((i) => `- [${i.kind}] ${i.id}: ${i.text}`).join('\n')}`,
    `Menschen mit Foto:\n${photoPeople.map((p) => `- ${p.id}: ${p.name}`).join('\n') || '- keine'}`,
  ].join('\n\n')
  const res = await provider.chat(
    [
      { role: 'system', content: ladderPrompt(maxLevel, gentle) },
      { role: 'user', content: payload },
    ],
    { jsonSchema: LADDER_SCHEMA, effort: 'medium', maxTokens: 8000 },
  )
  let parsed: { found?: boolean; steps?: Step[] }
  try {
    parsed = JSON.parse(res.text)
  } catch {
    throw new AiUnavailable('invalid_output')
  }
  return {
    found: Boolean(parsed.found),
    steps: Array.isArray(parsed.steps) ? parsed.steps.slice(0, maxLevel) : [],
    model: res.model,
    provider: res.provider,
    usage: res.usage,
    promptVersion: LADDER_PROMPT_VERSION,
  }
}
