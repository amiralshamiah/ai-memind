// Embeddings for memories that have none yet (manual entries, edited texts). Shared by embed-memories and the nightly job.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AiProvider } from '../ai/types.ts'
import { auditAiCall } from '../ai/index.ts'

export async function embedMissing(admin: SupabaseClient, provider: AiProvider, circleId: string, actor: string | null): Promise<number> {
  const { data, error } = await admin.from('memories').select('id, title, summary, quote').eq('circle_id', circleId).is('embedding', null).limit(100)
  if (error) throw error
  if (!data?.length) return 0
  const res = await provider.embed(data.map((m) => [m.title, m.summary, m.quote].filter(Boolean).join('\n')))
  for (let i = 0; i < data.length; i++) {
    const { error: upError } = await admin.from('memories').update({ embedding: `[${res.vectors[i]!.join(',')}]` }).eq('id', data[i]!.id)
    if (upError) throw upError
  }
  await auditAiCall(admin, circleId, actor, 'memories.embed', res.provider, res.model, res.usage, { items: data.length })
  return data.length
}
