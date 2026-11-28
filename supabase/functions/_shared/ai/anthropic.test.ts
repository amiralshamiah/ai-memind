// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { CLAUDE_MODEL, createClaudeChat } from './anthropic.ts'
import { AiUnavailable, type AiProvider, type ChatResult } from './types.ts'
import { extractMemories, followUp, isValidQuestion } from './tasks.ts'
import { extractionSchema } from '../interview/extract.ts'
import { LIFE_AREAS } from '../interview/areas.ts'

interface Captured {
  url: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

function fakeApi(reply: Record<string, unknown>, status = 200) {
  const calls: Captured[] = []
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {}
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v))
    calls.push({ url: String(input), headers, body: JSON.parse(String(init?.body ?? '{}')) })
    return new Response(JSON.stringify(reply), { status, headers: { 'content-type': 'application/json', 'request-id': 'req_test' } })
  }) as typeof fetch
  return { calls, fetchFn }
}

const message = (text: string, stop_reason = 'end_turn') => ({
  id: 'msg_test',
  type: 'message',
  role: 'assistant',
  model: CLAUDE_MODEL,
  content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text }],
  stop_reason,
  stop_details: null,
  usage: { input_tokens: 120, output_tokens: 15 },
})

describe('Claude chat provider', () => {
  it('sends Opus 5.5 with effort, structured output and server-side fallback', async () => {
    const { calls, fetchFn } = fakeApi(message('{"memories": []}'))
    const chat = createClaudeChat({ apiKey: 'test-key', fetch: fetchFn })
    const schema = extractionSchema(LIFE_AREAS)
    const res = await chat(
      [
        { role: 'system', content: 'Regeln' },
        { role: 'user', content: 'Protokoll' },
      ],
      { jsonSchema: schema, effort: 'high', maxTokens: 16000 },
    )
    expect(res).toMatchObject({ text: '{"memories": []}', provider: 'anthropic', model: CLAUDE_MODEL, usage: { inputTokens: 120, outputTokens: 15 } })
    const call = calls[0]!
    expect(call.url).toContain('/v1/messages')
    expect(call.headers['authorization']).toBe('Bearer test-key')
    expect(call.headers['anthropic-version']).toBe('2026-10-21')
    expect(call.headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01')
    expect(call.body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      system: 'Regeln',
      messages: [{ role: 'user', content: 'Protokoll' }],
      fallbacks: 'default',
      output_config: { effort: 'high', format: { type: 'json_schema', schema } },
    })
    // Opus 5.5 rejects these: never sent
    expect(call.body).not.toHaveProperty('temperature')
    expect(call.body).not.toHaveProperty('thinking')
  })

  it('turns a refusal into AiUnavailable', async () => {
    const { fetchFn } = fakeApi(message('', 'refusal'))
    await expect(createClaudeChat({ apiKey: 'k', fetch: fetchFn })([{ role: 'user', content: 'x' }])).rejects.toMatchObject({ reason: 'refusal' })
  })

  it('turns API errors into AiUnavailable', async () => {
    const { fetchFn } = fakeApi({ type: 'error', error: { type: 'invalid_request_error', message: 'bad' } }, 400)
    await expect(createClaudeChat({ apiKey: 'k', fetch: fetchFn })([{ role: 'user', content: 'x' }])).rejects.toBeInstanceOf(AiUnavailable)
  })
})

function fakeProvider(reply: string | Error): AiProvider & { prompts: unknown[] } {
  const prompts: unknown[] = []
  return {
    name: 'anthropic',
    prompts,
    async chat(messages, opts): Promise<ChatResult> {
      prompts.push({ messages, opts })
      if (reply instanceof Error) throw reply
      return { text: reply, provider: 'anthropic', model: CLAUDE_MODEL, usage: { inputTokens: 1, outputTokens: 1 } }
    },
    embed: async () => ({ vectors: [], provider: 'mock', model: 'm', usage: { inputTokens: 0, outputTokens: 0 } }),
    transcribe: async () => ({ text: '', provider: 'mock', model: 'm', usage: { inputTokens: 0, outputTokens: 0 } }),
  }
}

const history = [
  { speaker: 'ai' as const, text: 'Woran erinnerst du dich aus der Schule?' },
  { speaker: 'subject' as const, text: 'Michael saß neben mir in Bremen.' },
]

describe('follow-up with Claude', () => {
  it('uses a valid question from the model, with low effort', async () => {
    const p = fakeProvider('„Wie war Michael damals?“')
    const res = await followUp(p, 'school', history, 0, [], [{ topic: 'Der Unfall 1979', mode: 'never' }])
    expect(res).toMatchObject({ value: 'Wie war Michael damals?', provider: 'anthropic' })
    expect(JSON.stringify(p.prompts)).toContain('Der Unfall 1979')
    expect((p.prompts[0] as { opts: { effort: string } }).opts.effort).toBe('low')
  })

  it('falls back to the rules for overlong or non-question output', async () => {
    const long = 'Das ist eine sehr lange Antwort mit vielen Wörtern die nicht als kurze Nachfrage taugt und weit über zwanzig Wörter hinausgeht?'
    for (const bad of [long, 'Erzähl weiter.', 'A? B? C?']) {
      const res = await followUp(fakeProvider(bad), 'school', history, 0, [], [])
      expect(res).toMatchObject({ provider: 'rules', fallback: true })
    }
  })

  it('falls back to the rules when Claude is unavailable', async () => {
    const res = await followUp(fakeProvider(new AiUnavailable('refusal')), 'school', history, 2, [], [])
    expect(res).toMatchObject({ provider: 'rules', fallback: true, value: 'Wie war es in Bremen?' })
  })

  it('validates question shape', () => {
    expect(isValidQuestion('Wie war das?')).toBe(true)
    expect(isValidQuestion('Danke. Wie war das?')).toBe(true)
    expect(isValidQuestion('Wie war das')).toBe(false)
  })
})

describe('extraction with Claude', () => {
  const turns = [{ text: 'Michael saß jeden Morgen neben mir.', life_area: 'school' as const }]
  it('parses the structured output', async () => {
    const out = { memories: [{ title: 'Michael', summary: 's', quote: 'Michael saß jeden Morgen neben mir.', place: null, when_text: null, life_area: 'school', feeling: null, intensity: 0.5, people: ['Michael'] }] }
    const p = fakeProvider(JSON.stringify(out))
    const res = await extractMemories(p, turns, [])
    expect(res.value).toHaveLength(1)
    expect((p.prompts[0] as { opts: { effort: string; jsonSchema: unknown } }).opts).toMatchObject({ effort: 'high' })
  })
  it('throws on invalid output so the interview stays open', async () => {
    await expect(extractMemories(fakeProvider('kein json'), turns, [])).rejects.toMatchObject({ reason: 'invalid_output' })
    await expect(extractMemories(fakeProvider(new AiUnavailable('error')), turns, [])).rejects.toBeInstanceOf(AiUnavailable)
  })
  it('schema is Claude-compatible: object root, closed objects, no numeric/length limits', () => {
    const s = JSON.stringify(extractionSchema(LIFE_AREAS))
    expect(s).not.toMatch(/minimum|maximum|minLength|maxLength/)
    expect(extractionSchema(LIFE_AREAS)).toMatchObject({ type: 'object', additionalProperties: false })
  })
})
