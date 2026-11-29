import type { SupabaseClient } from '@supabase/supabase-js'
import { AI_PROVIDER, EMBED_PROVIDER, STT_PROVIDER } from './config.ts'
import { mockProvider } from './mock.ts'
import { createClaudeChat, createClaudeVision } from './anthropic.ts'
import type { AiProvider, Usage } from './types.ts'
import { writeAudit } from '../audit.ts'

function unknown(kind: string, name: string): never {
  // A real provider must be listed in docs/processors.md and approved first (CLAUDE.md).
  throw new Error(`${kind} provider "${name}" is not configured`)
}

export function getProvider(): AiProvider {
  let chat: AiProvider['chat']
  let describeImage: AiProvider['describeImage']
  if (AI_PROVIDER === 'mock') chat = mockProvider.chat
  else if (AI_PROVIDER === 'anthropic') {
    const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
    if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set (supabase secrets set ANTHROPIC_API_KEY=...)')
    chat = createClaudeChat({ apiKey })
    describeImage = createClaudeVision({ apiKey })
  } else unknown('Chat', AI_PROVIDER)
  if (EMBED_PROVIDER !== 'mock') unknown('Embedding', EMBED_PROVIDER)
  if (STT_PROVIDER !== 'mock') unknown('Speech-to-text', STT_PROVIDER)
  return { name: AI_PROVIDER, chat, describeImage, embed: mockProvider.embed, transcribe: mockProvider.transcribe }
}

/** Every AI call is audited with purpose, provider, model and token counts — never content (§8.1). */
export async function auditAiCall(
  admin: SupabaseClient,
  circleId: string,
  actor: string | null,
  purpose: string,
  provider: string,
  model: string,
  usage: Usage,
  extra: Record<string, unknown> = {},
) {
  await writeAudit(admin, {
    circle_id: circleId,
    actor_user_id: actor,
    action: 'ai.call',
    details: { purpose, provider, model, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens, ...extra },
  })
}
