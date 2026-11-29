// Live test against the real ElevenLabs API (opt-in, costs credits and briefly uses a voice slot):
//   ELEVENLABS_LIVE=1 ELEVENLABS_API_KEY=... npm run test:live -- tests/live/elevenlabs.test.ts
// The sample is synthetic (an ElevenLabs premade voice reads a neutral text): no real person's voice.
import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createElevenLabs } from '../../supabase/functions/_shared/voice/elevenlabs.ts'
import { GAME_PHRASES, SAMPLE_TEXTS } from '../../supabase/functions/_shared/voice/phrases.ts'

const live = process.env.ELEVENLABS_LIVE === '1'
const apiKey = process.env.ELEVENLABS_API_KEY ?? ''
const base = 'https://api.elevenlabs.io'
const get = (path: string) => fetch(`${base}${path}`, { headers: { 'xi-api-key': apiKey } })

describe.skipIf(!live)('ElevenLabs live: clone → speak → delete', () => {
  it('the cloned voice is gone at the provider after deleteVoice', async () => {
    const provider = createElevenLabs({ apiKey })
    const voices = (await (await get('/v1/voices')).json()) as { voices: { voice_id: string; name: string; category: string }[] }
    const premade = voices.voices.find((v) => v.category === 'premade')
    expect(premade, 'a premade voice for the synthetic sample').toBeTruthy()

    const sample = await provider.speak(premade!.voice_id, SAMPLE_TEXTS.join(' '))
    expect(sample.audio.length).toBeGreaterThan(10_000)

    let voiceId: string | null = null
    try {
      ;({ voiceId } = await provider.cloneVoice('memind-live-test', [{ data: sample.audio, mimeType: 'audio/mpeg', filename: 'sample-1.mp3' }]))
      expect(voiceId).toBeTruthy()
      expect((await get(`/v1/voices/${voiceId}`)).status).toBe(200)

      let speech
      try {
        speech = await provider.speak(voiceId, GAME_PHRASES[0])
      } catch (err) {
        const raw = await fetch(`${base}/v1/text-to-speech/${voiceId}`, {
          method: 'POST',
          headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: 'Hallo.', model_id: 'eleven_multilingual_v2' }),
        })
        const detail = raw.ok ? 'ok on retry' : JSON.stringify(((await raw.json()) as { detail?: unknown }).detail)
        throw new Error(`speak with the clone failed: ${(err as { status?: number }).status} ${detail}`, { cause: err })
      }
      expect(speech.mimeType).toBe('audio/mpeg')
      expect(speech.audio.length).toBeGreaterThan(5_000)
      if (process.env.LIVE_OUT) writeFileSync(process.env.LIVE_OUT, speech.audio)
    } finally {
      if (voiceId) await provider.deleteVoice(voiceId)
    }
    const after = await get(`/v1/voices/${voiceId}`)
    expect([400, 404]).toContain(after.status)
    await provider.deleteVoice(voiceId!) // idempotent: already gone counts as deleted
  })
})
