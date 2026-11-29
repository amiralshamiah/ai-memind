// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { driftScore, judge, mockJudge } from './check.ts'
import { DRIFT_MIN_ANSWERS, DRIFT_QUESTIONS, DRIFT_THRESHOLD } from './questions.ts'
import { DRIFT_PROMPT_VERSION, driftJudgePrompt } from '../ai/prompts/drift.ts'
import type { AiProvider } from '../ai/types.ts'

describe('drift check (§7.7)', () => {
  it('has 20 fixed, distinct questions in "du"', () => {
    expect(DRIFT_QUESTIONS).toHaveLength(20)
    expect(new Set(DRIFT_QUESTIONS).size).toBe(20)
    for (const q of DRIFT_QUESTIONS) expect(q).toMatch(/\?$/)
    expect(DRIFT_THRESHOLD).toBe(0.7)
    expect(DRIFT_MIN_ANSWERS).toBeGreaterThan(0)
  })
  it('the rule-based judge: same content scores high, unrelated low, always 0–1', () => {
    expect(mockJudge('Wer was kaputt hatte, kam zu mir in die Werkstatt.', '„Wer was kaputt hatte, kam zu mir in die Werkstatt.“')).toBeGreaterThan(0.95)
    expect(mockJudge('Ich liebe das Meer und den Wind.', 'Das weiß ich nicht.')).toBeLessThan(0.3)
    expect(mockJudge('', '')).toBeGreaterThanOrEqual(0)
  })
  it('the score is the mean; below 0.7 alerts', () => {
    expect(driftScore([{ similarity: 1 }, { similarity: 0.2 }])).toBe(0.6)
    expect(driftScore([])).toBe(1)
  })
  const fake = (text: string): AiProvider => ({
    name: 'anthropic',
    embed: async () => { throw new Error('unused') },
    transcribe: async () => { throw new Error('unused') },
    chat: async () => ({ text, provider: 'anthropic', model: 'test', usage: { inputTokens: 1, outputTokens: 1 } }),
  })
  const pairs = [{ idx: 1, question: 'Q', a: 'A', b: 'B' }, { idx: 2, question: 'Q2', a: 'A2', b: 'B2' }]
  it('validates the judge: clamps to 0–1, refuses missing items', async () => {
    const ok = await judge(fake(JSON.stringify({ items: [{ idx: 1, similarity: 1.7 }, { idx: 2, similarity: -1 }] })), pairs)
    expect(ok.scores.get(1)).toBe(1)
    expect(ok.scores.get(2)).toBe(0)
    await expect(judge(fake(JSON.stringify({ items: [{ idx: 1, similarity: 0.5 }] })), pairs)).rejects.toThrow('invalid_output')
    await expect(judge(fake('nope'), pairs)).rejects.toThrow('invalid_output')
  })
  it('the judge prompt compares content, caps "Das weiß ich nicht."', () => {
    expect(driftJudgePrompt()).toMatch(/höchstens 0,2/)
    expect(DRIFT_PROMPT_VERSION).toBe('drift.judge.v1')
  })
})
