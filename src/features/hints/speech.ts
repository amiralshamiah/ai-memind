import { callFunctionAudio } from '@/lib/functions'

// Browser text-to-speech in German (§4: when no cloned voice may be used). Runs on the device; nothing is sent.
export function speak(text: string) {
  stopAudio()
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  const synth = window.speechSynthesis
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'de-DE'
  u.rate = 0.9
  const voice = synth.getVoices().find((v) => v.lang?.startsWith('de'))
  if (voice) u.voice = voice
  synth.speak(u)
}

let current: HTMLAudioElement | null = null
let currentUrl: string | null = null

function stopAudio() {
  current?.pause()
  current = null
  if (currentUrl) URL.revokeObjectURL(currentUrl)
  currentUrl = null
}

export function stopSpeaking() {
  stopAudio()
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel()
}

/** Plays audio from the voice function. */
export async function playBlob(blob: Blob): Promise<void> {
  stopSpeaking()
  currentUrl = URL.createObjectURL(blob)
  current = new Audio(currentUrl)
  await current.play()
}

/**
 * Speaks a hint step: in the person's cloned voice when the server allows it (consent, approved voice),
 * otherwise, or on any failure, with the device voice (§4). Returns which voice spoke.
 */
export async function speakHint(opts: { requestId: string; level: number; text: string; cloned: boolean }): Promise<'clone' | 'device'> {
  if (opts.cloned) {
    try {
      await playBlob(await callFunctionAudio('voice', { action: 'speak_hint', request_id: opts.requestId, level: opts.level }))
      return 'clone'
    } catch {
      // fall through: calm fallback, no error shown to the patient
    }
  }
  speak(opts.text)
  return 'device'
}
