export const CONSENT_KEYS = [
  'core_storage',
  'ai_processing',
  'interviews_audio',
  'audio_keep',
  'voice_clone',
  'family_access',
  'doctor_reports',
  'legacy',
] as const
export type ConsentKey = (typeof CONSENT_KEYS)[number]

export const LATER_PREFIX = 'guardian_may_grant.'

export interface ConsentEvent {
  id: string
  key: string
  granted: boolean
  on_behalf: boolean
  note: string | null
  actor_user_id: string | null
  created_at: string
}

/** Events must be sorted newest first. */
export function currentState(events: ConsentEvent[], key: string): boolean {
  return events.find((e) => e.key === key)?.granted ?? false
}

/** Mirrors set_consent(): may the active guardian switch this key on? (The server decides.) */
export function guardianMayGrant(events: ConsentEvent[], key: ConsentKey): boolean {
  const lastOwn = events.find((e) => e.key === key && !e.on_behalf)
  return Boolean(lastOwn?.granted) || currentState(events, LATER_PREFIX + key)
}
