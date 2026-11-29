// Report PDF (§12 phase 9). Standard font, A4, counts only; notes are those the caller may read.
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib'
import { INTENDED_PURPOSE, periodLabel, REPORT_NOTE, reportLines, type ReportData } from './wording.ts'

export interface PdfInput {
  subjectName: string
  period: 'week' | 'month'
  periodStart: string
  periodEnd: string
  data: ReportData
  notes: { created_at: string; text: string }[]
  generatedAt: Date
}

// Helvetica (WinAnsi) covers German; anything else (emoji, other scripts) becomes "?".
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'
export function toWinAnsi(text: string): string {
  return [...text.normalize('NFC')]
    .map((c) => {
      const n = c.codePointAt(0)!
      if (c === '\n') return c
      if ((n >= 0x20 && n <= 0x7e) || (n >= 0xa0 && n <= 0xff) || WIN_ANSI_EXTRA.includes(c)) return c
      return '?'
    })
    .join('')
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = []
  for (const para of toWinAnsi(text).split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word
      if (font.widthOfTextAtSize(next, size) > width && line) {
        out.push(line)
        line = word
      } else line = next
    }
    out.push(line)
  }
  return out
}

export async function buildReportPdf(input: PdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(toWinAnsi(`Memind Nutzungsbericht – ${periodLabel(input.period, input.periodStart, input.periodEnd)}`))
  doc.setProducer('Memind')
  doc.setCreator('Memind')
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const [W, H] = [595.28, 841.89]
  const margin = 56
  const width = W - 2 * margin
  const green = rgb(0.06, 0.4, 0.29)
  const grey = rgb(0.35, 0.35, 0.35)
  let page = doc.addPage([W, H])
  let y = H - margin

  const text = (s: string, opts: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; gap?: number } = {}) => {
    const font = opts.font ?? regular
    const size = opts.size ?? 11
    for (const line of wrap(s, font, size, width)) {
      if (y < margin + size) {
        page = doc.addPage([W, H])
        y = H - margin
      }
      page.drawText(line, { x: margin, y: y - size, size, font, color: opts.color ?? rgb(0.1, 0.1, 0.1) })
      y -= size * 1.45
    }
    y -= opts.gap ?? 0
  }

  text('Memind – Nutzungsbericht', { font: bold, size: 20, color: green, gap: 4 })
  text(input.subjectName, { font: bold, size: 13 })
  text(periodLabel(input.period, input.periodStart, input.periodEnd), { size: 12, gap: 14 })
  for (const line of reportLines(input.data)) text(`•  ${line}`, { size: 12, gap: 2 })
  y -= 10
  text(REPORT_NOTE, { size: 10, color: grey, gap: 10 })

  if (input.notes.length) {
    text('Ärztliche Notizen', { font: bold, size: 13, gap: 2 })
    for (const n of input.notes) {
      text(new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeZone: 'Europe/Berlin' }).format(new Date(n.created_at)), { font: bold, size: 10, color: grey })
      text(n.text, { size: 11, gap: 6 })
    }
    y -= 6
  }

  text(INTENDED_PURPOSE, { size: 9, color: grey, gap: 4 })
  text(`Erstellt am ${new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(input.generatedAt)}. Vertraulich.`, { size: 9, color: grey })
  return await doc.save()
}
