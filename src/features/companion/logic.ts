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
  const t = text.trim().toLowerCase().replace(/[.,!…]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return false
  if (text.trim().endsWith('?')) return true
  if (t.split(' ').length < 2) return false
  // a question word at the start
  if (/^(wer|wo|wohin|woher|was|wann|wie|welche[rsnm]?|warum|wieso|weshalb|weißt du|hab ich|habe ich|hatte ich|bin ich|war ich|ist|war|sind|kommt|kommt heute|wann kommt|muss ich|soll ich|darf ich|kann ich)\b/u.test(t)) return true
  // spoken without "?": "…, habe ich gegessen oder nicht", "ob ich …", "… wo meine Brille ist"
  if (/(^| )(habe|hab|hatte|bin|war|muss|soll|darf|kann|hast|bist|ist|sind|kommt|kommen) (ich|du|wir|er|sie|es|julia|heute)( |$)/u.test(t) && !/^(ich|du|wir|er|sie|es) /u.test(t.replace(/^(ich habe vergessen|ich weiß nicht( mehr)?|ich erinnere mich nicht( mehr)?) ?/u, ''))) return true
  if (/(^| )(ob|wo|wohin|wann|warum|wieso) /u.test(t)) return true
  // "kennst du Luisa", "erinnerst du dich", "hast du gesehen": a verb ending in -st before "du"
  if (/(^| )\p{L}+st du( |$)/u.test(t)) return true
  // requests: "sag mir …", "erzähl mir von …", "erinnere mich an …"
  if (/^(sag|sage|erzähl|erzähle|zeig|zeige|erinner|erinnere|hilf) (mir|mich|uns)\b/u.test(t)) return true
  if (/ (oder nicht|oder|nicht wahr|ne|gell)$/u.test(t)) return true
  // feelings said aloud: Memind answers calmly
  if (/(ich habe angst|ich hab angst|ich fühle mich (schlecht|allein|einsam|verloren|unsicher)|ich bin (so )?(traurig|einsam|allein|verwirrt|durcheinander|unruhig)|mir geht es (nicht gut|schlecht)|ich will nach hause)/u.test(t)) return true
  // a memory gap said aloud is a request for help
  if (/(ich habe|hab) (es |das )?vergessen|ich weiß (es )?nicht mehr|ich erinnere mich nicht|fällt mir nicht (mehr )?ein/u.test(t)) return true
  return false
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

export type Utterance = 'self_question' | 'question_to_patient' | 'who_am_i' | 'who_is_that' | 'filler' | 'recognised' | 'statement'

const norm = (t: string) => t.toLowerCase().normalize('NFC').replace(/[.,!…]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Sounds of searching for a word: "ähm", "weiß nicht", "wie heißt das noch". */
export function isFiller(text: string): boolean {
  const t = norm(text)
  if (!t) return true
  return /^((äh+m*|ähm|öh+m*|hm+|mh+|tja|also|moment|warte|na ja|naja|keine ahnung|weiß (ich )?nicht|ich weiß (es )?nicht|ich komm(e)? nicht drauf|mir fällt (es|das|der name)? ?nicht ein|wie hieß (der|die|das|er|sie) (noch|gleich)|wie heißt (der|die|das|er|sie) (noch|gleich)|da war doch was|warte mal)( |$))+$/.test(t) && t.split(' ').length <= 8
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
  // "Wer ist das?" about someone present: answered from who was just recognised (Memind stays silent until asked)
  if (/^(und )?(wer ist (das|die|der)( da| hier| denn)?|wer ist denn das|wer ist die frau|wer ist der mann|wer steht da|kenne ich (den|die|ihn|sie|das))\??$/.test(t)) return 'who_is_that'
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
