// One provider interface for chat, embeddings and speech-to-text (CLAUDE.md "AI").
export interface Usage {
  inputTokens: number
  outputTokens: number
}

/** Every result names the provider that actually ran it, so the audit log is exact. */
interface Attributed {
  provider: string
  model: string
  usage: Usage
}

export interface EmbedResult extends Attributed {
  vectors: number[][]
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}
export interface ChatOptions {
  jsonSchema?: Record<string, unknown>
  maxTokens?: number
  effort?: 'low' | 'medium' | 'high'
}
export interface ChatResult extends Attributed {
  text: string
}

export interface TranscribeResult extends Attributed {
  text: string
}

export interface AiProvider {
  /** Name of the chat provider; "mock" means rules instead of a model. */
  readonly name: string
  embed(texts: string[]): Promise<EmbedResult>
  chat(messages: ChatMessage[], opts?: ChatOptions): Promise<ChatResult>
  transcribe(audio: Uint8Array, mimeType: string): Promise<TranscribeResult>
  /** Describes a photo (PROTOTYP Begleitmodus). Missing when the chat provider has no vision (mock). */
  describeImage?(image: Uint8Array, mimeType: string, instruction: string): Promise<ChatResult>
}

/** The model declined or could not answer; callers fall back calmly (§8.1). */
export class AiUnavailable extends Error {
  constructor(public reason: 'refusal' | 'max_tokens' | 'error' | 'invalid_output', message?: string) {
    super(message ?? reason)
  }
}
