import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Download, FileText, NotebookPen, ShieldCheck, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { callFunctionBlob, errorCode } from '@/lib/functions'
import { useCircle } from '@/features/circles/circleContext'
import { useAuth } from '@/features/auth/authContext'
import { EmptyState } from '@/features/shell/EmptyState'
import { ErrorText, PageHeader, Section } from '@/features/manage/PageHeader'
import { formatDate } from '@/features/manage/format'
import { DeathConfirmCard } from '@/features/legacy/LegacyPage'
import { isRunning, periodDates, totalHints, type DoctorNote, type Report } from './types'

function usePeriodLabel() {
  const { t } = useTranslation('doctor')
  return (r: Report) => {
    const d = periodDates(r)
    return d.month ?? t('reports.periodWeek', { from: d.from, to: d.to })
  }
}

/** Opens (and refreshes) the reports through ensure_reports: audited, consent checked in the database. */
function useReports(circleId: string) {
  const [reports, setReports] = useState<Report[] | null>(null)
  const [noConsent, setNoConsent] = useState(false)
  useEffect(() => {
    void supabase.rpc('ensure_reports', { p_circle_id: circleId }).then(({ data, error }) => {
      if (error) {
        setNoConsent(errorCode(error) === 'consent_required')
        setReports([])
        return
      }
      setReports((data ?? []) as Report[])
    })
  }, [circleId])
  return { reports, noConsent }
}

/** Doctor: one step of the guardianship confirmation (§6.3), shown where the doctor starts. */
function GuardianConfirmCard({ moreBase }: { moreBase: string }) {
  const { t } = useTranslation('doctor')
  const circle = useCircle()
  const [pending, setPending] = useState(false)
  useEffect(() => {
    void supabase
      .from('guardianship')
      .select('active, doctor_confirmed_at')
      .eq('circle_id', circle.circle_id)
      .maybeSingle()
      .then(({ data }) => setPending(Boolean(data && !data.active && !data.doctor_confirmed_at)))
  }, [circle.circle_id])
  if (!pending) return null
  return (
    <section className="flex flex-col items-start gap-2 rounded-card border-2 border-primary/40 bg-secondary p-5" data-testid="guardian-confirm-card">
      <h2 className="flex items-center gap-2 text-xl font-extrabold">
        <ShieldCheck className="size-6 text-primary" aria-hidden />
        {t('guardian.title')}
      </h2>
      <p>{t('guardian.body', { name: circle.subject_name })}</p>
      <Button asChild>
        <Link to={`${moreBase}/guardian`}>{t('guardian.open')}</Link>
      </Button>
    </section>
  )
}

export function ReportsPage({ base, backTo, moreBase }: { base: string; backTo?: string; moreBase?: string }) {
  const { t } = useTranslation('doctor')
  const circle = useCircle()
  const { reports, noConsent } = useReports(circle.circle_id)
  const [period, setPeriod] = useState<'week' | 'month'>('week')
  const label = usePeriodLabel()
  const list = useMemo(() => (reports ?? []).filter((r) => r.period === period), [reports, period])

  return (
    <div className="flex flex-col gap-6" data-testid="reports-page">
      <PageHeader title={t('reports.title', { name: circle.subject_name })} intro={t('reports.intro')} backTo={backTo} />
      {circle.role === 'doctor' && <DeathConfirmCard />}
      {circle.role === 'doctor' && moreBase && <GuardianConfirmCard moreBase={moreBase} />}
      {noConsent ? (
        <p className="rounded-card border-2 border-warning p-5 text-lg" role="status">
          {t('reports.noConsent', { name: circle.nickname ?? circle.subject_name })}
        </p>
      ) : reports && reports.length === 0 ? (
        <EmptyState icon={FileText} title={t('reports.emptyTitle')} body={t('reports.emptyBody')} />
      ) : (
        <>
          <div className="flex gap-2" role="tablist">
            {(['week', 'month'] as const).map((p) => (
              <Button key={p} role="tab" aria-selected={period === p} variant={period === p ? 'default' : 'outline'} onClick={() => setPeriod(p)}>
                {t(`reports.${p}`)}
              </Button>
            ))}
          </div>
          <ul className="flex flex-col gap-3" data-testid="report-list">
            {list.map((r) => (
              <li key={r.id}>
                <Link
                  to={`${base}/${r.id}`}
                  className="flex min-h-20 items-center gap-4 rounded-card border bg-card p-4 transition-colors hover:border-primary focus-visible:border-primary"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2 font-extrabold">
                      {label(r)}
                      {isRunning(r) && <Badge variant="outline">{t('reports.running')}</Badge>}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {t('reports.short.hints')}: {totalHints(r.data)} · {t('reports.short.visits')}: {r.data.visits} · {t('reports.short.days')}: {r.data.days_with_use}
                    </span>
                  </span>
                  <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

export function ReportPage({ backTo }: { backTo: string }) {
  const { t } = useTranslation(['doctor', 'manage'])
  const { reportId } = useParams()
  const circle = useCircle()
  const { session } = useAuth()
  const me = session?.user.id
  const isDoctor = circle.role === 'doctor'
  const label = usePeriodLabel()
  const [report, setReport] = useState<Report | null | undefined>(undefined)
  const [notes, setNotes] = useState<DoctorNote[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [{ data: r }, { data: n }] = await Promise.all([
      supabase.from('reports').select('id, period, period_start, period_end, updated_at, data').eq('id', reportId!).maybeSingle(),
      supabase.from('doctor_notes').select('id, created_at, report_id, author_user_id, text').eq('report_id', reportId!).order('created_at'),
    ])
    setReport((r as Report | null) ?? null)
    setNotes((n ?? []) as DoctorNote[])
  }, [reportId])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  async function pdf() {
    if (!report) return
    setBusy(true)
    setError(null)
    try {
      const blob = await callFunctionBlob('report-pdf', { report_id: report.id })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `memind-bericht-${report.period}-${report.period_start}.pdf`
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (err) {
      setError(t(`manage:errors.${errorCode(err)}`, { defaultValue: t('manage:errors.generic') }))
    } finally {
      setBusy(false)
    }
  }

  async function addNote(e: FormEvent) {
    e.preventDefault()
    if (!report || !text.trim()) return
    const { error: insError } = await supabase.from('doctor_notes').insert({ circle_id: circle.circle_id, report_id: report.id, text: text.trim() })
    if (insError) return setError(t('manage:errors.generic'))
    setText('')
    await load()
  }

  async function removeNote(id: string) {
    await supabase.from('doctor_notes').delete().eq('id', id)
    await load()
  }

  if (report === undefined) return null
  if (report === null) return <EmptyState icon={FileText} title={t('reports.emptyTitle')} body={t('reports.emptyBody')} />
  const d = report.data
  const lines = [
    t('reports.lines.days', { used: d.days_with_use, days: d.days }),
    t('reports.lines.hints', { total: totalHints(d), ...d.hints }),
    t('reports.lines.interviews', { count: d.interviews }),
    t('reports.lines.memories', { count: d.new_memories }),
    t('reports.lines.visits', { count: d.visits }),
    t('reports.lines.doctor', { count: d.doctor_appointments }),
    d.medications.recorded ? t('reports.lines.meds', d.medications) : t('reports.lines.medsNone'),
  ]

  return (
    <div className="flex flex-col gap-6" data-testid="report-page">
      <PageHeader title={label(report)} intro={circle.subject_name} backTo={backTo}>
        {isRunning(report) && <Badge variant="outline" className="self-start">{t('reports.running')}</Badge>}
      </PageHeader>
      <Section>
        <ul className="flex flex-col gap-2 text-lg" data-testid="report-lines">
          {lines.map((l) => (
            <li key={l} className="border-b pb-2 last:border-0">{l}</li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">{t('reports.note')}</p>
        <Button variant="outline" className="self-start" disabled={busy} onClick={() => void pdf()}>
          <Download aria-hidden />
          {busy ? t('reports.pdfBusy') : t('reports.pdf')}
        </Button>
        {error && <ErrorText>{error}</ErrorText>}
      </Section>

      {(isDoctor || notes.length > 0) && (
        <Section title={t('notes.title')}>
          <p className="text-sm text-muted-foreground">{t('notes.visibility')}</p>
          {notes.length > 0 && (
            <ul className="flex flex-col gap-3" data-testid="notes">
              {notes.map((n) => (
                <li key={n.id} className="flex items-start justify-between gap-3 rounded-card border bg-background p-4">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-sm font-bold text-muted-foreground">{formatDate(n.created_at)}</span>
                    <p className="break-words whitespace-pre-line">{n.text}</p>
                  </div>
                  {n.author_user_id === me && (
                    <Button variant="ghost" size="icon" aria-label={t('notes.delete')} onClick={() => void removeNote(n.id)}>
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {isDoctor && (
            <form onSubmit={addNote} className="flex flex-col gap-3">
              <Label htmlFor="note">{t('notes.label')}</Label>
              <Textarea id="note" value={text} maxLength={2000} placeholder={t('notes.placeholder')} onChange={(e) => setText(e.target.value)} />
              <Button type="submit" className="self-start" disabled={!text.trim()}>
                <NotebookPen aria-hidden />
                {t('notes.save')}
              </Button>
            </form>
          )}
        </Section>
      )}

      <p className="max-w-prose text-sm text-muted-foreground" data-testid="intended-purpose">{t('reports.purpose')}</p>
    </div>
  )
}

/** Doctor: all notes of this circle, with the report they belong to. */
export function NotesPage({ reportsBase }: { reportsBase: string }) {
  const { t } = useTranslation('doctor')
  const circle = useCircle()
  const label = usePeriodLabel()
  const [rows, setRows] = useState<(DoctorNote & { reports: Report | null })[] | null>(null)
  useEffect(() => {
    void supabase
      .from('doctor_notes')
      .select('id, created_at, report_id, author_user_id, text, reports(id, period, period_start, period_end, updated_at, data)')
      .eq('circle_id', circle.circle_id)
      .order('created_at', { ascending: false })
      .then(({ data }) => setRows((data ?? []) as unknown as (DoctorNote & { reports: Report | null })[]))
  }, [circle.circle_id])
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('notes.title')} intro={t('notes.visibility')} />
      {rows && rows.length === 0 ? (
        <EmptyState icon={NotebookPen} title={t('notes.emptyTitle')} body={t('notes.emptyBody')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {(rows ?? []).map((n) => (
            <li key={n.id} className="flex flex-col gap-1 rounded-card border bg-card p-4">
              <span className="text-sm font-bold text-muted-foreground">
                {formatDate(n.created_at)}
                {n.reports && (
                  <>
                    {' · '}
                    <Link className="text-primary hover:underline" to={`${reportsBase}/${n.report_id}`}>
                      {t('notes.forReport', { period: label(n.reports) })}
                    </Link>
                  </>
                )}
              </span>
              <p className="break-words whitespace-pre-line">{n.text}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
