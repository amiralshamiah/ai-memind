import type { SupabaseClient } from '@supabase/supabase-js'
import { createElevenLabs } from './elevenlabs.ts'
import { createMockVoice } from './mock.ts'
import type { VoiceProvider } from './types.ts'
import { writeAudit } from '../audit.ts'

const env = (k: string) => Deno.env.get(k)

/** "elevenlabs" (needs ELEVENLABS_API_KEY) or "mock" (local development and tests). */
export const VOICE_PROVIDER = () => env('VOICE_PROVIDER') ?? 'mock'

/** The provider a voice was created with; new voices use VOICE_PROVIDER. */
export function getVoiceProvider(admin: SupabaseClient, name = VOICE_PROVIDER()): VoiceProvider {
  if (name === 'mock') return createMockVoice(admin)
  if (name === 'elevenlabs') {
    const apiKey = env('ELEVENLABS_API_KEY')
    if (!apiKey) throw new Error('ELEVENLABS_API_KEY is not set (supabase secrets set ELEVENLABS_API_KEY=...)')
    return createElevenLabs({ apiKey, baseUrl: env('ELEVENLABS_BASE_URL') })
  }
  // A new processor must be listed in docs/processors.md and approved first (CLAUDE.md).
  throw new Error(`Voice provider "${name}" is not configured`)
}

/**
 * Deletes the provider voice, the stored samples and the profile row (§6.1, §1 principle 5).
 * Throws if the provider refuses; the row stays "deleting" and is retried, and is never used again.
 */
export async function purgeVoice(admin: SupabaseClient, circleId: string, actor: string | null): Promise<boolean> {
  const { data: v } = await admin.from('voice_profiles').select('provider, provider_voice_id, sample_paths').eq('circle_id', circleId).maybeSingle()
  if (!v) return false
  await admin.from('voice_profiles').update({ status: 'deleting', approved_at: null }).eq('circle_id', circleId)
  if (v.provider_voice_id) await getVoiceProvider(admin, v.provider).deleteVoice(v.provider_voice_id)
  if (v.sample_paths?.length) await admin.storage.from('audio').remove(v.sample_paths)
  const { error } = await admin.from('voice_profiles').delete().eq('circle_id', circleId)
  if (error) throw new Error('voice profile delete failed')
  await writeAudit(admin, { circle_id: circleId, actor_user_id: actor, action: 'voice.provider_deleted', details: { provider: v.provider } })
  return true
}
