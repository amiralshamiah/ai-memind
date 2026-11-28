// Personality constitution (§8.4): rules about how the subject is, each backed by memories.
// Pure functions: validation, de-duplication and the rule-based proposer used without a model.
import { mockEmbedding } from '../ai/mock.ts'

export interface EvidenceMemory {
  id: string
  title: string
  summary: string | null
  quote: string | null
  life_area: string | null
  feeling: string | null
}

export interface ProposedRule {
  text: string
  evidence_ids: string[]
}

/** Whole-word match that also works for umlauts and ß (\b does not). */
const w = (src: string) => new RegExp(`(?<!\\p{L})(?:${src})(?!\\p{L})`, 'iu')

export const MAX_PROPOSALS = 5
const MIN_LEN = 8
const MAX_LEN = 140

// §10: never diagnose, score or recommend treatment; rules describe a person, not an illness.
const FORBIDDEN = w(String.raw`demenz\p{L}*|alzheimer\p{L}*|krank\p{L}*|diagnos\p{L}*|symptom\p{L}*|therapie\p{L}*|medikament\p{L}*|tablette\p{L}*|vergess\p{L}*|vergisst|vergaß|gedächtnis\p{L}*|störung\p{L}*|defizit\p{L}*|patient\p{L}*`)

export function normalizeRule(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function cosine(a: number[], b: number[]) {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!
  return s
}

/** Same rule in other words (lexical with the local embedding; good enough to avoid re-proposals). */
export function isDuplicate(text: string, existing: string[], threshold = 0.8): boolean {
  const n = normalizeRule(text)
  if (existing.some((e) => normalizeRule(e) === n)) return true
  const v = mockEmbedding(text)
  return existing.some((e) => cosine(v, mockEmbedding(e)) >= threshold)
}

/** One short statement in the third person, no question, no advice, no diagnosis. */
export function isValidRuleText(text: string): boolean {
  const t = text.trim()
  if (t.length < MIN_LEN || t.length > MAX_LEN) return false
  if (/[?!]/.test(t) || /\n/.test(t)) return false
  if (/^(du|ich|wir|sie sollten|man sollte)\b/i.test(t)) return false
  if (t.split(/\s+/).length > 20) return false
  return !FORBIDDEN.test(t)
}

/**
 * Keeps only proposals that are valid, grounded in the given memories and new.
 * Evidence ids outside the given set are dropped; a rule without evidence is discarded (§8.4).
 */
export function acceptProposals(proposals: ProposedRule[], givenIds: Set<string>, existing: string[]): ProposedRule[] {
  const out: ProposedRule[] = []
  const seen = [...existing]
  for (const p of proposals) {
    if (out.length >= MAX_PROPOSALS) break
    const text = p.text.trim().replace(/\s+/g, ' ')
    const evidence = [...new Set(p.evidence_ids.filter((id) => givenIds.has(id)))].slice(0, 5)
    if (!evidence.length || !isValidRuleText(text) || isDuplicate(text, seen)) continue
    const finalText = /[.]$/.test(text) ? text : `${text}.`
    out.push({ text: finalText, evidence_ids: evidence })
    seen.push(finalText)
  }
  return out
}

// Rule-based proposals for the mock provider: themes recognised from words, not from a model.
const THEMES: { re: RegExp; text: string; areas?: string[] }[] = [
  { re: w(String.raw`witz\p{L}*|lach\p{L}*|humor\p{L}*|scherz\p{L}*|spaß`), text: 'Begegnet schwierigen Momenten mit Humor.' },
  { re: w(String.raw`hilf\p{L}*|half|geholfen|nachbar\p{L}*|ohne geld|umsonst|geschenkt|schenkte`), text: 'Hilft anderen gern, ohne etwas dafür zu wollen.' },
  { re: w(String.raw`lehre|werft|werkstatt|handwerk\p{L}*|schiffbau\p{L}*|repar\p{L}*|gesell\p{L}*|meister\p{L}*`), text: 'Ist stolz auf ehrliche Handarbeit.', areas: ['work', 'habits'] },
  { re: w(String.raw`garten\p{L}*|pflanz\p{L}*|blumen|gemüse|rosen`), text: 'Findet im Garten Ruhe.' },
  { re: w(String.raw`musik\p{L}*|sing\p{L}*|lied\p{L}*|chor|klavier|gitarre|tanz\p{L}*`), text: 'Freut sich über Musik.' },
  { re: w(String.raw`spazier\p{L}*|wander\p{L}*|wald|natur|deich|weser|meer|strand`), text: 'Ist gern draußen in der Natur.' },
  { re: w(String.raw`sonntag\p{L}*|jeden morgen|jeden abend|immer|jedes jahr|tradition\p{L}*|ritual\p{L}*`), text: 'Mag feste Gewohnheiten und Rituale.' },
  { re: w(String.raw`hochzeit|kinder|enkel\p{L}*|tochter|sohn|familie\p{L}*|großmutter|oma|opa`), text: 'Die Familie ist ein Mittelpunkt im Leben.', areas: ['family'] },
  { re: w(String.raw`pünktlich\p{L}*|ordnung|ordentlich|sorgfältig\p{L}*|genau`), text: 'Legt Wert auf Ordnung und Sorgfalt.' },
  { re: w(String.raw`freund\p{L}*|kamerad\p{L}*|zusammen|gemeinsam`), text: 'Pflegt Freundschaften über viele Jahre.', areas: ['friendships'] },
]

export function mockProposeRules(memories: EvidenceMemory[], existing: string[]): ProposedRule[] {
  const raw: ProposedRule[] = []
  for (const theme of THEMES) {
    const ids = memories
      .filter((m) => theme.re.test([m.title, m.summary, m.quote].filter(Boolean).join(' ')) || (theme.areas?.includes(m.life_area ?? '') ?? false))
      .map((m) => m.id)
    if (ids.length) raw.push({ text: theme.text, evidence_ids: ids.slice(0, 3) })
  }
  return acceptProposals(raw, new Set(memories.map((m) => m.id)), existing)
}
