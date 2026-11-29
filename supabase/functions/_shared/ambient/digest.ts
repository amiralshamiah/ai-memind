// PROTOTYP Begleitmodus: turns the day's protocol into memories the patient can ask about.
// Pure functions (tested): presence of known people, things said, described photos.
export interface Segment {
  id: string
  kind: 'speech' | 'audio' | 'photo' | 'presence' | 'assist'
  at: string
  transcript: string | null
  is_question: boolean
  people: string[]
  description: string | null
  objects?: { name: string; place: string }[]
}

export interface KnownPerson {
  id: string
  name: string
  relation: string | null
}

export interface MemoryDraft {
  title: string
  summary: string
  quote: string | null
  when_text: string
  people: string[]
  segment_ids: string[]
}

const TZ = 'Europe/Berlin'
export const timeOf = (iso: string) => new Intl.DateTimeFormat('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
const dateOf = (iso: string) => new Intl.DateTimeFormat('de-DE', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso))
const minutes = (a: string, b: string) => Math.abs(Date.parse(b) - Date.parse(a)) / 60_000
const firstName = (n: string) => n.split(' ')[0] ?? n

/** A question the patient said aloud: ends with "?" or starts like one. */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim().toLowerCase()
  if (!t) return false
  if (t.endsWith('?')) return true
  return /^(wer|wo|wohin|woher|was|wann|wie|welche[rsnm]?|warum|wieso|weißt du|hab ich|habe ich|ist|war|kommt|kommt heute|wann kommt)\b/u.test(t) && t.split(/\s+/).length >= 2
}

export function buildDigest(segments: Segment[], people: KnownPerson[]): MemoryDraft[] {
  const byId = new Map(people.map((p) => [p.id, p]))
  const sorted = [...segments].sort((a, b) => a.at.localeCompare(b.at))
  const drafts: MemoryDraft[] = []

  // 1. presence: one memory per person and visit (a new visit after 30 minutes without seeing them)
  const lastSeen = new Map<string, { draft: MemoryDraft; at: string }>()
  for (const s of sorted.filter((x) => x.kind === 'presence' || (x.kind === 'photo' && x.people.length))) {
    for (const pid of s.people) {
      const p = byId.get(pid)
      if (!p) continue
      const prev = lastSeen.get(pid)
      if (prev && minutes(prev.at, s.at) <= 30) {
        prev.draft.segment_ids.push(s.id)
        prev.at = s.at
        continue
      }
      const name = firstName(p.name)
      const draft: MemoryDraft = {
        title: `${name} war da`,
        summary: `${name}${p.relation ? ` (${p.relation})` : ''} war am ${dateOf(s.at)} um ${timeOf(s.at)} Uhr bei dir.`,
        quote: null,
        when_text: `${dateOf(s.at)} ${timeOf(s.at)}`,
        people: [pid],
        segment_ids: [s.id],
      }
      drafts.push(draft)
      lastSeen.set(pid, { draft, at: s.at })
    }
  }

  // 2. things said (not questions): consecutive sentences within 10 minutes form one memory
  let group: Segment[] = []
  const flush = () => {
    if (!group.length) return
    const first = group[0]!
    const texts = group.map((g) => g.transcript!.trim()).filter(Boolean)
    const joined = texts.map((t) => `„${t}“`).join(' ')
    drafts.push({
      title: `Gesagt um ${timeOf(first.at)}`,
      summary: `Um ${timeOf(first.at)} Uhr hast du gesagt: ${joined}`.slice(0, 2000),
      quote: texts[0]!.slice(0, 1000),
      when_text: `${dateOf(first.at)} ${timeOf(first.at)}`,
      people: [],
      segment_ids: group.map((g) => g.id),
    })
    group = []
  }
  for (const s of sorted.filter((x) => x.kind === 'speech' && !x.is_question && x.transcript?.trim())) {
    if (group.length && minutes(group[group.length - 1]!.at, s.at) > 10) flush()
    group.push(s)
  }
  flush()

  // 3. described photos (with vision): what was seen and who was there
  for (const s of sorted.filter((x) => x.kind === 'photo' && x.description?.trim())) {
    const names = s.people.map((id) => byId.get(id)).filter(Boolean).map((p) => firstName(p!.name))
    drafts.push({
      title: `Foto um ${timeOf(s.at)}`,
      summary: `Um ${timeOf(s.at)} Uhr: ${s.description!.trim()}${names.length ? ` Dabei: ${names.join(', ')}.` : ''}`.slice(0, 2000),
      quote: null,
      when_text: `${dateOf(s.at)} ${timeOf(s.at)}`,
      people: s.people.filter((id) => byId.has(id)),
      segment_ids: [s.id],
    })
  }
  // 4. where things are (from photos with vision): one memory per object and sighting; the newest wins in answers
  for (const s of sorted.filter((x) => x.kind === 'photo' && x.objects?.length)) {
    for (const o of s.objects!.slice(0, 8)) {
      const name = o.name.trim()
      const place = o.place.trim()
      if (!name || !place) continue
      drafts.push({
        title: `Wo: ${name}`,
        summary: `${name[0]!.toUpperCase()}${name.slice(1)} lag um ${timeOf(s.at)} Uhr ${place}.`.slice(0, 2000),
        quote: null,
        when_text: `${dateOf(s.at)} ${timeOf(s.at)}`,
        people: [],
        segment_ids: [s.id],
      })
    }
  }
  return drafts
}
