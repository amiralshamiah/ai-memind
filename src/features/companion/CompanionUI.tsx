// PROTOTYP – nur intern: Begleitmodus screens (design "memind-pulse", 2026-11-29).
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { BookOpen, Brain, ChevronRight, Mic, Pause, Play, ShieldCheck, Sun } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { DualBrain } from '@/features/voice/DualBrain'
import { Avatar } from '@/features/people/Avatar'
import { useCompanionCtx } from './context'
import { brainState, yourRelation, type Stage } from './logic'
import { timeLabel } from '@/features/family/time'

/** The bar at the top of patient mode: "Begleitmodus läuft" and pause. */
export function CompanionBar() {
  const { t } = useTranslation('patient')
  const c = useCompanionCtx()
  if (!c?.enabled) return null
  const active = !c.paused
  return (
    <div className="flex items-center justify-between gap-3 border-b bg-secondary/60 px-4 py-2" data-testid="companion-bar">
      <div className="flex min-w-0 items-center gap-3">
        <span className={cn('relative flex size-11 shrink-0 items-center justify-center rounded-full bg-card text-primary', active && 'companion-pulse')} aria-hidden>
          <Brain className="size-6" />
        </span>
        <span className="flex min-w-0 flex-col leading-tight">
          <strong className="text-base text-primary">{active ? t('companion.running') : t('companion.paused')}</strong>
          <small className="text-sm text-muted-foreground">{active ? t('companion.sub') : t('companion.subPaused')}</small>
        </span>
      </div>
      <Button variant="outline" className="min-h-12 shrink-0 border bg-card" onClick={() => c.setPaused(!c.paused)} data-testid="companion-toggle">
        {active ? <Pause aria-hidden /> : <Play aria-hidden />}
        {active ? t('companion.pause') : t('companion.resume')}
      </Button>
    </div>
  )
}

function NeuralWave({ stage }: { stage: Stage }) {
  const bars = Array.from({ length: 31 }, (_, i) => i)
  const amp = stage === 'thinking' ? 1 : stage === 'hearing' ? 0.85 : stage === 'speaking' ? 0.9 : stage === 'paused' ? 0.15 : 0.45
  return (
    <div className={cn('neural-wave flex h-8 items-center justify-center gap-[3px]', `wave-${stage}`)} aria-hidden>
      {bars.map((i) => {
        const center = 1 - Math.abs(i - 15) / 15
        const h = Math.max(0.15, center * amp)
        return <span key={i} style={{ height: `${Math.round(h * 100)}%`, animationDelay: `${(i % 7) * 90}ms` }} className={i < 15 ? 'bg-[#E2876B]' : 'bg-primary'} />
      })}
    </div>
  )
}

/** The patient home while the companion runs: brains, automatic answers, who is here. */
export function CompanionHero({ name }: { name: string }) {
  const { t } = useTranslation('patient')
  const c = useCompanionCtx()!
  const [typing, setTyping] = useState(false)
  const [question, setQuestion] = useState('')
  const stage: Stage = c.paused ? 'paused' : c.stage
  const [label, title, sub] = t(`companion.stage.${stage}`, { returnObjects: true }) as [string, string, string]
  const view = c.exchange?.view
  const step = view?.steps[view.steps.length - 1]
  const canMore = view && view.status === 'open' && view.level < view.max_level
  const fromProtocol = Boolean((view as { from_protocol?: boolean } | null | undefined)?.from_protocol)

  function submit(e: FormEvent) {
    e.preventDefault()
    const q = question.trim()
    if (q.length < 2) return
    void c.hear(q) // typed like spoken: the same automatic decision (question, answer, "ach ja")
    setQuestion('')
    setTyping(false)
  }

  return (
    <section className="flex flex-col items-stretch gap-3" data-testid="companion-hero" data-stage={stage}>
      <header className="flex flex-col gap-1">
        <h1 className="text-4xl font-extrabold leading-tight">{t('companion.hello', { name })}</h1>
        <p className="text-xl text-muted-foreground">{t('companion.welcome')}</p>
      </header>

      <div className={cn('companion-stage relative -mx-3 rounded-card', `glow-${stage}`)}>
        <span className="absolute top-1 left-1/2 z-10 -translate-x-1/2 rounded-full border bg-card/90 px-3 py-1 text-[0.7rem] font-extrabold tracking-wider whitespace-nowrap text-primary uppercase shadow-sm" data-testid="companion-label">
          <span className="mr-1.5 inline-block size-2 rounded-full bg-primary align-middle companion-dot" aria-hidden />
          {label}
        </span>
        <DualBrain state={brainState(stage)} levelsRef={c.levelsRef} className="pt-6" />
        <div className="flex justify-between px-10 text-xs font-extrabold tracking-widest uppercase">
          <span className="text-[#C2563A]">● {t('companion.human')}</span>
          <span className="text-primary">● {t('companion.ai')}</span>
        </div>
        <NeuralWave stage={stage} />
      </div>

      <div className="text-center" aria-live="polite">
        <p className="text-3xl font-extrabold">{title}</p>
        <p className="text-lg text-muted-foreground">{sub}</p>
      </div>

      <article className="flex flex-col gap-3 rounded-card border bg-card p-4 shadow-sm" data-testid="companion-card">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-extrabold tracking-widest text-primary uppercase">
            <span className="inline-block size-2 rounded-full bg-primary" aria-hidden />
            {!c.exchange ? t('companion.cardActive') : stage === 'assisting' || stage === 'waiting' ? t('companion.cardAssist') : t('companion.cardAnswer')}
          </span>
          <span className="rounded bg-secondary px-2 py-0.5 text-xs font-bold text-muted-foreground">Prototyp</span>
        </div>
        {c.exchange ? (
          <>
            <div className="flex flex-col gap-1">
              <span className="text-sm font-bold text-muted-foreground">{c.exchange.mode === 'other' ? t('companion.askedYou') : t('companion.youAsked')}</span>
              <p className="flex items-center gap-2 rounded-xl bg-secondary px-3 py-2 text-xl font-bold text-primary" data-testid="companion-question" data-mode={c.exchange.mode}>
                <Mic className="size-5 shrink-0" aria-hidden />
                {c.exchange.question}
              </p>
            </div>
            <div className="flex items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary" aria-hidden>
                <Brain className="size-6" />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                {view && view.max_level > 1 && c.exchange.revealed && (
                  <span className="self-start rounded-full bg-secondary px-3 py-0.5 text-sm font-bold text-primary" data-testid="companion-hint-level">
                    {t('companion.hintOf', { level: view.level, max: view.max_level })}
                  </span>
                )}
                <p className="text-2xl font-extrabold leading-snug" data-testid="companion-answer">
                  {c.exchange.mode === 'other' && !c.exchange.revealed
                    ? t('companion.takeTime')
                    : (step?.text ?? (stage === 'thinking' || stage === 'hearing' ? t('companion.thinking') : 'Ich finde gerade nichts dazu. Frag gern später noch einmal.'))}
                </p>
                {step && c.exchange.revealed && (
                  <span className="flex items-center gap-1 text-sm text-muted-foreground">
                    <BookOpen className="size-4" aria-hidden />
                    {fromProtocol ? t('companion.fromDay') : t('companion.fromMemory')}
                  </span>
                )}
              </div>
            </div>
            {view?.status === 'open' && c.exchange.revealed && fromProtocol && (
              <Button size="patient" variant="outline" className="justify-center text-center" onClick={() => void c.hintAction('close')}>{t('hint.thanks')}</Button>
            )}
            {view?.status === 'open' && c.exchange.revealed && !fromProtocol && (
              <div className="flex flex-col gap-2">
                <Button size="patient" className="justify-center text-center" onClick={() => void c.hintAction('remembered')}>{t('hint.remembered')}</Button>
                {canMore && (
                  <Button size="patient" variant="outline" className="justify-center text-center" onClick={() => void c.hintAction('next')}>{t('hint.more')}</Button>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="flex items-center gap-3">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary" aria-hidden>
              <Mic className="size-6" />
            </span>
            <div>
              <p className="text-xl font-extrabold">{t('companion.cardIdleTitle')}</p>
              <p className="text-muted-foreground">{c.interim ? `„${c.interim}“` : t('companion.cardIdleBody')}</p>
            </div>
          </div>
        )}
        {typing ? (
          <form onSubmit={submit} className="flex flex-col gap-2">
            <label htmlFor="companion-q" className="text-lg font-bold">{t('companion.typeLabel')}</label>
            <input id="companion-q" value={question} onChange={(e) => setQuestion(e.target.value)} className="min-h-14 rounded-xl border-2 bg-background px-3 text-xl focus-visible:border-primary focus-visible:outline-none" />
            <Button type="submit" size="lg" disabled={question.trim().length < 2}>{t('companion.send')}</Button>
          </form>
        ) : (
          <button type="button" className="min-h-11 self-start text-base font-bold text-primary underline-offset-4 hover:underline" onClick={() => setTyping(true)}>
            {t('companion.type')}
          </button>
        )}
      </article>
      <p className="flex items-center justify-center gap-1.5 text-center text-sm text-muted-foreground">
        <ShieldCheck className="size-4" aria-hidden />
        {t('companion.status', { mic: c.status.mic === 'on' ? t('companion.on') : t('companion.off'), camera: c.status.camera === 'on' ? t('companion.on') : t('companion.off') })}
      </p>
    </section>
  )
}

/** "Heute bei dir": the close people the camera recognised today, the newest first. */
export function TodayWithYou({ base, urls }: { base: string; urls: Record<string, string> }) {
  const { t } = useTranslation('patient')
  const c = useCompanionCtx()
  const [now] = useState(() => Date.now())
  if (!c?.enabled) return null
  const latest = new Map<string, string>()
  for (const s of c.sightings) latest.set(s.personId, s.at)
  const list = [...latest].sort((a, b) => b[1].localeCompare(a[1])).slice(0, 4)
  if (!list.length) return null
  return (
    <section className="flex flex-col gap-3" data-testid="today-with-you">
      <h2 className="flex items-center gap-2 text-2xl font-extrabold">
        <Sun className="size-7 text-primary" aria-hidden />
        {t('companion.todayWithYou')}
      </h2>
      {list.map(([personId, at], i) => {
        const p = c.people.find((x) => x.id === personId)
        if (!p) return null
        const first = p.name.split(' ')[0]
        const recent = Math.max(now, Date.parse(at)) - Date.parse(at) < 30 * 60_000
        const rel = yourRelation(p.relation)
        return (
          <Link
            key={personId}
            to={`${base}/person/${personId}`}
            className={cn('flex items-center gap-4 rounded-card border bg-card p-4 shadow-sm', i === 0 && c.announced?.personId === personId && 'ring-4 ring-primary/30')}
            data-testid="recognized-person"
          >
            <Avatar name={p.name} url={p.photoUrl ?? urls[p.id]} className="size-20 text-2xl" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="self-start rounded-full bg-secondary px-2.5 py-0.5 text-sm font-bold text-primary">{t('companion.seenAt', { time: timeLabel(at) })}</span>
              <span className="text-2xl font-extrabold">{recent ? t('companion.isHere', { name: first }) : t('companion.wasHere', { name: first })}</span>
              <span className="text-lg text-muted-foreground">{rel ? `${rel} · ` : ''}{t('companion.whoIsThis')}</span>
            </span>
            <ChevronRight className="size-6 text-muted-foreground" aria-hidden />
          </Link>
        )
      })}
    </section>
  )
}
