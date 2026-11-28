// Sensitive topic matching (§7.5). Two independent checks; a match in either counts (patient safety first).
// 1) lexical with concepts and relations (always, no AI), 2) Claude judging meaning (with ai_processing).

const STOP = new Set(
  'der die das den dem des ein eine einen einem einer und oder aber mit mich mir mein meine meinem meinen meiner sein seine seiner seinem seinen ihr ihre ihrem ihren ich du er sie es wir ist war waren hat hatte bei von vom zum zur zu im in an am auf aus für wie was wer wo wann als auch noch nicht so da dann sehr'.split(' '),
)

// Words that mean the same hard thing map to one concept.
const CONCEPTS: [RegExp, string][] = [
  [/^(tod|tode?s|tot|tote[nr]?|starb|starben|sterben|stirbt|gestorben|verstorben|verstarb|beerdigung|begraben|grab|friedhof|trauer|abschied)$/, '#tod'],
  [/^(unfall|unfalls|unfälle|verunglückt|zusammenstoß|crash)$/, '#unfall'],
  [/^(krieg|krieges|kriegs|front|flucht|vertreibung|bomben)$/, '#krieg'],
  [/^(krank|krankheit|krebs|krankenhaus|klinik|operation)$/, '#krankheit'],
  [/^(scheidung|geschieden|trennung|getrennt)$/, '#trennung'],
  [/^(schulden|pleite|konkurs|insolvenz)$/, '#schulden'],
  [/^(ehefrau|frau|gattin|witwer)$/, '#ehefrau'],
  [/^(ehemann|mann|gatte|witwe)$/, '#ehemann'],
]
const STRONG = new Set(['#tod', '#unfall', '#krieg', '#krankheit', '#trennung', '#schulden'])

function tokens(text: string): Set<string> {
  const out = new Set<string>()
  for (const raw of text.toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 3 || STOP.has(raw)) continue
    const concept = CONCEPTS.find(([re]) => re.test(raw))?.[1]
    out.add(concept ?? raw)
  }
  return out
}

export interface KnownPerson {
  name: string
  relation: string | null
}

/** Adds the relation of every named person ("Anna" → also "#ehefrau"), so stories match topics about roles. */
export function expandWithPeople(text: string, people: KnownPerson[]): string {
  const lower = text.toLowerCase()
  const extra = people
    .filter((p) => p.relation && p.name.split(/\s+/).some((n) => n.length >= 3 && new RegExp(`(^|[^\\p{L}])${n.toLowerCase()}([^\\p{L}]|$)`, 'u').test(lower)))
    .map((p) => p.relation)
  return extra.length ? `${text} ${extra.join(' ')}` : text
}

/** Lexical match: a shared strong concept, or most of the topic's content words. */
export function lexicalTopicMatch(text: string, topic: string, people: KnownPerson[] = []): boolean {
  const t = tokens(expandWithPeople(text, people))
  const k = [...tokens(topic)]
  if (!k.length) return false
  const shared = k.filter((x) => t.has(x))
  const strongTopic = k.filter((x) => STRONG.has(x))
  if (strongTopic.length) {
    // a hard topic ("Tod seiner Frau") matches when its hard concept and at least one other of its words appear,
    // or when the topic is only the hard concept itself
    // years and numbers are rarely said again: they never become a required second word
    const otherWords = k.filter((x) => !STRONG.has(x) && !/^\d+$/.test(x))
    return strongTopic.some((s) => t.has(s)) && (otherWords.length === 0 || otherWords.some((x) => t.has(x)))
  }
  return shared.length / k.length >= 0.6
}

export interface Topic {
  id: string
  topic: string
  mode: 'never' | 'gentle'
  gentle_reply: string | null
}

export function matchTopicsLexically(text: string, topics: Topic[], people: KnownPerson[]): Topic[] {
  return topics.filter((tp) => lexicalTopicMatch(text, tp.topic, people))
}

/** "never" wins over "gentle" when several topics match. */
export function strictest(topics: Topic[]): Topic | null {
  return topics.find((t) => t.mode === 'never') ?? topics.find((t) => t.mode === 'gentle') ?? null
}
