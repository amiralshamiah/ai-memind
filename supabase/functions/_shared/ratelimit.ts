import { HttpError } from './http.ts'

// Simple per-instance sliding window. Hosted functions run several instances, so this is a
// first line of defence; the platform's gateway limits are the second.
const hits = new Map<string, number[]>()

export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  if (recent.length >= max) throw new HttpError(429, 'rate_limited')
  recent.push(now)
  hits.set(key, recent)
}
