// AI tasks used by the interview engine. The mock provider uses deterministic rules;
// Claude gets the versioned prompts, and its output is validated before anything is stored.
import { AiUnavailable, type AiProvider, type Usage } from './types.ts'
import { extractionPrompt, followUpPrompt, EXTRACTION_PROMPT_VERSION, FOLLOW_UP_PROMPT_VERSION } from './prompts/interview.ts'
import { followUpQuestion } from '../interview/engine.ts'
import { extractionSchema, mockExtract, type ExtractedMemory, type SubjectTurn } from '../interview/extract.ts'
import { LIFE_AREAS, type LifeArea } from '../interview/areas.ts'

export interface TaskResult<T> {
  value: T
  provider: string
  model: string
  usage: Usage
  promptVersion: string
  /** true when the model failed and the rules answered instead */
  fallback?: boolean
}

const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0 }

/** One short question, max 20 words per sentence, at most two sentences (§8.1). */
export function isValidQuestion(text: string): boolean {
  const t = text.trim()
  if (!t || t.length > 240 || !t.endsWith('?')) return false
  const sentences = t.split(/(?<=[.!?])\s+/).filter(Boolean)
  return sentences.length <= 2 && sentences.every((s) => s.split(/\s+/).length <= 20)
}

export async function followUp(
  provider: AiProvider,
  area: LifeArea,
  history: { speaker: 'ai' | 'subject'; text: string }[],
  turnIndex: number,
  people: { name: string }[],
  topics: { topic: string; mode: string }[],
): Promise<TaskResult<string>> {
  const last = [...history].reverse().find((t) => t.speaker === 'subject')?.text ?? ''
  const rules = (fallback: boolean): TaskResult<string> => ({
    value: followUpQuestion(last, turnIndex, people),
    provider: 'rules',
    model: 'rules-v1',
    usage: NO_USAGE,
    promptVersion: FOLLOW_UP_PROMPT_VERSION,
    fallback,
  })
  if (provider.name === 'mock') return rules(false)

  const transcript = history.map((t) => `${t.speaker === 'ai' ? 'Memind' : 'Person'}: ${t.text}`).join('\n')
  try {
    const res = await provider.chat(
      [
        { role: 'system', content: followUpPrompt(area, topics) },
        { role: 'user', content: `Bisheriges Gespräch:\n${transcript}\n\nStelle jetzt die nächste Nachfrage.` },
      ],
      { effort: 'low', maxTokens: 2000 },
    )
    const question = res.text.replace(/^["„“]|["“”]$/g, '').trim()
    if (!isValidQuestion(question)) return { ...rules(true), usage: res.usage }
    return { value: question, provider: res.provider, model: res.model, usage: res.usage, promptVersion: FOLLOW_UP_PROMPT_VERSION }
  } catch (err) {
    if (err instanceof AiUnavailable) return rules(true)
    throw err
  }
}

export async function extractMemories(
  provider: AiProvider,
  turns: SubjectTurn[],
  people: { name: string }[],
): Promise<TaskResult<ExtractedMemory[]>> {
  if (provider.name === 'mock') {
    return { value: mockExtract(turns, people), provider: 'rules', model: 'rules-v1', usage: NO_USAGE, promptVersion: EXTRACTION_PROMPT_VERSION }
  }
  const transcript = turns.map((t) => `[${t.life_area}] ${t.text}`).join('\n')
  // Throws AiUnavailable on refusal or failure: the caller keeps the interview open for a retry.
  const res = await provider.chat(
    [
      { role: 'system', content: extractionPrompt(people.map((p) => p.name)) },
      { role: 'user', content: transcript },
    ],
    { jsonSchema: extractionSchema(LIFE_AREAS), effort: 'high', maxTokens: 16000 },
  )
  let parsed: unknown
  try {
    parsed = JSON.parse(res.text)
  } catch {
    throw new AiUnavailable('invalid_output')
  }
  const memories = (parsed as { memories?: unknown }).memories
  if (!Array.isArray(memories)) throw new AiUnavailable('invalid_output')
  return { value: memories as ExtractedMemory[], provider: res.provider, model: res.model, usage: res.usage, promptVersion: EXTRACTION_PROMPT_VERSION }
}
