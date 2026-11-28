// Local stand-in for the voice provider. It keeps its "voices" as objects in a storage bucket of the
// local stack (mock-voice-provider), so tests can check that a voice really is deleted at the provider.
// Nothing leaves the system. Speech is a short tone, enough for playback in the browser.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { SpeechAudio, VoiceProvider, VoiceSample } from './types.ts'

export const MOCK_VOICE_BUCKET = 'mock-voice-provider'

/** A 0.4 s, 8 kHz mono WAV tone. */
export function toneWav(seconds = 0.4, hz = 440): Uint8Array {
  const rate = 8000
  const n = Math.round(rate * seconds)
  const buf = new ArrayBuffer(44 + n * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 8000 * Math.min(1, (n - i) / 400)), true)
  return new Uint8Array(buf)
}

export function createMockVoice(admin: SupabaseClient): VoiceProvider {
  const bucket = () => admin.storage.from(MOCK_VOICE_BUCKET)
  async function ensureBucket() {
    const { error } = await admin.storage.getBucket(MOCK_VOICE_BUCKET)
    if (error) await admin.storage.createBucket(MOCK_VOICE_BUCKET, { public: false })
  }
  return {
    name: 'mock',
    model: 'mock-voice-1',
    async cloneVoice(label: string, samples: VoiceSample[]) {
      await ensureBucket()
      const voiceId = `mock_${crypto.randomUUID()}`
      const meta = JSON.stringify({ label, samples: samples.length, bytes: samples.reduce((n, s) => n + s.data.length, 0) })
      const { error } = await bucket().upload(`voices/${voiceId}.json`, new Blob([meta], { type: 'application/json' }))
      if (error) throw new Error('mock clone failed')
      return { voiceId }
    },
    async deleteVoice(voiceId: string) {
      await ensureBucket()
      const { error } = await bucket().remove([`voices/${voiceId}.json`])
      if (error) throw new Error('mock delete failed')
    },
    async speak(voiceId: string): Promise<SpeechAudio> {
      const { error } = await bucket().download(`voices/${voiceId}.json`)
      if (error) throw new Error('mock voice not found')
      return { audio: toneWav(), mimeType: 'audio/wav' }
    },
  }
}
