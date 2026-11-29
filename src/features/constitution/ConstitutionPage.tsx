import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Minus, RotateCcw, Sparkles, Trash2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { callFunction, errorCode } from '@/lib/functions'
import { register, useCircle } from '@/features/circles/circleContext'
import { areaPath } from '@/features/circles/routing'
import { ReauthPanel } from '@/features/auth/ReauthPanel'
import { ErrorText, PageHeader, Section } from '@/features/manage/PageHeader'
import { formatDate } from '@/features/manage/format'
import { canDecide, groupRules, lastReviewed, type Rule, type RuleStatus } from './logic'
import { DriftQuestions } from './DriftQuestions'

interface EvidenceMemory {
  id: string
  title: string
  quote: string | null
  when_text: string | null
}

type Decide = (rule: Rule, status: RuleStatus, note?: string) => Promise<void>

export function ConstitutionPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation(['constitution', 'manage'])
  const circle = useCircle()
  const ctx = register(circle)
  const decider = canDecide(circle)
  const isSubject = circle.role === 'subject'
  const [rules, setRules] = useState<Rule[] | null>(null)
  const [memories, setMemories] = useState<Map<string, EvidenceMemory>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [reauth, setReauth] = useState(false)
  const [proposeState, setProposeState] = useState<{ busy: boolean; message?: string; noAi?: boolean }>({ busy: false })

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('constitution_rules')
      .select('id, text, status, source, note, evidence_memory_ids, reviewed_at, on_behalf, created_at')
      .eq('circle_id', circle.circle_id)
      .order('created_at')
    const list = (data ?? []) as Rule[]
    setRules(list)
    const ids = [...new Set(list.flatMap((r) => r.evidence_memory_ids))]
    if (ids.length) {
      // RLS decides what is visible: family never sees hidden memories here either
      const { data: mem } = await supabase.from('memories').select('id, title, quote, when_text').in('id', ids)
      setMemories(new Map(((mem ?? []) as EvidenceMemory[]).map((m) => [m.id, m])))
    }
  }, [circle.circle_id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  const groups = useMemo(() => groupRules(rules ?? []), [rules])
  const last = useMemo(() => lastReviewed(rules ?? []), [rules])

  const decide: Decide = async (rule, status, note) => {
    setError(null)
    const { error: rpcError } = await supabase.rpc('review_constitution_rule', { p_rule_id: rule.id, p_status: status, p_note: note ?? null })
    if (rpcError) {
      const code = errorCode(rpcError)
      if (code === 'reauth_required') return setReauth(true)
      return setError(t(`manage:errors.${code}`, { defaultValue: t('manage:errors.generic') }))
    }
    await load()
  }

  async function remove(rule: Rule) {
    const { error: delError } = await supabase.from('constitution_rules').delete().eq('id', rule.id)
    if (delError) return setError(t('manage:errors.generic'))
    await load()
  }

  async function propose() {
    setProposeState({ busy: true })
    try {
      const res = await callFunction<{ proposed: number; reason?: string }>('constitution', { circle_id: circle.circle_id, action: 'propose' })
      const message =
        res.reason === 'not_enough_memories'
          ? t('propose.notEnough')
          : res.proposed > 0
            ? t('propose.found', { count: res.proposed })
            : t('propose.none')
      setProposeState({ busy: false, message })
      await load()
    } catch (err) {
      const code = errorCode(err)
      if (code === 'consent_required') setProposeState({ busy: false, message: t('propose.noAi'), noAi: true })
      else if (code === 'ai_unavailable') setProposeState({ busy: false, message: t('propose.unavailable') })
      else setProposeState({ busy: false, message: t(`manage:errors.${code}`, { defaultValue: t('manage:errors.generic') }) })
    }
  }

  const memoryBase = `${areaPath(circle.circle_id, isSubject ? 'subject' : 'family')}/memories`
  const cardProps = { memories, memoryBase, decider, decide, ctx }

  return (
    <div className="flex flex-col gap-6" data-testid="constitution-page">
      <PageHeader title={t('title', { context: ctx })} intro={t('intro', { context: ctx })} backTo={backTo} />
      {!decider && !isSubject && <p className="text-muted-foreground">{t('readOnly')}</p>}
      {decider && !isSubject && <p className="rounded-md border-2 border-warning p-4">{t('guardianNote')}</p>}
      {reauth && <ReauthPanel />}
      {error && <ErrorText>{error}</ErrorText>}

      <Section title={t('review.title', { context: ctx })}>
        <div className="flex flex-col gap-1" role="status">
          <p className="text-lg font-bold">
            {groups.proposed.length ? t(`review.due_${ctx}`, { count: groups.proposed.length }) : t('review.empty', { context: ctx })}
          </p>
          {last && <p className="text-muted-foreground">{t('review.lastReview', { date: formatDate(last) })}</p>}
        </div>
        {groups.proposed.length > 0 && (
          <ul className="flex flex-col gap-4">
            {groups.proposed.map((r) => (
              <li key={r.id}>
                <RuleCard rule={r} review {...cardProps} />
              </li>
            ))}
          </ul>
        )}
        {decider && (
          <div className="flex flex-col items-start gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => void propose()} disabled={proposeState.busy}>
              <Sparkles aria-hidden />
              {proposeState.busy ? t('propose.busy') : t('propose.button')}
            </Button>
            {proposeState.message && (
              <p role="status" className="text-muted-foreground">
                {proposeState.message}{' '}
                {proposeState.noAi && isSubject && (
                  <Link className="font-bold text-primary underline" to={`${areaPath(circle.circle_id, 'subject')}/consents`}>
                    {t('propose.noAiLink')}
                  </Link>
                )}
              </p>
            )}
          </div>
        )}
      </Section>

      <Section title={t('groups.confirmed', { context: ctx })}>
        <p className="text-muted-foreground">{t('groups.confirmedHint')}</p>
        {groups.confirmed.length === 0 ? (
          <p>{t('groups.emptyConfirmed', { context: ctx })}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {groups.confirmed.map((r) => (
              <li key={r.id}>
                <RuleCard rule={r} onDelete={isSubject && !circle.locked ? remove : undefined} {...cardProps} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      {(['not_always', 'rejected'] as const).map((status) =>
        groups[status].length ? (
          <Section key={status} title={t(`groups.${status}`)}>
            <p className="text-muted-foreground">{t(`groups.${status}Hint`)}</p>
            <ul className="flex flex-col gap-3">
              {groups[status].map((r) => (
                <li key={r.id}>
                  <RuleCard rule={r} onDelete={isSubject && !circle.locked ? remove : undefined} {...cardProps} />
                </li>
              ))}
            </ul>
          </Section>
        ) : null,
      )}

      {isSubject && !circle.locked && <AddRule circleId={circle.circle_id} onAdded={load} />}
      {isSubject && !circle.locked && <DriftQuestions circleId={circle.circle_id} hasConfirmed={groups.confirmed.length > 0} />}
    </div>
  )
}

function RuleCard({
  rule,
  review,
  memories,
  memoryBase,
  decider,
  decide,
  onDelete,
  ctx,
}: {
  rule: Rule
  review?: boolean
  memories: Map<string, EvidenceMemory>
  memoryBase: string
  decider: boolean
  decide: Decide
  onDelete?: (r: Rule) => Promise<void>
  ctx: 'du' | 'sie'
}) {
  const { t } = useTranslation('constitution')
  const [open, setOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const visible = rule.evidence_memory_ids.map((id) => memories.get(id)).filter((m): m is EvidenceMemory => Boolean(m))
  const hidden = rule.evidence_memory_ids.length - visible.length
  const evidenceId = `evidence-${rule.id}`

  async function run(status: RuleStatus, n?: string) {
    setBusy(true)
    await decide(rule, status, n)
    setBusy(false)
  }

  return (
    <article className={`flex flex-col gap-3 rounded-card border p-4 ${review ? 'border-2 border-primary/40 bg-background' : 'bg-background'}`} data-testid="rule-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 text-xl font-bold break-words">{rule.text}</p>
        <span className="flex flex-wrap gap-2">
          {rule.status === 'confirmed' && <Badge>{t('usedByTwin')}</Badge>}
          {!review && rule.status !== 'confirmed' && <Badge variant="outline">{t(`status.${rule.status}`)}</Badge>}
          {rule.source === 'subject' && <Badge variant="outline">{t('own')}</Badge>}
          {rule.on_behalf && <Badge variant="warning">{t('onBehalf')}</Badge>}
        </span>
      </div>
      {rule.note && <p className="text-muted-foreground">„{rule.note}“</p>}

      {rule.evidence_memory_ids.length > 0 ? (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1 self-start font-bold text-primary hover:underline"
            aria-expanded={open}
            aria-controls={evidenceId}
            onClick={() => setOpen((o) => !o)}
          >
            <ChevronDown className={`size-5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
            {t('evidence.show', { count: rule.evidence_memory_ids.length })}
          </button>
          {open && (
            <ul id={evidenceId} className="flex flex-col gap-2 border-l-4 border-secondary pl-4" data-testid="evidence">
              {visible.map((m) => (
                <li key={m.id}>
                  <Link to={`${memoryBase}/${m.id}`} className="font-bold hover:underline">
                    {m.title}
                  </Link>
                  {m.when_text && <span className="text-muted-foreground"> · {m.when_text}</span>}
                  {m.quote && <p className="text-muted-foreground italic">„{m.quote}“</p>}
                </li>
              ))}
              {hidden > 0 && <li className="text-muted-foreground">{t('evidence.hidden', { count: hidden })}</li>}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{rule.source === 'subject' ? t('evidence.none') : t('evidence.noneAi')}</p>
      )}

      {decider && review && !noteOpen && (
        <div className="flex flex-col gap-2">
          <p className="font-bold">{t('review.question', { context: ctx })}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="lg" disabled={busy} onClick={() => void run('confirmed')}>
              <Check aria-hidden />
              {t('action.confirmed')}
            </Button>
            <Button size="lg" variant="outline" disabled={busy} onClick={() => setNoteOpen(true)}>
              <Minus aria-hidden />
              {t('action.not_always')}
            </Button>
            <Button size="lg" variant="outline" disabled={busy} onClick={() => void run('rejected')}>
              <X aria-hidden />
              {t('action.rejected')}
            </Button>
          </div>
        </div>
      )}
      {decider && review && noteOpen && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`note-${rule.id}`}>{t('note.label', { context: ctx })}</Label>
          <Textarea id={`note-${rule.id}`} value={note} maxLength={300} placeholder={t('note.placeholder')} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void run('not_always', note)}>
              {note.trim() ? t('action.saveNote') : t('action.skipNote')}
            </Button>
            <Button variant="ghost" onClick={() => setNoteOpen(false)}>
              {t('manage:cancel')}
            </Button>
          </div>
        </div>
      )}
      {decider && !review && (
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run('proposed')}>
            <RotateCcw aria-hidden />
            {t('action.again')}
          </Button>
          {onDelete && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void onDelete(rule)} aria-label={`${t('action.delete')}: ${rule.text}`}>
              <Trash2 aria-hidden />
              {t('action.delete')}
            </Button>
          )}
        </div>
      )}
    </article>
  )
}

function AddRule({ circleId, onAdded }: { circleId: string; onAdded: () => Promise<void> }) {
  const { t } = useTranslation(['constitution', 'manage'])
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (text.trim().length < 3) return
    setError(null)
    const { error: rpcError } = await supabase.rpc('add_constitution_rule', { p_circle_id: circleId, p_text: text.trim() })
    if (rpcError) {
      const code = errorCode(rpcError)
      return setError(code === 'duplicate_rule' ? t('add.duplicate') : t(`manage:errors.${code}`, { defaultValue: t('manage:errors.generic') }))
    }
    setText('')
    await onAdded()
  }

  return (
    <Section title={t('add.title')}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Label htmlFor="own-rule">{t('add.label')}</Label>
        <Input id="own-rule" value={text} maxLength={200} placeholder={t('add.placeholder')} onChange={(e) => setText(e.target.value)} />
        {error && <ErrorText>{error}</ErrorText>}
        <Button type="submit" className="self-start" disabled={text.trim().length < 3}>
          {t('add.button')}
        </Button>
      </form>
    </Section>
  )
}

/** Card on the subject overview: open proposals for the weekly review. */
export function ConstitutionCard() {
  const { t } = useTranslation('constitution')
  const circle = useCircle()
  const [counts, setCounts] = useState<{ open: number; confirmed: number } | null>(null)

  useEffect(() => {
    void supabase
      .from('constitution_rules')
      .select('status')
      .eq('circle_id', circle.circle_id)
      .then(({ data }) => {
        const rows = (data ?? []) as { status: RuleStatus }[]
        setCounts({ open: rows.filter((r) => r.status === 'proposed').length, confirmed: rows.filter((r) => r.status === 'confirmed').length })
      })
  }, [circle.circle_id])

  if (!counts) return null
  return (
    <section className="flex flex-col items-start gap-2 rounded-card border bg-card p-5" data-testid="constitution-card">
      <h2 className="text-xl font-extrabold">{t('card.title')}</h2>
      <p className={counts.open ? 'text-lg font-bold' : 'text-muted-foreground'}>
        {counts.open ? t('card.pending', { count: counts.open }) : t('card.confirmed', { count: counts.confirmed })}
      </p>
      <Button asChild variant={counts.open ? 'default' : 'outline'}>
        <Link to={`${areaPath(circle.circle_id, 'subject')}/constitution`}>{t('card.open')}</Link>
      </Button>
    </section>
  )
}
