const TZ = 'Europe/Berlin'

export const timeLabel = (iso: string) => new Intl.DateTimeFormat('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
export const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat('de-DE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso))
const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d)

/** "today" / "tomorrow" / null, in Berlin time. */
export function relativeDay(iso: string, now = new Date()): 'today' | 'tomorrow' | null {
  const day = ymd(new Date(iso))
  if (day === ymd(now)) return 'today'
  if (day === ymd(new Date(now.getTime() + 86_400_000))) return 'tomorrow'
  return null
}

/** <input type="datetime-local"> value (Berlin wall clock) → ISO with the right offset. */
export function localInputToIso(value: string): string {
  // Interpret as Berlin time: find the offset Berlin has at that instant.
  const asUtc = new Date(`${value}:00Z`)
  const berlin = new Date(asUtc.toLocaleString('en-US', { timeZone: TZ }))
  const utc = new Date(asUtc.toLocaleString('en-US', { timeZone: 'UTC' }))
  return new Date(asUtc.getTime() - (berlin.getTime() - utc.getTime())).toISOString()
}

export const hhmm = (t: string) => t.slice(0, 5)
