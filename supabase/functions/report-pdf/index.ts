// Report as PDF (§12 phase 9). The caller's own client loads the report and notes, so RLS decides
// (doctors only with doctor_reports; notes only for those who may read them). Every export is audited.
import { z } from 'zod'
import { corsHeaders, handle, HttpError } from '../_shared/http.ts'
import { parseBody, requireMember, requireUser } from '../_shared/context.ts'
import { writeAudit } from '../_shared/audit.ts'
import { buildReportPdf } from '../_shared/reports/pdf.ts'
import type { ReportData } from '../_shared/reports/wording.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({ report_id: z.string().uuid() })

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`report-pdf:${ctx.userId}`, 20, 60_000)
    const { report_id } = await parseBody(req, Body)
    const { data: r } = await ctx.user.from('reports').select('id, circle_id, period, period_start, period_end, data').eq('id', report_id).maybeSingle()
    if (!r) throw new HttpError(404, 'not_found')
    const m = await requireMember(ctx, r.circle_id)
    const [{ data: notes }, { data: circle }] = await Promise.all([
      ctx.user.from('doctor_notes').select('created_at, text').eq('report_id', report_id).order('created_at'),
      ctx.admin.from('circles').select('subject_name').eq('id', r.circle_id).single(),
    ])
    const pdf = await buildReportPdf({
      subjectName: circle?.subject_name ?? '',
      period: r.period,
      periodStart: r.period_start,
      periodEnd: r.period_end,
      data: r.data as ReportData,
      notes: notes ?? [],
      generatedAt: new Date(),
    })
    await writeAudit(ctx.admin, {
      circle_id: r.circle_id,
      actor_user_id: ctx.userId,
      action: 'report.export',
      target_table: 'reports',
      target_id: r.id,
      details: { format: 'pdf', role: m.role, notes: notes?.length ?? 0 },
    })
    return new Response(pdf, {
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="memind-bericht-${r.period}-${r.period_start}.pdf"`,
        'Cache-Control': 'no-store',
      },
    })
  }),
)
