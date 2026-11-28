// Digital twin with Claude (§8.5). Output is validated and labelled by the server (twin/answer.ts).
import { AiUnavailable, type AiProvider } from './types.ts'
import { TWIN_PROMPT_VERSION, TWIN_SCHEMA, twinPrompt } from './prompts/twin.ts'
import { finalizeAnswer, type Trust, type TwinAnswer, type TwinMemory } from '../twin/answer.ts'
import type { TaskResult } from './tasks.ts'

export async function twinAnswer(
  provider: AiProvider,
  name: string,
  question: string,
  memories: TwinMemory[],
  constitution: string,
  gentleTopics: string[],
): Promise<TaskResult<TwinAnswer>> {
  const payload = [
    `Erinnerungen:\n${memories.map((m) => `- [${m.trust_tag}] ${m.id}: ${m.title}${m.summary ? ` — ${m.summary}` : ''}${m.quote ? ` „${m.quote}“` : ''}`).join('\n') || '- keine'}`,
    `Frage: ${question}`,
  ].join('\n\n')
  const res = await provider.chat(
    [
      { role: 'system', content: twinPrompt(name, constitution, gentleTopics) },
      { role: 'user', content: payload },
    ],
    { jsonSchema: TWIN_SCHEMA, effort: 'medium', maxTokens: 4000 },
  )
  let parsed: { answer?: unknown; trust?: unknown; evidence_ids?: unknown }
  try {
    parsed = JSON.parse(res.text)
  } catch {
    throw new AiUnavailable('invalid_output')
  }
  const trust = (['remember', 'told', 'guess', 'unknown'] as const).includes(parsed.trust as Trust) ? (parsed.trust as Trust) : 'unknown'
  const value = finalizeAnswer(
    {
      answer: typeof parsed.answer === 'string' ? parsed.answer : '',
      trust,
      evidence_ids: Array.isArray(parsed.evidence_ids) ? parsed.evidence_ids.filter((x): x is string => typeof x === 'string') : [],
    },
    memories,
  )
  return { value, provider: res.provider, model: res.model, usage: res.usage, promptVersion: TWIN_PROMPT_VERSION }
}
