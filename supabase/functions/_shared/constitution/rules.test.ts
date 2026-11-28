// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { acceptProposals, isDuplicate, isValidRuleText, mockProposeRules, type EvidenceMemory } from './rules.ts'
import { constitutionSection, rulesForTwin, type ConstitutionRow } from '../twin/constitution.ts'
import { CONSTITUTION_PROMPT_VERSION, constitutionPrompt } from '../ai/prompts/constitution.ts'
import { proposeRules } from '../ai/constitutionTasks.ts'
import type { AiProvider } from '../ai/types.ts'

const mem = (id: string, title: string, summary: string, extra: Partial<EvidenceMemory> = {}): EvidenceMemory => ({
  id, title, summary, quote: null, life_area: null, feeling: null, ...extra,
})

describe('rule text (§8.4, §10)', () => {
  it('accepts a short statement about the person', () => {
    expect(isValidRuleText('Beginnt mit einem Witz, wenn er nervös ist.')).toBe(true)
  })
  it('refuses questions, advice, first/second person and diagnoses', () => {
    expect(isValidRuleText('Mag er Musik?')).toBe(false)
    expect(isValidRuleText('Du solltest mehr lachen.')).toBe(false)
    expect(isValidRuleText('Vergisst oft Namen.')).toBe(false)
    expect(isValidRuleText('Wird wegen der Demenz schnell unruhig.')).toBe(false)
    expect(isValidRuleText('Nimmt ungern Tabletten.')).toBe(false)
    expect(isValidRuleText('Kurz.')).toBe(false)
  })
})

describe('grounding and de-duplication', () => {
  const given = new Set(['m1', 'm2'])
  it('drops evidence that was not given and rules without evidence', () => {
    const out = acceptProposals(
      [
        { text: 'Hilft anderen gern', evidence_ids: ['m1', 'x9'] },
        { text: 'Liebt das Meer', evidence_ids: ['x9'] },
      ],
      given,
      [],
    )
    expect(out).toEqual([{ text: 'Hilft anderen gern.', evidence_ids: ['m1'] }])
  })
  it('never re-proposes an existing (or rejected) rule, also in other casing', () => {
    expect(isDuplicate('hilft anderen gern.', ['Hilft anderen gern'])).toBe(true)
    expect(acceptProposals([{ text: 'Mag keine großen Feiern.', evidence_ids: ['m1'] }], given, ['Mag keine großen Feiern.'])).toEqual([])
  })
  it('keeps different rules apart', () => {
    expect(isDuplicate('Findet im Garten Ruhe.', ['Begegnet schwierigen Momenten mit Humor.'])).toBe(false)
  })
  it('proposes at most five rules', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ text: `Regel Nummer ${['eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun'][i]} über Tiere`, evidence_ids: ['m1'] }))
    expect(acceptProposals(many, given, []).length).toBeLessThanOrEqual(5)
  })
})

describe('rule-based proposer (mock provider)', () => {
  const memories = [
    mem('a', 'Witz vor der Gesellenprüfung', 'Vor der Prüfung erzählte er einen Witz.', { quote: 'Wenn ich nervös bin, erzähle ich erst mal einen Witz.' }),
    mem('b', 'Samstags in der Werkstatt', 'Er reparierte Fahrräder für die Nachbarskinder, ohne Geld dafür zu nehmen.'),
    mem('c', 'Rosen im Garten', 'Jeden Abend goss er die Rosen im Garten.'),
  ]
  it('finds themes with evidence from the memories', () => {
    const out = mockProposeRules(memories, [])
    const humor = out.find((r) => r.text.includes('Humor'))
    expect(humor?.evidence_ids).toEqual(['a'])
    expect(out.find((r) => r.text.includes('Garten'))?.evidence_ids).toEqual(['c'])
    for (const r of out) expect(r.evidence_ids.every((id) => ['a', 'b', 'c'].includes(id))).toBe(true)
  })
  it('works with umlauts and ß as whole words', () => {
    expect(mockProposeRules([mem('d', 'Großer Spaß', 'Wir hatten viel Spaß.')], []).map((r) => r.text)).toContain('Begegnet schwierigen Momenten mit Humor.')
  })
  it('skips rules that already exist', () => {
    expect(mockProposeRules(memories, ['Begegnet schwierigen Momenten mit Humor.']).some((r) => r.text.includes('Humor'))).toBe(false)
  })
})

describe('Claude proposals are validated server-side', () => {
  const fake = (text: string): AiProvider => ({
    name: 'anthropic',
    embed: async () => { throw new Error('unused') },
    transcribe: async () => { throw new Error('unused') },
    chat: async () => ({ text, provider: 'anthropic', model: 'test-model', usage: { inputTokens: 10, outputTokens: 5 } }),
  })
  const memories = [mem('m1', 'Werkstatt', 'Reparierte Fahrräder.')]
  it('keeps grounded rules and drops invented evidence and diagnoses', async () => {
    const res = await proposeRules(
      fake(JSON.stringify({ rules: [
        { text: 'Repariert gern Dinge für andere.', evidence_ids: ['m1'] },
        { text: 'War oft in Italien.', evidence_ids: ['nope'] },
        { text: 'Vergisst schnell Termine.', evidence_ids: ['m1'] },
      ] })),
      memories, [], [],
    )
    expect(res.value).toEqual([{ text: 'Repariert gern Dinge für andere.', evidence_ids: ['m1'] }])
    expect(res.promptVersion).toBe(CONSTITUTION_PROMPT_VERSION)
  })
  it('treats broken output as unavailable', async () => {
    await expect(proposeRules(fake('kein json'), memories, [], [])).rejects.toThrow('invalid_output')
  })
  it('the prompt forbids invention and diagnoses and asks for evidence ids', () => {
    const p = constitutionPrompt(5)
    expect(p).toMatch(/Nichts erfinden/)
    expect(p).toMatch(/evidence_ids/)
    expect(p).toMatch(/Keine Aussagen über Krankheit/)
  })
})

describe('Done when (§12 phase 7): the twin only uses confirmed rules', () => {
  const rows: ConstitutionRow[] = [
    { id: '1', text: 'Beginnt mit einem Witz, wenn er nervös ist.', status: 'confirmed' },
    { id: '2', text: 'Spricht über Sorgen lieber mit niemandem.', status: 'not_always' },
    { id: '3', text: 'Mag keine großen Feiern.', status: 'rejected' },
    { id: '4', text: 'Hilft anderen gern.', status: 'proposed' },
  ]
  it('filters to confirmed rules', () => {
    expect(rulesForTwin(rows)).toEqual([{ id: '1', text: 'Beginnt mit einem Witz, wenn er nervös ist.' }])
  })
  it('the twin prompt contains no other rule', () => {
    const s = constitutionSection(rows)
    expect(s).toContain('Beginnt mit einem Witz')
    for (const r of rows.slice(1)) expect(s).not.toContain(r.text)
  })
  it('says there is nothing to use when nothing is confirmed', () => {
    expect(constitutionSection(rows.slice(1))).toMatch(/keine bestätigten Regeln/)
  })
})
