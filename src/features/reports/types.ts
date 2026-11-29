export interface ReportData {
  days: number
  days_with_use: number
  hints: { question: number; person: number; evening: number }
  interviews: number
  new_memories: number
  visits: number
  doctor_appointments: number
  medications: { recorded: number; confirmed: number }
}

export interface Report {
  id: string
  period: 'week' | 'month'
  period_start: string
  period_end: string
  updated_at: string
  data: ReportData
}

export interface DoctorNote {
  id: string
  created_at: string
  report_id: string
  author_user_id: string
  text: string
}

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('de-DE', { ...o, timeZone: 'UTC' }).format(d)

/** "November 2026" or the dates of a week (Monday – Sunday). */
export function periodDates(r: Pick<Report, 'period' | 'period_start' | 'period_end'>): { month?: string; from?: string; to?: string } {
  if (r.period === 'month') return { month: fmt(utc(r.period_start), { month: 'long', year: 'numeric' }) }
  const last = utc(r.period_end)
  last.setUTCDate(last.getUTCDate() - 1)
  return { from: fmt(utc(r.period_start), { day: 'numeric', month: 'short' }), to: fmt(last, { day: 'numeric', month: 'short', year: 'numeric' }) }
}

export function isRunning(r: Pick<Report, 'period_end'>, today = new Date()): boolean {
  return utc(r.period_end).getTime() > Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
}

export const totalHints = (d: ReportData) => d.hints.question + d.hints.person + d.hints.evening
