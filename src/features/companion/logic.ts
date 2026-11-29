// PROTOTYP Begleitmodus: small, testable rules of the companion screen.

export type Stage = 'ambient' | 'hearing' | 'thinking' | 'speaking' | 'answer' | 'paused' | 'off'

/** The brain animation for each stage (DualBrain). */
export function brainState(stage: Stage): 'idle' | 'listening' | 'thinking' | 'speaking' | 'paused' {
  if (stage === 'ambient' || stage === 'hearing') return 'listening'
  if (stage === 'thinking') return 'thinking'
  if (stage === 'speaking') return 'speaking'
  if (stage === 'paused' || stage === 'off') return 'paused'
  return 'idle'
}

/** A question the patient said aloud (same rule as the server's digest). */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim().toLowerCase()
  if (!t) return false
  if (t.endsWith('?')) return true
  return /^(wer|wo|wohin|woher|was|wann|wie|welche[rsnm]?|warum|wieso|weißt du|hab ich|habe ich|ist|war|kommt|kommt heute|wann kommt)\b/u.test(t) && t.split(/\s+/).length >= 2
}

const FEMININE = /^(tochter|frau|ehefrau|mutter|mama|schwester|enkelin|freundin|nichte|tante|oma|großmutter|schwiegertochter|schwiegermutter|nachbarin|cousine|kusine|partnerin|pflegerin|ärztin)$/i

/** "Tochter" → "Deine Tochter", "Sohn" → "Dein Sohn"; free text stays as it is. */
export function yourRelation(relation: string | null | undefined): string | null {
  const r = relation?.trim()
  if (!r) return null
  if (/\s/.test(r)) return r
  return `${FEMININE.test(r) ? 'Deine' : 'Dein'} ${r}`
}

/** A person is announced again only after 10 minutes without being seen. */
export function shouldAnnounce(lastSeen: number | undefined, now: number, quietMs = 10 * 60_000): boolean {
  return lastSeen === undefined || now - lastSeen > quietMs
}

/** Time to show an answer: about 2.5 words per second, at least 6 s. */
export function readingMs(text: string): number {
  return Math.max(6000, Math.round((text.split(/\s+/).length / 2.5) * 1000) + 2000)
}
