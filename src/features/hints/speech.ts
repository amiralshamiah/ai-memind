import { callFunctionAudio } from '@/lib/functions'

// Browser text-to-speech in German (§4: when no cloned voice may be used). Runs on the device; nothing is sent.
export function speak(text: string) {
  stopAudio()
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  const synth = window.speechSynthesis
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text)
  // own bookkeeping: speechSynthesis.speaking can stay true in some browsers
  deviceUntil = Date.now() + Math.min(30_000, 1500 + text.split(/\s+/).length * 450)
  u.onend = () => {
    deviceUntil = Date.now()
  }
  u.onerror = u.onend
  u.lang = 'de-DE'
  u.rate = 0.9
  const voice = synth.getVoices().find((v) => v.lang?.startsWith('de'))
  if (voice) u.voice = voice
  synth.speak(u)
}

let current: HTMLAudioElement | null = null
let currentUrl: string | null = null

// Browsers (Safari above all) play sound only after a touch. The companion answers by itself, so one touch
// unlocks a shared audio element and speech synthesis for the rest of the visit.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
let shared: HTMLAudioElement | null = null
let unlocked = false
const listeners = new Set<(on: boolean) => void>()

export const isAudioUnlocked = () => unlocked

let quietAfter = 0
let deviceUntil = 0
/** True while Memind speaks (device voice or cloned voice), and one second after. */
export function isSpeaking() {
  const now = Date.now()
  const active = Boolean(current && !current.paused && !current.ended && current.src.startsWith('blob:')) || now < deviceUntil
  if (active) quietAfter = now + 1000
  return active || now < quietAfter
}
export function onAudioUnlock(fn: (on: boolean) => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

/** Call from a user gesture (tap, key). Safe to call again. */
export function unlockAudio() {
  if (unlocked || typeof window === 'undefined') return
  shared = shared ?? new Audio()
  shared.src = SILENCE
  void shared.play().then(() => {
    unlocked = true
    for (const fn of listeners) fn(true)
  }).catch(() => undefined)
  if ('speechSynthesis' in window) window.speechSynthesis.getVoices() // warms up the voice list
}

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
  current = shared ?? new Audio()
  current.src = currentUrl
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
