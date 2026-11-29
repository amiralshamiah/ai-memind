// Report wording (§10). Reports describe use, never health: no diagnosis, no scores, no course of disease,
// no recommendations. Every sentence a report can contain is checked by checkWording in tests.

/** Write exactly this into the app and docs (§10). */
export const INTENDED_PURPOSE =
  'Memind unterstützt Menschen und ihre Familien im Alltag beim Erinnern und Dokumentieren der Lebensgeschichte. Memind stellt keine Diagnosen, misst keinen Krankheitsverlauf und gibt keine Behandlungsempfehlungen.'

export const REPORT_NOTE =
  'Dieser Bericht beschreibt nur, wie Memind genutzt wurde. Er enthält keine Inhalte aus Erinnerungen und keine Bewertung der Gesundheit.'

// The §10 checklist as word stems. A match anywhere outside INTENDED_PURPOSE fails the check.
const FORBIDDEN: [RegExp, string][] = [
  [/diagnos/i, 'Diagnose'],
  [/demenz|alzheimer/i, 'Krankheitsbezeichnung'],
  [/krankheit|krank\b|erkrank|gesundheitszustand|gesund\b/i, 'Gesundheitszustand'],
  [/verlauf|verschlechter|verbesser|abbau|rückgang|rückschritt|fortschritt|trend|entwicklung/i, 'Verlauf'],
  [/score|punktzahl|punkte\b|leistung|kognitiv|gedächtnis|vergess|vergisst|vergaß|merkfähig/i, 'Leistungsmessung'],
  [/quote|\brate\b|prozent|%|durchschnitt/i, 'Kennzahl'],
  [/defizit|störung|symptom|befund|auffällig|stadium|schweregrad|risiko|prognose/i, 'klinische Wertung'],
  [/therapie|behandlung|empfehl|empfohlen|sollte|medikation anpassen|dosis/i, 'Empfehlung'],
  [/\bnormal|erfolg|fehler|richtig|falsch|besser|schlechter|bewertung/i, 'Wertung'],
  [/selbst erinnert|erinnerungsquote|erkannt/i, 'Erinnerungsergebnis'],
]

/** Returns the checklist items a text violates; [] means it passes. */
export function checkWording(text: string): string[] {
  const t = text.split(INTENDED_PURPOSE).join(' ').split(REPORT_NOTE).join(' ')
  return FORBIDDEN.filter(([re]) => re.test(t)).map(([, label]) => label)
}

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

/** The only keys a report may carry (tested): counts, nothing else. */
export const REPORT_KEYS = ['days', 'days_with_use', 'hints', 'interviews', 'new_memories', 'visits', 'doctor_appointments', 'medications'] as const

const dateDe = (iso: string) => new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
const monthDe = (iso: string) => new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))

export function periodLabel(period: 'week' | 'month', start: string, end: string): string {
  if (period === 'month') return monthDe(start)
  const last = new Date(`${end}T00:00:00Z`)
  last.setUTCDate(last.getUTCDate() - 1)
  return `Woche ${dateDe(start)} – ${dateDe(last.toISOString().slice(0, 10))}`
}

/** The report as sentences (PDF). The app shows the same sentences from src/locales/de/doctor.json. */
export function reportLines(d: ReportData): string[] {
  const hints = d.hints.question + d.hints.person + d.hints.evening
  return [
    `Tage mit Nutzung: ${d.days_with_use} von ${d.days}`,
    `Hinweise genutzt: ${hints} (Fragen: ${d.hints.question}, Personenkarten: ${d.hints.person}, Abendrunde: ${d.hints.evening})`,
    `Biografie-Gespräche: ${d.interviews}`,
    `Neu eingetragene Erinnerungen: ${d.new_memories}`,
    `Besuche: ${d.visits}`,
    `Arzttermine: ${d.doctor_appointments}`,
    d.medications.recorded
      ? `Medikamente: ${d.medications.confirmed} von ${d.medications.recorded} erfassten Einnahmen bestätigt`
      : 'Medikamente: keine Einnahmen erfasst',
  ]
}
