import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admin, callFn, newUser, signIn, stack } from './helpers'

const CIRCLE = '00000000-0000-4000-b000-000000000001'

async function pdf(client: SupabaseClient, reportId: string) {
  const { data } = await client.auth.getSession()
  return fetch(`${stack().API_URL}/functions/v1/report-pdf`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${data.session!.access_token}`, apikey: stack().ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ report_id: reportId }),
  })
}

describe('reports and PDF export (§12 phase 9)', () => {
  it('the doctor opens reports with counts only and downloads a PDF; the export is audited', async () => {
    const doctor = await signIn('dr.keller@demo.memind.test')
    const { data: reports, error } = await doctor.rpc('ensure_reports', { p_circle_id: CIRCLE })
    expect(error).toBeNull()
    const week = (reports as { id: string; period: string; data: Record<string, unknown> }[]).find((r) => r.period === 'week')!
    expect(Object.keys(week.data).sort()).toEqual(['days', 'days_with_use', 'doctor_appointments', 'hints', 'interviews', 'medications', 'new_memories', 'visits'])

    const res = await pdf(doctor, week.id)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    const doc = await PDFDocument.load(new Uint8Array(await res.arrayBuffer()))
    expect(doc.getTitle()).toMatch(/^Memind Nutzungsbericht – Woche /)

    const { data: audit } = await admin().from('audit_log').select('action, details').eq('circle_id', CIRCLE).eq('action', 'report.export').eq('target_id', week.id)
    expect(audit!.length).toBeGreaterThan(0)
    expect(JSON.stringify(audit)).not.toMatch(/Hochzeit|Demo-Frage/)
  })

  it('a member of another circle gets nothing', async () => {
    const doctor = await signIn('dr.keller@demo.memind.test')
    const { data: reports } = await doctor.from('reports').select('id').eq('circle_id', CIRCLE).limit(1)
    const stranger = await signIn((await newUser('Fremde Ärztin')).email)
    expect((await pdf(stranger, reports![0]!.id)).status).toBe(404)
    expect((await callFn(stranger, 'report-pdf', { report_id: 'nope' })).status).toBe(400)
  })
})
