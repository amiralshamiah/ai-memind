// PROTOTYP Begleitmodus: "Wer ist Luisa?" — the patient knows the name and asks who it is.
// Answered from the person's own record (relation, note), forgiving about how speech recognition spells names.
import { relationPhrase } from './ladder.ts'

export interface WhoPerson {
  id: string
  name: string
  relation: string | null
  notes: string | null
  life_status: string
  /** consented: the note may be used; otherwise only name and relation */
  shown: boolean
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()

function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!
    d[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j]!
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return d[b.length]!
}

const similar = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && distance(a, b) <= (Math.max(a.length, b.length) >= 7 ? 2 : 1))

/** The name asked about in "wer ist …", "wer war …", "kennst du …", "wer ist eigentlich …". */
export function askedName(question: string): string | null {
  const m = norm(question).match(/^(?:und )?(?:wer (?:ist|war)|kennst du|weisst du wer|wer genau ist|sag mir wer|sage mir wer|erzahl mir (?:von|uber)|erzahle mir (?:von|uber)|erinnerst du dich an)(?: (?:eigentlich|denn|nochmal|noch mal|nochmals|die|der|das))* (.+?)(?: (?:ist|war|nochmal|noch mal|eigentlich|denn))?$/)
  const name = m?.[1]?.trim()
  if (!name || /^(ich|das|da|du|er|sie|es|hier|heute|gekommen|gestern)( |$)/.test(name)) return null
  return name
}

export function findPerson(question: string, people: WhoPerson[]): WhoPerson | null {
  const asked = askedName(question)
  if (!asked) return null
  const words = asked.split(' ')
  let best: { p: WhoPerson; score: number } | null = null
  for (const p of people) {
    const parts = norm(p.name).split(' ')
    const full = parts.join(' ')
    let score = 0
    if (asked === full) score = 3
    else if (words.some((w) => w === parts[0])) score = 2.5
    else if (words.some((w) => similar(w, parts[0]!))) score = 2
    else if (parts.slice(1).some((x) => words.some((w) => similar(w, x)))) score = 1
    if (score && (!best || score > best.score)) best = { p, score }
  }
  return best?.p ?? null
}

/** One calm sentence (or two): who the person is to the patient. */
export function whoIsText(p: WhoPerson): string {
  const first = p.name.split(' ')[0] ?? p.name
  const verb = p.life_status === 'living' ? 'ist' : 'war'
  const main = p.relation ? `${first} ${verb} ${relationPhrase(p.relation)}.` : `${first} gehört zu den Menschen, die dir nahe sind.`
  const note = p.shown && p.notes ? ` ${p.notes.split(/(?<=[.!?])\s/)[0]!.trim().slice(0, 160)}` : ''
  return `${main}${note}`.slice(0, 300)
}
