// PROTOTYP Begleitmodus: small, testable rules of the companion screen.

/** waiting: someone asked the patient, who gets time first; assisting: quiet hints in the patient's voice */
export type Stage = 'ambient' | 'hearing' | 'thinking' | 'speaking' | 'answer' | 'waiting' | 'assisting' | 'paused' | 'off'

/** The brain animation for each stage (DualBrain). */
export function brainState(stage: Stage): 'idle' | 'listening' | 'thinking' | 'speaking' | 'paused' {
  if (stage === 'ambient' || stage === 'hearing' || stage === 'waiting') return 'listening'
  if (stage === 'assisting') return 'speaking'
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

// ---------------------------------------------------------------------------
// Conversation assist: who asks whom, hesitation, recognition (all automatic).

export type Utterance = 'self_question' | 'question_to_patient' | 'who_am_i' | 'filler' | 'recognised' | 'statement'

const norm = (t: string) => t.toLowerCase().normalize('NFC').replace(/[.,!…]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Sounds of searching for a word: "ähm", "weiß nicht", "wie heißt das noch". */
export function isFiller(text: string): boolean {
  const t = norm(text)
  if (!t) return true
  return /^((äh+m*|ähm|öh+m*|hm+|mh+|tja|also|moment|warte|na ja|naja|keine ahnung|weiß (ich )?nicht|ich weiß (es )?nicht|ich komm(e)? nicht drauf|mir fällt (es|das|der name)? ?nicht ein|wie hieß (der|die|das|er|sie) (noch|gleich)|wie heißt (der|die|das|er|sie) (noch|gleich)|da war doch was|warte mal)( |$))+/.test(t) && t.split(' ').length <= 8
}

/** "Ach ja", "genau", "stimmt": the patient found it. */
export function isRecognition(text: string): boolean {
  return /(^| )(ach ja|ach so|genau|stimmt|richtig|natürlich|jetzt weiß ich|ich erinnere mich|ja klar|na klar)( |$)/.test(norm(text))
}

/**
 * Who asks whom. Questions to the patient ("Weißt du …", "Erinnerst du dich …", the patient's name) give
 * the patient time first; questions the patient asks (first person, or plain "Wo ist …") get help at once.
 */
export function classifyUtterance(text: string, names: string[] = []): Utterance {
  const t = norm(text)
  if (isRecognition(text)) return 'recognised'
  if (isFiller(text)) return 'filler'
  if (!looksLikeQuestion(text)) return 'statement'
  if (/(weißt|erkennst|kennst) du (noch )?(wer|wie) ich (bin|heiße)|wer bin ich|kennst du mich( noch)?|erkennst du mich|weißt du (noch )?meinen namen/.test(t)) return 'who_am_i'
  const toPatient = /(^| )(du|dich|dir|dein\w*|erinnerst|weißt du|kennst du|sie noch)( |$)/.test(t) || names.some((n) => n && new RegExp(`(^| )${n.toLowerCase()}( |$)`).test(t))
  const selfFirst = /(^| )(ich|mein\w*|mir|mich|wir|unser\w*)( |$)/.test(t)
  if (toPatient && !selfFirst) return 'question_to_patient'
  return 'self_question'
}

/** The next automatic step while the patient is helped. */
export function assistStep(input: { waitingSince: number; now: number; hesitationMs: number; lastHintAt: number | null; hintEveryMs: number; level: number; maxLevel: number }): 'wait' | 'first_hint' | 'next_hint' | 'done' {
  if (input.lastHintAt === null) return input.now - input.waitingSince >= input.hesitationMs ? 'first_hint' : 'wait'
  if (input.level >= input.maxLevel) return 'done'
  return input.now - input.lastHintAt >= input.hintEveryMs ? 'next_hint' : 'wait'
}
