// Everyday questions answered directly from what is stored (no AI, nothing invented):
// orientation (day, date, time), appointments, medication, what happened today, feelings.
// Also a relevance check so a memory is only used when it really has to do with the question.

const TZ = 'Europe/Berlin'

export const norm = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

// ---------------- intents ----------------

export type Orientation = 'day' | 'date' | 'time' | 'year' | 'month' | null
export function orientationIntent(q: string): Orientation {
  const t = norm(q)
  if (/(wie spat|wieviel uhr|wie viel uhr|uhrzeit)/.test(t)) return 'time'
  if (/(welches datum|was fur ein datum|der wievielte|den wievielten|welches datum|datum haben wir|datum ist)/.test(t)) return 'date'
  if (/(welcher tag|was fur ein tag|welchen tag|wochentag)/.test(t)) return 'day'
  if (/(welches jahr|welches jahr haben wir|was fur ein jahr)/.test(t)) return 'year'
  if (/(welcher monat|welchen monat)/.test(t)) return 'month'
  return null
}

export function appointmentIntent(q: string): { doctor: boolean; person: string | null } | null {
  const t = norm(q)
  const doctor = /(arzt|arztin|doktor|praxis|zahnarzt)/.test(t)
  const come = t.match(/wann (?:kommt|besucht mich|ist) ([a-z]+)/)
  if (doctor && /(wann|termin|muss ich|gehe ich)/.test(t)) return { doctor: true, person: null }
  if (come && !['der', 'die', 'das', 'mein', 'meine', 'heute'].includes(come[1]!)) return { doctor: false, person: come[1]! }
  if (/(termin|besuch|kommt heute|kommt morgen|steht (heute |morgen )?(noch )?an|was ist (heute|morgen) los|was habe ich (heute|morgen) vor|was ist geplant)/.test(t)) return { doctor: false, person: null }
  return null
}

export function medicationIntent(q: string): 'taken' | 'which' | null {
  const t = norm(q)
  if (!/(tablett|medikament|pille|tropfen|arznei|medizin)/.test(t)) return null
  if (/(genommen|eingenommen|geschluckt)/.test(t)) return 'taken'
  return 'which'
}

export function todayIntent(q: string): 'did' | 'visitors' | null {
  const t = norm(q)
  if (/(war heute jemand|wer war heute|hat mich (heute )?jemand besucht|war jemand (hier|da|zu besuch))/.test(t)) return 'visitors'
  if (/(was habe ich heute|was hab ich heute|was war heute|was ist heute passiert)/.test(t) && !/(vor|geplant|an$)/.test(t)) return 'did'
  return null
}

export function feelingIntent(q: string): boolean {
  const t = norm(q)
  return /(ich habe angst|ich hab angst|ich fuhle mich (schlecht|allein|einsam|verloren|unsicher)|ich bin (so )?(traurig|einsam|allein|verwirrt|durcheinander|unruhig)|mir geht es (nicht gut|schlecht)|ich weiss nicht (mehr )?wo ich bin|wo bin ich|ich will nach hause|ich finde mich nicht zurecht)/.test(t)
}

// ---------------- answers ----------------

const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('de-DE', { timeZone: TZ, ...o }).format(d)
const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d)
export const timeOf = (d: Date) => fmt(d, { hour: '2-digit', minute: '2-digit' })

export function orientationText(kind: Exclude<Orientation, null>, now = new Date()): string {
  const day = fmt(now, { weekday: 'long' })
  const date = fmt(now, { day: 'numeric', month: 'long', year: 'numeric' })
  if (kind === 'time') return `Es ist ${timeOf(now)} Uhr, ${day}.`
  if (kind === 'year') return `Wir haben das Jahr ${fmt(now, { year: 'numeric' })}.`
  if (kind === 'month') return `Wir haben ${fmt(now, { month: 'long' })} ${fmt(now, { year: 'numeric' })}.`
  return `Heute ist ${day}, der ${date}.`
}

/** "heute", "morgen", "übermorgen" or the weekday with date. */
export function whenText(at: Date, now = new Date()): string {
  const diff = Math.round((Date.parse(dayKey(at)) - Date.parse(dayKey(now))) / 86_400_000)
  const day = diff === 0 ? 'Heute' : diff === 1 ? 'Morgen' : diff === 2 ? 'Übermorgen' : `Am ${fmt(at, { weekday: 'long', day: 'numeric', month: 'long' })}`
  return `${day} um ${timeOf(at)} Uhr`
}

export interface Appt { title: string; kind: string; starts_at: string; person_name: string | null; notes: string | null }
export function appointmentText(list: Appt[], intent: { doctor: boolean; person: string | null }, now = new Date()): string {
  let items = list.filter((a) => Date.parse(a.starts_at) >= now.getTime() - 30 * 60_000)
  if (intent.doctor) items = items.filter((a) => a.kind === 'doctor')
  if (intent.person) items = items.filter((a) => norm(`${a.title} ${a.person_name ?? ''}`).includes(intent.person!))
  items.sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  if (!items.length) {
    if (intent.person) return `Ein Besuch von ${intent.person[0]!.toUpperCase()}${intent.person.slice(1)} ist nicht eingetragen.`
    return intent.doctor ? 'Ein Arzttermin ist nicht eingetragen.' : 'In den nächsten Tagen ist kein Termin eingetragen.'
  }
  const one = (a: Appt) => `${whenText(new Date(a.starts_at), now)}: ${a.title}.${a.notes ? ` ${a.notes}.` : ''}`
  return items.slice(0, intent.person || intent.doctor ? 1 : 2).map(one).join(' ').replace(/\.\./g, '.')
}

export interface Med { id: string; name: string; dose: string | null; times: string[] }
export interface MedEvent { medication_id: string; due_at: string; confirmed_at: string | null }
export function medicationText(kind: 'taken' | 'which', meds: Med[], events: MedEvent[], now = new Date()): string {
  if (!meds.length) return 'Es sind keine Medikamente eingetragen.'
  if (kind === 'which') {
    return meds.map((m) => `${m.name}${m.dose ? ` (${m.dose})` : ''} um ${m.times.map((t) => t.slice(0, 5)).join(' und ')} Uhr`).join('; ') + '.'
  }
  const today = dayKey(now)
  const hhmm = timeOf(now)
  const parts: string[] = []
  for (const m of meds) {
    for (const t of m.times.map((x) => x.slice(0, 5)).filter((x) => x <= hhmm)) {
      const ev = events.find((e) => e.medication_id === m.id && dayKey(new Date(e.due_at)) === today && timeOf(new Date(e.due_at)) === t)
      parts.push(ev?.confirmed_at ? `${m.name} (${t} Uhr): bestätigt um ${timeOf(new Date(ev.confirmed_at))} Uhr` : `${m.name} (${t} Uhr): noch nicht bestätigt`)
    }
  }
  if (!parts.length) return 'Heute ist noch keine Einnahme fällig.'
  return parts.join('. ') + '.'
}

export function visitorsText(names: { name: string; at: string }[]): string {
  if (!names.length) return 'Heute habe ich noch keinen Besuch bemerkt.'
  const seen = new Map<string, string>()
  for (const n of names) if (!seen.has(n.name)) seen.set(n.name, n.at)
  return 'Heute war da: ' + [...seen].map(([n, at]) => `${n} (um ${timeOf(new Date(at))} Uhr)`).join(', ') + '.'
}

export function didText(items: { at: string; text: string }[]): string {
  if (!items.length) return 'Für heute habe ich noch nichts festgehalten.'
  return 'Heute: ' + items.slice(-4).map((i) => `um ${timeOf(new Date(i.at))} Uhr – ${i.text.replace(/\.$/, '')}`).join('; ') + '.'
}

/** Calm words; the person's own message for hard days comes first when there is one. */
export function feelingText(ownMessage: string | null, trusted: string | null): string {
  if (ownMessage) return ownMessage.slice(0, 300)
  return `Du bist nicht allein. Atme ruhig ein und aus.${trusted ? ` ${trusted} ist für dich da – ruf gern an.` : ''}`
}

// ---------------- relevance ----------------

const STOP = new Set(
  'wer wie was wann wo wohin woher warum wieso welche welcher welches habe hab haben hatte hast ist sind war waren bin mein meine meinen meinem meiner ich mir mich du dir dich er sie es wir ihr uns und oder aber der die das den dem des ein eine einen einem einer heute fruher immer schon noch mal denn eigentlich doch gern gerne bitte jetzt dann bei mit von zum zur auf aus fur uber nach kann konnen muss soll will weiss weisst gibt gab geben wieder'.split(' '),
)
const SYN: Record<string, string[]> = {
  arbeit: ['werft', 'lehre', 'stelle', 'beruf', 'firma', 'arbeit', 'gearbeitet', 'kollege'],
  gearbeitet: ['werft', 'lehre', 'stelle', 'beruf', 'firma', 'arbeit'],
  beruf: ['werft', 'lehre', 'stelle', 'beruf', 'arbeit'],
  geheiratet: ['hochzeit', 'heirat', 'verheiratet'],
  hochzeit: ['hochzeit', 'heirat', 'verheiratet'],
  gegessen: ['gefruhstuckt', 'fruhstuck', 'essen', 'gegessen', 'mittag', 'brot', 'abendbrot'],
  essen: ['gefruhstuckt', 'fruhstuck', 'essen', 'gegessen', 'mittag'],
  angerufen: ['anruf', 'angerufen', 'telefon'],
  oma: ['grossmutter', 'oma'],
  grossmutter: ['grossmutter', 'oma'],
}
const LIFE_AREA: Record<string, string[]> = { work: ['arbeit', 'gearbeitet', 'beruf', 'job', 'firma'], family: ['familie', 'kinder', 'eltern'] }
// German word root: strip common endings ("heirateten" → "heirat", "sonntags" → "sonntag")
const base = (w: string) => w.replace(/(eten|ten|te|et|en|er|es|em|e|n|s|t)$/, '')
/** Same root, or a compound whose last part is the word ("volksschule" ~ "schule"); "schulden" ≠ "schule". */
function sameWord(a: string, b: string): boolean {
  const x = base(a), y = base(b)
  if (x.length < 3 || y.length < 3) return a === b
  return x === y || (y.length >= 4 && x.endsWith(y)) || (x.length >= 4 && y.endsWith(x))
}

export function keywords(q: string): string[] {
  return norm(q).split(' ').filter((w) => (w.length >= 4 || w in SYN) && !STOP.has(w))
}

/** How many words of the question this memory shares (word stems, synonyms or life area). */
export function relevanceScore(question: string, memoryText: string, lifeArea?: string | null): number {
  const tokens = norm(memoryText).split(' ').filter((t) => t.length >= 3)
  let n = 0
  for (const w of keywords(question)) {
    const variants = [w, ...(SYN[w] ?? [])]
    if (variants.some((v) => tokens.some((t) => sameWord(t, v))) || (lifeArea && (LIFE_AREA[lifeArea] ?? []).includes(w))) n++
  }
  return n
}

/** Does this memory have to do with the question? */
export const relevant = (question: string, memoryText: string, lifeArea?: string | null) => relevanceScore(question, memoryText, lifeArea) > 0

/** From a protocol memory with several quotes ("Um 9:12 Uhr hast du gesagt: „A“ „B“"), keep the quote that answers. */
export function pickQuote(question: string, summary: string): string {
  const quotes = [...summary.matchAll(/„([^“]+)“/g)].map((m) => m[1]!)
  if (quotes.length < 2) return summary
  const best = quotes.map((q) => ({ q, n: relevanceScore(question, q) })).sort((a, b) => b.n - a.n)[0]!
  if (!best.n) return summary
  const head = summary.slice(0, summary.indexOf('„')).trim()
  return `${head} „${best.q}“`
}
