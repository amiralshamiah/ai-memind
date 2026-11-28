// Constitution proposals (§8.4). Claude proposes with evidence ids; the server validates everything.
import { AiUnavailable, type AiProvider, type Usage } from './types.ts'
import { CONSTITUTION_PROMPT_VERSION, CONSTITUTION_SCHEMA, constitutionPrompt } from './prompts/constitution.ts'
import { acceptProposals, MAX_PROPOSALS, mockProposeRules, type EvidenceMemory, type ProposedRule } from '../constitution/rules.ts'
import type { TaskResult } from './tasks.ts'

const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0 }

export async function proposeRules(
  provider: AiProvider,
  memories: EvidenceMemory[],
  existing: { text: string; status: string }[],
  topics: string[],
): Promise<TaskResult<ProposedRule[]>> {
  const existingTexts = existing.map((e) => e.text)
  if (provider.name === 'mock') {
    return { value: mockProposeRules(memories, existingTexts), provider: 'rules', model: 'rules-v1', usage: NO_USAGE, promptVersion: CONSTITUTION_PROMPT_VERSION }
  }
  const payload = [
    `Erinnerungen:\n${memories
      .map((m) => `- ${m.id}: ${m.title}${m.summary ? ` — ${m.summary}` : ''}${m.quote ? ` „${m.quote}“` : ''}${m.feeling ? ` (Gefühl: ${m.feeling})` : ''}`)
      .join('\n')}`,
    `Bestehende Regeln:\n${existing.map((e) => `- [${e.status}] ${e.text}`).join('\n') || '- keine'}`,
    `Schutzthemen:\n${topics.map((t) => `- ${t}`).join('\n') || '- keine'}`,
  ].join('\n\n')
  // Throws AiUnavailable on refusal or failure: nothing is stored, the user can try again later.
  const res = await provider.chat(
    [
      { role: 'system', content: constitutionPrompt(MAX_PROPOSALS) },
      { role: 'user', content: payload },
    ],
    { jsonSchema: CONSTITUTION_SCHEMA, effort: 'high', maxTokens: 8000 },
  )
  let parsed: { rules?: unknown }
  try {
    parsed = JSON.parse(res.text)
  } catch {
    throw new AiUnavailable('invalid_output')
  }
  if (!Array.isArray(parsed.rules)) throw new AiUnavailable('invalid_output')
  const raw = (parsed.rules as { text?: unknown; evidence_ids?: unknown }[])
    .filter((r) => typeof r.text === 'string' && Array.isArray(r.evidence_ids))
    .map((r) => ({ text: r.text as string, evidence_ids: (r.evidence_ids as unknown[]).filter((x): x is string => typeof x === 'string') }))
  const value = acceptProposals(raw, new Set(memories.map((m) => m.id)), existingTexts)
  return { value, provider: res.provider, model: res.model, usage: res.usage, promptVersion: CONSTITUTION_PROMPT_VERSION }
}
