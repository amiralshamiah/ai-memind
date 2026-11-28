export type DayPart = 'morning' | 'day' | 'evening'

export function dayPart(date: Date): DayPart {
  const h = date.getHours()
  if (h >= 4 && h < 11) return 'morning'
  if (h >= 11 && h < 18) return 'day'
  return 'evening'
}

export function formatPatientDate(date: Date): string {
  return new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(date)
}
