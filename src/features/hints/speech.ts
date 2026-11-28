// Browser text-to-speech in German (§4: until a cloned voice exists). Runs on the device; nothing is sent.
export function speak(text: string) {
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
export function stopSpeaking() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel()
}
