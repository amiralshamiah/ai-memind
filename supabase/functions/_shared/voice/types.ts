// Voice provider interface (§4 "voice/ (clone, tts)"). Only Edge Functions use it; the browser never sees keys.
export interface VoiceSample {
  data: Uint8Array
  mimeType: string
  filename: string
}

export interface SpeechAudio {
  audio: Uint8Array
  mimeType: string
}

export interface VoiceProvider {
  /** Stored in voice_profiles.provider, so a voice is always deleted where it was created. */
  readonly name: string
  readonly model: string
  /** The label sent to the provider is pseudonymous: never the person's name (§9.1 data minimisation). */
  cloneVoice(label: string, samples: VoiceSample[]): Promise<{ voiceId: string }>
  /** Idempotent: a voice that is already gone counts as deleted. */
  deleteVoice(voiceId: string): Promise<void>
  speak(voiceId: string, text: string): Promise<SpeechAudio>
}

export class VoiceProviderError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}
