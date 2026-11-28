/** Must match the vector(...) columns in the migrations (docs/SPEC.md §5: one constant). */
export const EMBEDDING_DIM = 1024

/** Which provider runs. Only "mock" exists until an EU provider is chosen (SPEC §14.1). */
export const AI_PROVIDER = Deno.env.get('AI_PROVIDER') ?? 'mock'
