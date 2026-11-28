// Live check against the real Claude API. Runs only with ANTHROPIC_API_KEY set: npm run test:live
// Costs a few cents per run. Uses fictitious content only.
import { describe, expect, it } from 'vitest'
import { createClaudeChat } from '../../supabase/functions/_shared/ai/anthropic.ts'
import { extractMemories, followUp, isValidQuestion } from '../../supabase/functions/_shared/ai/tasks.ts'
import { validateExtraction } from '../../supabase/functions/_shared/interview/extract.ts'
import { LIFE_AREAS } from '../../supabase/functions/_shared/interview/areas.ts'
import { mockProvider } from '../../supabase/functions/_shared/ai/mock.ts'
import type { AiProvider } from '../../supabase/functions/_shared/ai/types.ts'

const key = process.env.ANTHROPIC_API_KEY

describe.skipIf(!key)('Claude (live)', () => {
  const provider: AiProvider = { ...mockProvider, name: 'anthropic', chat: createClaudeChat({ apiKey: key ?? '' }) }
  const people = [{ id: 'p1', name: 'Michael Weber' }]
  const turns = [
    { text: 'In der Volksschule in Bremen saß Michael jeden Morgen neben mir und hat mir sein Butterbrot geschenkt.', life_area: 'school' as const },
    { text: 'Unser Lehrer, Herr Brinkmann, hat uns im Winter Bratäpfel auf dem Ofen gemacht. Das war 1955.', life_area: 'school' as const },
  ]

  it('asks one short German follow-up in "du"', async () => {
    const res = await followUp(provider, 'school', [
      { speaker: 'ai', text: 'Woran erinnerst du dich, wenn du an deine Schulzeit denkst?' },
      { speaker: 'subject', text: turns[0]!.text },
    ], 0, people, [])
    expect(res.provider).toBe('anthropic')
    expect(isValidQuestion(res.value)).toBe(true)
  }, 120_000)

  it('extracts memories whose quotes survive verbatim validation', async () => {
    const res = await extractMemories(provider, turns, people)
    const valid = validateExtraction(res.value, turns.map((t) => t.text).join('\n'), people, LIFE_AREAS)
    expect(valid.length).toBeGreaterThanOrEqual(1)
    expect(valid.some((m) => m.personIds.includes('p1'))).toBe(true)
  }, 180_000)
})
