// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createElevenLabs, ELEVENLABS_MODEL } from './elevenlabs.ts'
import { toneWav } from './mock.ts'
import { GAME_PHRASES, SAMPLE_TEXTS } from './phrases.ts'

function fakeFetch(responses: Response[]) {
  const calls: { url: string; init: RequestInit }[] = []
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    return responses.shift() ?? new Response('', { status: 500 })
  }) as typeof fetch
  return { impl, calls }
}

describe('ElevenLabs client', () => {
  it('clones with the key in xi-api-key, a pseudonymous label and the samples as files', async () => {
    const f = fakeFetch([Response.json({ voice_id: 'v123' })])
    const p = createElevenLabs({ apiKey: 'test-key', fetchImpl: f.impl })
    const out = await p.cloneVoice('memind-abc', [{ data: new Uint8Array([1, 2]), mimeType: 'audio/webm', filename: 'sample-1.webm' }])
    expect(out).toEqual({ voiceId: 'v123' })
    expect(f.calls[0]!.url).toBe('https://api.elevenlabs.io/v1/voices/add')
    expect((f.calls[0]!.init.headers as Record<string, string>)['xi-api-key']).toBe('test-key')
    const form = f.calls[0]!.init.body as FormData
    expect(form.get('name')).toBe('memind-abc')
    expect(form.getAll('files')).toHaveLength(1)
  })
  it('deletes, and a voice that is already gone counts as deleted', async () => {
    const f = fakeFetch([new Response('{}', { status: 200 }), new Response('', { status: 404 }), new Response('', { status: 500 })])
    const p = createElevenLabs({ apiKey: 'k', baseUrl: 'https://api.eu.residency.elevenlabs.io/', fetchImpl: f.impl })
    await p.deleteVoice('v1')
    await p.deleteVoice('v1')
    await expect(p.deleteVoice('v1')).rejects.toThrow('delete_failed')
    expect(f.calls[0]!.url).toBe('https://api.eu.residency.elevenlabs.io/v1/voices/v1')
    expect(f.calls[0]!.init.method).toBe('DELETE')
  })
  it('counts the live answer for a missing voice (400 voice_not_found) as deleted, other 400s not', async () => {
    const notFound = () => Response.json({ detail: { type: 'not_found', code: 'voice_not_found' } }, { status: 400 })
    const f = fakeFetch([notFound(), Response.json({ detail: { type: 'validation_error', code: 'invalid' } }, { status: 400 })])
    const p = createElevenLabs({ apiKey: 'k', fetchImpl: f.impl })
    await p.deleteVoice('gone')
    await expect(p.deleteVoice('x')).rejects.toThrow('delete_failed')
  })
  it('speaks with the multilingual model and returns mp3', async () => {
    const f = fakeFetch([new Response(new Uint8Array([9, 9, 9]), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } })])
    const p = createElevenLabs({ apiKey: 'k', fetchImpl: f.impl })
    const out = await p.speak('v1', 'Hallo')
    expect(out.mimeType).toBe('audio/mpeg')
    expect(out.audio).toHaveLength(3)
    expect(JSON.parse(f.calls[0]!.init.body as string)).toEqual({ text: 'Hallo', model_id: ELEVENLABS_MODEL })
  })
  it('turns network errors into provider errors', async () => {
    const p = createElevenLabs({ apiKey: 'k', fetchImpl: (async () => { throw new Error('down') }) as typeof fetch })
    await expect(p.speak('v1', 'x')).rejects.toThrow('network')
  })
})

describe('fixed voice texts', () => {
  it('the mock tone is a valid WAV', () => {
    const wav = toneWav()
    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe('RIFF')
    expect(new TextDecoder().decode(wav.slice(8, 12))).toBe('WAVE')
  })
  it('game phrases are short and contain no names', () => {
    for (const p of [...GAME_PHRASES, ...SAMPLE_TEXTS]) expect(p.split(/\s+/).length).toBeLessThanOrEqual(25)
    for (const p of GAME_PHRASES) expect(p).not.toMatch(/Peter|Anna|Julia/)
  })
})
