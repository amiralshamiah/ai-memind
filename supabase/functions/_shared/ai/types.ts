// One provider interface for chat, embeddings and speech-to-text (CLAUDE.md "AI").
export interface Usage {
  inputTokens: number
  outputTokens: number
}

export interface EmbedResult {
  vectors: number[][]
  model: string
  usage: Usage
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}
export interface ChatResult {
  text: string
  model: string
  usage: Usage
}

export interface TranscribeResult {
  text: string
  model: string
  usage: Usage
}

export interface AiProvider {
  /** Name as listed in docs/processors.md, written to the audit log. */
  readonly name: string
  embed(texts: string[]): Promise<EmbedResult>
  chat(messages: ChatMessage[], opts?: { jsonSchema?: unknown; maxTokens?: number }): Promise<ChatResult>
  transcribe(audio: Uint8Array, mimeType: string): Promise<TranscribeResult>
}
