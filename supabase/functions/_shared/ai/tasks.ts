// AI tasks used by the interview engine. The mock provider uses deterministic rules;
// a real provider gets the versioned prompts and must return the structured format.
import type { AiProvider, Usage } from './types.ts'
import { followUpPrompt, extractionPrompt, EXTRACTION_PROMPT_VERSION, FOLLOW_UP_PROMPT_VERSION } from './prompts/interview.ts'
import { followUpQuestion } from '../interview/engine.ts'
import { EXTRACTION_SCHEMA, mockExtract, type ExtractedMemory, type SubjectTurn } from '../interview/extract.ts'
import type { LifeArea } from '../interview/areas.ts'

export interface TaskResult<T> {
  value: T
  model: string
  usage: Usage
  promptVersion: string
}

const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0 }

export async function followUp(
  provider: AiProvider,
  area: LifeArea,
  history: { speaker: 'ai' | 'subject'; text: string }[],
  turnIndex: number,
  people: { name: string }[],
  topics: { topic: string; mode: string }[],
): Promise<TaskResult<string>> {
  const last = [...history].reverse().find((t) => t.speaker === 'subject')?.text ?? ''
  if (provider.name === 'mock') {
    return { value: followUpQuestion(last, turnIndex, people), model: 'rules-v1', usage: NO_USAGE, promptVersion: FOLLOW_UP_PROMPT_VERSION }
  }
  const res = await provider.chat(
    [
      { role: 'system', content: followUpPrompt(area, topics) },
      ...history.map((t) => ({ role: t.speaker === 'ai' ? ('assistant' as const) : ('user' as const), content: t.text })),
    ],
    { maxTokens: 80 },
  )
  return { value: res.text.trim(), model: res.model, usage: res.usage, promptVersion: FOLLOW_UP_PROMPT_VERSION }
}

export async function extractMemories(
  provider: AiProvider,
  turns: SubjectTurn[],
  people: { name: string }[],
): Promise<TaskResult<ExtractedMemory[]>> {
  if (provider.name === 'mock') {
    return { value: mockExtract(turns, people), model: 'rules-v1', usage: NO_USAGE, promptVersion: EXTRACTION_PROMPT_VERSION }
  }
  const transcript = turns.map((t) => `[${t.life_area}] ${t.text}`).join('\n')
  const res = await provider.chat(
    [
      { role: 'system', content: extractionPrompt(people.map((p) => p.name)) },
      { role: 'user', content: transcript },
    ],
    { jsonSchema: EXTRACTION_SCHEMA, maxTokens: 2000 },
  )
  let parsed: unknown
  try {
    parsed = JSON.parse(res.text)
  } catch {
    parsed = []
  }
  return { value: Array.isArray(parsed) ? (parsed as ExtractedMemory[]) : [], model: res.model, usage: res.usage, promptVersion: EXTRACTION_PROMPT_VERSION }
}
