/** Must match the vector(...) columns in the migrations (docs/SPEC.md §5: one constant). */
export const EMBEDDING_DIM = 1024

const env = (k: string) => (typeof Deno !== 'undefined' ? Deno.env.get(k) : undefined)

/**
 * Chat provider: "anthropic" (Claude, decision 2026-11-28) or "mock" (rules, for local dev and tests).
 * Embeddings and speech-to-text have their own setting; Claude offers neither.
 */
export const AI_PROVIDER = env('AI_PROVIDER') ?? 'mock'
export const EMBED_PROVIDER = env('EMBED_PROVIDER') ?? 'mock'
export const STT_PROVIDER = env('STT_PROVIDER') ?? 'mock'
