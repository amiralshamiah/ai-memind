// Deliberately simple: the server is the real validator (magic link only reaches real inboxes).
export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}
