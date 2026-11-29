// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { checkWording, INTENDED_PURPOSE, periodLabel, REPORT_KEYS, REPORT_NOTE, reportLines, type ReportData } from './wording.ts'
import { buildReportPdf, toWinAnsi } from './pdf.ts'

const data: ReportData = {
  days: 7, days_with_use: 4, hints: { question: 3, person: 1, evening: 2 }, interviews: 1, new_memories: 5,
  visits: 2, doctor_appointments: 1, medications: { recorded: 9, confirmed: 7 },
}

function strings(v: unknown): string[] {
  if (typeof v === 'string') return [v]
  if (v && typeof v === 'object') return Object.values(v).flatMap(strings)
  return []
}

describe('§10 checklist: reports describe use, not health', () => {
  it('catches health wording', () => {
    for (const bad of [
      'Die Gedächtnisleistung hat abgenommen.', 'Erinnerungsquote 60 %', 'Verschlechterung seit letzter Woche',
      'Hinweis auf Demenz', 'Wir empfehlen eine Anpassung der Therapie', 'Score: 12 Punkte', '3 davon selbst erinnert',
      'Verlauf der Woche', 'Auffällig wenig Nutzung', 'Besser als im Vormonat',
    ]) expect(checkWording(bad), bad).not.toEqual([])
  })
  it('every report sentence passes', () => {
    for (const line of reportLines(data)) expect(checkWording(line), line).toEqual([])
    expect(checkWording(reportLines({ ...data, medications: { recorded: 0, confirmed: 0 } }).join(' '))).toEqual([])
    expect(checkWording(periodLabel('week', '2026-11-23', '2026-11-30'))).toEqual([])
    expect(checkWording(REPORT_NOTE + ' ' + INTENDED_PURPOSE)).toEqual([])
  })
  it('every text of the doctor area passes (src/locales/de/doctor.json)', () => {
    const locale = JSON.parse(readFileSync(new URL('../../../../src/locales/de/doctor.json', import.meta.url), 'utf8'))
    for (const s of strings(locale)) expect(checkWording(s), s).toEqual([])
  })
  it('the intended purpose is exactly the §10 sentence', () => {
    const spec = readFileSync(new URL('../../../../docs/SPEC.md', import.meta.url), 'utf8').replace(/\s+/g, ' ')
    expect(spec).toContain(`"${INTENDED_PURPOSE}"`)
  })
  it('reports carry counts only (fixed keys, numbers)', () => {
    expect(Object.keys(data).sort()).toEqual([...REPORT_KEYS].sort())
    for (const v of Object.values(data)) {
      if (typeof v === 'object') for (const n of Object.values(v)) expect(typeof n).toBe('number')
      else expect(typeof v).toBe('number')
    }
  })
  it('labels periods', () => {
    expect(periodLabel('week', '2026-11-23', '2026-11-30')).toBe('Woche 23.11.2026 – 29.11.2026')
    expect(periodLabel('month', '2026-11-01', '2026-12-01')).toBe('November 2026')
  })
})

describe('report PDF', () => {
  it('builds an A4 PDF with title and survives any note text', async () => {
    const bytes = await buildReportPdf({
      subjectName: 'Peter Brandt', period: 'week', periodStart: '2026-11-23', periodEnd: '2026-11-30', data,
      notes: [{ created_at: '2026-11-28T10:00:00Z', text: 'Gespräch am Freitag 🙂 — Grüße\nzweite Zeile ' + 'lang '.repeat(80) }],
      generatedAt: new Date('2026-11-29T12:00:00Z'),
    })
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
    const doc = await PDFDocument.load(bytes)
    expect(doc.getTitle()).toBe('Memind Nutzungsbericht – Woche 23.11.2026 – 29.11.2026')
    expect(Math.round(doc.getPage(0).getWidth())).toBe(595)
  })
  it('replaces characters the standard font cannot show', () => {
    expect(toWinAnsi('Grüße „Peter“ 🙂 ✓')).toBe('Grüße „Peter“ ? ?')
  })
})
