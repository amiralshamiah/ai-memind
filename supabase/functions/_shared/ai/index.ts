import type { SupabaseClient } from "@supabase/supabase-js"
import { AI_PROVIDER } from './config.ts'
import { mockProvider } from './mock.ts'
import type { AiProvider, Usage } from './types.ts'
import { writeAudit } from '../audit.ts'

export function getProvider(): AiProvider {
  switch (AI_PROVIDER) {
    case 'mock':
      return mockProvider
    default:
      // A real provider must be added to docs/processors.md and approved first (CLAUDE.md).
      throw new Error(`AI provider "${AI_PROVIDER}" is not configured`)
  }
}

/** Every AI call is audited with purpose, provider, model and token counts — never content (§8.1). */
export async function auditAiCall(
  admin: SupabaseClient,
  circleId: string,
  actor: string,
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
