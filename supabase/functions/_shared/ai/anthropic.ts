// Claude via the Anthropic API (decision 2026-11-28 by the product owner: Anthropic API directly,
// Claude Opus 5.5; processing is not limited to the EU, see docs/processors.md).
// Chat only: Claude has no embeddings or speech-to-text; those stay with their own provider.
import Anthropic from '@anthropic-ai/sdk'
import { AiUnavailable, type ChatMessage, type ChatOptions, type ChatResult } from './types.ts'

export const CLAUDE_MODEL = 'claude-opus-5-5'

export interface AnthropicChatOptions {
  apiKey: string
  model?: string
  fetch?: typeof fetch
  timeoutMs?: number
}

export function createClaudeChat(options: AnthropicChatOptions) {
  const client = new Anthropic({
    apiKey: options.apiKey,
    timeout: options.timeoutMs ?? 90_000, // Edge Functions have a wall-clock limit
    maxRetries: 1,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  })
  const model = options.model ?? CLAUDE_MODEL

  return async function chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
    const system = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n')
    const turns = messages.filter((m) => m.role !== 'system') as { role: 'user' | 'assistant'; content: string }[]

    let res: Anthropic.Beta.BetaMessage
    try {
      res = await client.beta.messages.create({
        model,
        max_tokens: opts.maxTokens ?? 4000,
        ...(system ? { system } : {}),
        messages: turns,
        // Thinking is always on for Opus 5.5; effort is the only depth control (default would be medium).
        output_config: {
          effort: opts.effort ?? 'medium',
          ...(opts.jsonSchema ? { format: { type: 'json_schema', schema: opts.jsonSchema } } : {}),
        },
        // Server-side fallback on refusals, routed by the API (recommended default for Opus 5.5).
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      })
    } catch (err) {
      throw new AiUnavailable('error', err instanceof Error ? err.message : 'request failed')
    }

    if (res.stop_reason === 'refusal') throw new AiUnavailable('refusal')
    if (res.stop_reason === 'max_tokens') throw new AiUnavailable('max_tokens')
    const text = res.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()
    if (!text) throw new AiUnavailable('invalid_output')
    return {
      text,
      provider: 'anthropic',
      model: res.model,
      usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens },
    }
  }
}

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** One photo plus an instruction; returns text (PROTOTYP Begleitmodus: scene description). */
export function createClaudeVision(options: AnthropicChatOptions) {
  const client = new Anthropic({ apiKey: options.apiKey, timeout: options.timeoutMs ?? 90_000, maxRetries: 1, ...(options.fetch ? { fetch: options.fetch } : {}) })
  const model = options.model ?? CLAUDE_MODEL
  return async function describeImage(image: Uint8Array, mimeType: string, instruction: string): Promise<ChatResult> {
    let res: Anthropic.Beta.BetaMessage
    try {
      res = await client.beta.messages.create({
        model,
        max_tokens: 1000,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mimeType as 'image/jpeg' | 'image/png' | 'image/webp', data: toBase64(image) } },
            { type: 'text', text: instruction },
          ],
        }],
        output_config: { effort: 'low' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      })
    } catch (err) {
      throw new AiUnavailable('error', err instanceof Error ? err.message : 'request failed')
    }
    if (res.stop_reason === 'refusal') throw new AiUnavailable('refusal')
    const text = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('').trim()
    if (!text) throw new AiUnavailable('invalid_output')
    return { text, provider: 'anthropic', model: res.model, usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens } }
  }
}
