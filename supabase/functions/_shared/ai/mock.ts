import { EMBEDDING_DIM } from './config.ts'
import type { AiProvider, ChatMessage } from './types.ts'

/**
 * Local test provider: nothing leaves the system.
 * Embeddings are hashed bags of words (deterministic, crude lexical similarity), enough for
 * development and tests. Real semantic matching needs an embedding provider.
 */
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const STOPWORDS = new Set(
  'der die das den dem des ein eine einen einem einer und oder aber mit mich mir mein meine meinem meinen ich du er sie es wir ihr ist war waren hat hatte haben bei von vom zum zur zu im in an am auf aus für wie was wer wo wann als auch noch nicht nur sehr dann denn dass so da hier immer jeden jede jedes sich uns unser unsere'.split(' '),
)

/**
 * Words plus character trigrams, hashed into EMBEDDING_DIM buckets and normalised.
 * Trigrams make inflections and compounds meet ("Schule" ~ "Volksschule", "Hochzeit" ~ "Hochzeitstag").
 * Lexical, not semantic: synonyms without shared letters do not match until a real provider is chosen.
 */
export function mockEmbedding(text: string): number[] {
  const v = new Array<number>(EMBEDDING_DIM).fill(0)
  const add = (token: string, weight: number) => {
    const h = hash(token)
    v[h % EMBEDDING_DIM]! += (h & 1) === 0 ? weight : -weight
  }
  const words = text
    .toLowerCase()
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
  for (const w of words) {
    add(`w:${w}`, 1)
    const padded = `^${w}$`
    for (let i = 0; i + 3 <= padded.length; i++) add(`t:${padded.slice(i, i + 3)}`, 0.5)
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1
  return v.map((x) => x / norm)
}

const tokens = (s: string) => Math.ceil(s.length / 4)

export const mockProvider: AiProvider = {
  name: 'mock',
  async embed(texts) {
    return {
      vectors: texts.map(mockEmbedding),
      provider: 'mock',
      model: 'mock-embed-1',
      usage: { inputTokens: texts.reduce((n, t) => n + tokens(t), 0), outputTokens: 0 },
    }
  },
  async chat(messages: ChatMessage[]) {
    return {
      text: '{"found": false}',
      provider: 'mock',
      model: 'mock-chat-1',
      usage: { inputTokens: messages.reduce((n, m) => n + tokens(m.content), 0), outputTokens: 4 },
    }
  },
  async transcribe() {
    return { text: '', provider: 'mock', model: 'mock-stt-1', usage: { inputTokens: 0, outputTokens: 0 } }
  },
}
