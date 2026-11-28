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

export function mockEmbedding(text: string): number[] {
  const v = new Array<number>(EMBEDDING_DIM).fill(0)
  const words = text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
  for (const w of words) {
    const h = hash(w)
    v[h % EMBEDDING_DIM]! += (h & 1) === 0 ? 1 : -1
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
