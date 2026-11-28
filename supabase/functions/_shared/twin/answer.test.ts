// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { asksForDecision, finalizeAnswer, mockTwinAnswer, resolveTrust, UNKNOWN_ANSWER, type TwinMemory } from './answer.ts'
import { TWIN_PROMPT_VERSION, twinPrompt } from '../ai/prompts/twin.ts'
import { twinAnswer } from '../ai/twinTasks.ts'
import type { AiProvider } from '../ai/types.ts'

const m = (id: string, trust_tag: TwinMemory['trust_tag'], extra: Partial<TwinMemory> = {}): TwinMemory => ({
  id, title: `Titel ${id}`, summary: null, quote: null, trust_tag, ...extra,
})
const given = [m('r', 'remember'), m('t', 'told'), m('g', 'guess'), m('u', 'unknown')]

describe('trust labels (§8.5) come from the evidence, not from the model', () => {
  it('keeps a claim the evidence supports', () => {
    expect(resolveTrust('remember', ['r'], given).trust).toBe('remember')
    expect(resolveTrust('told', ['t'], given).trust).toBe('told')
  })
  it('lowers a claim to what the evidence supports, never raises it', () => {
    expect(resolveTrust('remember', ['t'], given).trust).toBe('told')
    expect(resolveTrust('remember', ['g'], given).trust).toBe('guess')
    expect(resolveTrust('guess', ['r'], given).trust).toBe('guess')
  })
  it('unknown without valid evidence', () => {
    expect(resolveTrust('remember', [], given).trust).toBe('unknown')
    expect(resolveTrust('remember', ['invented'], given).trust).toBe('unknown')
    expect(resolveTrust('remember', ['u'], given).trust).toBe('unknown')
  })
  it('an unknown answer gets the fixed text, nothing invented', () => {
    expect(finalizeAnswer({ answer: 'Ich war in Rom.', trust: 'remember', evidence_ids: ['nope'] }, given)).toEqual({ answer: UNKNOWN_ANSWER, trust: 'unknown', evidence_ids: [], kind: 'unknown' })
  })
})

describe('the copy never decides (§8.5)', () => {
  it.each([
    'Würde er ins Pflegeheim wollen?',
    'Soll er der Operation zustimmen?',
    'Wäre er mit dem Verkauf des Hauses einverstanden?',
    'Was würde er zur Patientenverfügung sagen, soll man das unterschreiben?',
  ])('refuses “%s”', (q) => expect(asksForDecision(q)).toBe(true))
  it.each(['Was würde er zum Garten sagen?', 'Welche Musik mag er?', 'Wie war die Hochzeit?', 'Soll ich ihm Kuchen mitbringen?'])(
    'answers “%s”',
    (q) => expect(asksForDecision(q)).toBe(false),
  )
})

describe('mock twin', () => {
  it('answers with the best memory in its own words', () => {
    const a = mockTwinAnswer([{ memory: m('r', 'remember', { quote: 'Wer was kaputt hatte, kam zu mir.' }), score: 0.5 }])
    expect(a).toMatchObject({ answer: '„Wer was kaputt hatte, kam zu mir.“', trust: 'remember', evidence_ids: ['r'] })
  })
  it('says it does not know when nothing fits', () => {
    expect(mockTwinAnswer([{ memory: m('r', 'remember'), score: 0.05 }]).trust).toBe('unknown')
  })
})

describe('Claude twin output is validated server-side', () => {
  const fake = (text: string): AiProvider => ({
    name: 'anthropic',
    embed: async () => { throw new Error('unused') },
    transcribe: async () => { throw new Error('unused') },
    chat: async () => ({ text, provider: 'anthropic', model: 'test-model', usage: { inputTokens: 1, outputTokens: 1 } }),
  })
  it('lowers an over-confident label', async () => {
    const res = await twinAnswer(fake(JSON.stringify({ answer: 'Bei Oma gab es Braten.', trust: 'remember', evidence_ids: ['t'] })), 'Peter', 'Was gab es sonntags?', given, '', [])
    expect(res.value.trust).toBe('told')
    expect(res.promptVersion).toBe(TWIN_PROMPT_VERSION)
  })
  it('the prompt says it is an AI copy that decides nothing and only uses given memories', () => {
    const p = twinPrompt('Peter', 'Regeln …', [])
    expect(p).toMatch(/KI-Kopie/)
    expect(p).toMatch(/keine Entscheidungen/)
    expect(p).toMatch(/Nichts erfinden/)
  })
})
