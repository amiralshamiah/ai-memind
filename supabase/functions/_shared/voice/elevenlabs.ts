// ElevenLabs (§6.1 voice_clone). Instant voice clone, delete, text-to-speech.
// Base URL is configurable: EU data residency is offered by ElevenLabs under an enterprise contract.
import { VoiceProviderError, type SpeechAudio, type VoiceProvider, type VoiceSample } from './types.ts'

export const ELEVENLABS_MODEL = 'eleven_multilingual_v2'

export interface ElevenLabsOptions {
  apiKey: string
  baseUrl?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export function createElevenLabs({ apiKey, baseUrl = 'https://api.elevenlabs.io', fetchImpl = fetch, timeoutMs = 30_000 }: ElevenLabsOptions): VoiceProvider {
  const base = baseUrl.replace(/\/+$/, '')
  async function call(path: string, init: RequestInit): Promise<Response> {
    let res: Response
    try {
      res = await fetchImpl(`${base}${path}`, {
        ...init,
        headers: { 'xi-api-key': apiKey, ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch {
      throw new VoiceProviderError(0, 'network')
    }
    return res
  }

  return {
    name: 'elevenlabs',
    model: ELEVENLABS_MODEL,
    async cloneVoice(label: string, samples: VoiceSample[]) {
      const form = new FormData()
      form.append('name', label)
      form.append('description', 'Memind voice profile')
      form.append('remove_background_noise', 'true')
      for (const s of samples) form.append('files', new Blob([s.data], { type: s.mimeType }), s.filename)
      const res = await call('/v1/voices/add', { method: 'POST', body: form })
      if (!res.ok) throw new VoiceProviderError(res.status, 'clone_failed')
      const body = (await res.json()) as { voice_id?: string }
      if (!body.voice_id) throw new VoiceProviderError(502, 'clone_failed')
      return { voiceId: body.voice_id }
    },
    async deleteVoice(voiceId: string) {
      const res = await call(`/v1/voices/${encodeURIComponent(voiceId)}`, { method: 'DELETE' })
      if (res.ok || res.status === 404) return
      // ElevenLabs answers 400 with code "voice_not_found" for a voice that no longer exists (checked live 2026-11-29)
      if (res.status === 400) {
        const body = (await res.json().catch(() => null)) as { detail?: { code?: string; type?: string } } | null
        if (body?.detail?.code === 'voice_not_found' || body?.detail?.type === 'not_found') return
      }
      throw new VoiceProviderError(res.status, 'delete_failed')
    },
    async speak(voiceId: string, text: string): Promise<SpeechAudio> {
      const res = await call(`/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: ELEVENLABS_MODEL }),
      })
      if (!res.ok) throw new VoiceProviderError(res.status, 'tts_failed')
      return { audio: new Uint8Array(await res.arrayBuffer()), mimeType: 'audio/mpeg' }
    },
  }
}
