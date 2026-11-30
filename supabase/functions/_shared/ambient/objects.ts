// PROTOTYP Begleitmodus: "Wo sind meine Zigaretten?" finds the last photo that showed them.
// Lexical and forgiving (word stems, compounds), so it works without an embedding provider.

export interface Sighting {
  at: string
  objects: { name: string; place: string }[]
}

const STOP = new Set('wo ist sind meine mein meinen meiner habe hab ich die der das den liegt liegen lag hingelegt gelegt denn nochmal wieder eigentlich'.split(' '))
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss')
const words = (s: string) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w))
const stem = (w: string) => w.slice(0, Math.max(4, Math.min(w.length - 1, 6)))

/** Is the question about where something is? */
export const isWhereQuestion = (q: string) => /\b(wo|wohin)\b/i.test(q) || /\bfinde\b.*\bnicht\b/i.test(q)

function nameMatches(qWords: string[], name: string) {
  const n = norm(name)
  const nWords = words(name)
  return qWords.some((q) => n.includes(stem(q)) || nWords.some((w) => q.includes(stem(w))))
}

/** The newest sighting of an object the question names, or null. */
export function findObject(question: string, sightings: Sighting[]): { name: string; place: string; at: string } | null {
  if (!isWhereQuestion(question)) return null
  const qWords = words(question)
  if (!qWords.length) return null
  const sorted = [...sightings].sort((a, b) => b.at.localeCompare(a.at))
  for (const s of sorted) {
    const o = s.objects.find((x) => x.name?.trim() && x.place?.trim() && nameMatches(qWords, x.name))
    if (o) return { name: o.name.trim(), place: o.place.trim(), at: s.at }
  }
  return null
}
