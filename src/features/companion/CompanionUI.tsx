// PROTOTYP – nur intern: Begleitmodus screens, built to design v10 (MeMind-v10/dist, "homeLive").
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { AudioLines, BookOpen, Brain, Mic, Pause, Play, ShieldCheck, User, Volume2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DualBrain } from '@/features/voice/DualBrain'
import { Avatar } from '@/features/people/Avatar'
import { timeLabel } from '@/features/family/time'
import { isAudioUnlocked, onAudioUnlock, unlockAudio } from '@/features/hints/speech'
import { useCompanionCtx } from './context'
import { brainState, yourRelation, type Stage } from './logic'

/** The bar under the header: "Begleitmodus läuft" and pause (v10 renderStatus). */
export function CompanionBar() {
  const { t } = useTranslation('patient')
  const c = useCompanionCtx()
  const sound = useAudioUnlocked()
  if (!c?.enabled) return null
  const active = !c.paused
  return (
    <>
    <div className="companion-bar" data-testid="companion-bar">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className={`companion-brain${active ? '' : ' resting'}`} aria-hidden>
          <span />
          <Brain strokeWidth={1.85} />
        </span>
        <div className="status-text min-w-0" aria-live="polite">
          <strong>{active ? t('companion.running') : t('companion.paused')}</strong>
          <small>{active ? t('companion.sub') : t('companion.subPaused')}</small>
        </div>
      </div>
      <button type="button" className="pause-action" onClick={() => c.setPaused(!c.paused)} data-testid="companion-toggle">
        {active ? <Pause aria-hidden /> : <Play aria-hidden />}
        {active ? t('companion.pause') : t('companion.resume')}
      </button>
    </div>
    {!sound && (
      <button type="button" className="sound-unlock" onClick={unlockAudio} data-testid="sound-unlock">
        <Volume2 aria-hidden />
        {t('companion.soundOn')}
      </button>
    )}
    </>
  )
}

/** Sound is allowed after the first touch anywhere on the page (browser rule); until then a button asks for it. */
function useAudioUnlocked() {
  const [on, setOn] = useState(isAudioUnlocked)
  useEffect(() => {
    const off = onAudioUnlock(setOn)
    const touch = () => unlockAudio()
    window.addEventListener('pointerdown', touch, true)
    window.addEventListener('keydown', touch, true)
    return () => {
      off()
      window.removeEventListener('pointerdown', touch, true)
      window.removeEventListener('keydown', touch, true)
    }
  }, [])
  return on
}

/** 33 bars, heights and delays as in v10 neuralWave(). */
function NeuralWave() {
  const bars = useMemo(
    () =>
      Array.from({ length: 33 }, (_, i) => ({
        h: Math.round(5 + 31 * Math.pow(Math.sin((Math.PI * i) / 32), 1.3) * (0.36 + 0.64 * Math.abs(Math.sin(i * 1.19)))),
        d: -i * 0.071,
      })),
    [],
  )
  return (
    <div className="neural-wave" aria-hidden>
      {bars.map((b, i) => (
        <i key={i} style={{ '--h': `${b.h}px`, '--d': `${b.d}s` } as React.CSSProperties} />
      ))}
    </div>
  )
}

/** The patient home while the companion runs: no button, everything happens by itself. */
export function CompanionHero({ name }: { name: string }) {
  const { t } = useTranslation('patient')
  const c = useCompanionCtx()!
  const [typing, setTyping] = useState(false)
  const [question, setQuestion] = useState('')
  const stage: Stage = c.paused ? 'paused' : c.stage
  const [label, title, sub] = t(`companion.stage.${stage}`, { returnObjects: true }) as [string, string, string]
  const ex = c.exchange
  const view = ex?.view
  const step = view?.steps[view.steps.length - 1]
  const fromProtocol = Boolean((view as { from_protocol?: boolean } | null | undefined)?.from_protocol)
  const canMore = view && view.status === 'open' && view.level < view.max_level
  const searching = ex && !ex.revealed && (stage === 'hearing' || stage === 'thinking')
  const waiting = ex && !ex.revealed && ex.mode === 'other' && stage === 'waiting'

  function submit(e: FormEvent) {
    e.preventDefault()
    const q = question.trim()
    if (q.length < 2) return
    void c.hear(q) // typed like spoken: the same automatic decision (question, answer, "ach ja")
    setQuestion('')
    setTyping(false)
  }

  return (
    <div className="auto-hero" data-testid="companion-hero" data-stage={stage}>
      <div className="neural-live-chip" data-testid="companion-label">
        <span className="neural-live-dot" aria-hidden />
        <span>{label}</span>
      </div>
      <DualBrain state={brainState(stage)} levelsRef={c.levelsRef} />
      <NeuralWave />
      <h2 aria-live="polite">{title}</h2>
      <p>{sub}</p>

      <div className="auto-card" data-testid="companion-card" aria-live="polite" aria-atomic="true">
        <div className="auto-card-top">
          <span className="auto-card-label">
            <span className={`auto-indicator${c.paused ? ' off' : ''}`} aria-hidden />
            {!ex ? t('companion.cardActive') : stage === 'assisting' || stage === 'waiting' ? t('companion.cardAssist') : t('companion.cardAnswer')}
          </span>
          <span className="auto-demo-tag">Prototyp</span>
        </div>

        {!ex && (
          <div className="auto-message">
            <span className="auto-message-icon" aria-hidden>
              <AudioLines className="size-6" />
            </span>
            <div>
              <strong>{t('companion.cardIdleTitle')}</strong>
              <p>{c.interim ? `„${c.interim}“` : c.heard ? `„${c.heard}“` : t('companion.cardIdleBody', { name })}</p>
              {!c.interim && c.heard && <p className="auto-heard" data-testid="companion-heard">{t('companion.heardNoQuestion')}</p>}
            </div>
          </div>
        )}

        {ex && (
          <>
            <div className="auto-utterance" data-testid="companion-question" data-mode={ex.mode}>
              <Mic aria-hidden />
              <span>{ex.question}</span>
            </div>
            {searching && (
              <div className="auto-progress">
                <span className="auto-progress-track" aria-hidden>
                  <i />
                </span>
                {t('companion.thinking')}
              </div>
            )}
            {(waiting || ex.revealed || (!searching && !waiting)) && (
              <div className="auto-response">
                <span className="answer-mark" aria-hidden>
                  <Brain />
                </span>
                <p data-testid="companion-answer">
                  {waiting
                    ? t('companion.takeTime')
                    : (step?.text ?? 'Ich finde gerade nichts dazu. Frag gern später noch einmal.')}
                </p>
              </div>
            )}
            {ex.revealed && step && (
              <div className="auto-source">
                <BookOpen aria-hidden />
                {view && view.max_level > 1 ? (
                  <span data-testid="companion-hint-level">{t('companion.hintOf', { level: view.level, max: view.max_level })}</span>
                ) : (
                  <span>{(view as { from_people?: boolean } | null | undefined)?.from_people ? t('companion.fromPeople') : fromProtocol ? t('companion.fromDay') : t('companion.fromMemory')}</span>
                )}
              </div>
            )}
            {view?.status === 'open' && ex.revealed && (
              <div className="auto-actions">
                {fromProtocol ? (
                  <button type="button" className="auto-action" onClick={() => void c.hintAction('close')}>{t('hint.thanks')}</button>
                ) : (
                  <>
                    <button type="button" className="auto-action primary" onClick={() => void c.hintAction('remembered')}>{t('hint.remembered')}</button>
                    {canMore && (
                      <button type="button" className="auto-action" onClick={() => void c.hintAction('next')}>{t('hint.more')}</button>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}

        {typing && (
          <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
            <label htmlFor="companion-q" className="text-base font-bold">{t('companion.typeLabel')}</label>
            <input id="companion-q" value={question} onChange={(e) => setQuestion(e.target.value)} className="min-h-14 rounded-xl border-2 bg-background px-3 text-xl focus-visible:border-primary focus-visible:outline-none" />
            <Button type="submit" size="lg" disabled={question.trim().length < 2}>{t('companion.send')}</Button>
          </form>
        )}
      </div>

      <div className="auto-private">
        <ShieldCheck aria-hidden />
        <span>{t('companion.status', { mic: c.status.mic === 'on' ? t('companion.on') : t('companion.off'), camera: c.status.camera === 'on' ? t('companion.on') : t('companion.off') })} · {t('companion.listening', { state: c.status.speech === 'on' ? t('companion.on') : c.status.speech === 'denied' ? t('companion.blocked') : c.status.speech === 'unsupported' ? t('companion.unsupported') : t('companion.off') })}</span>
        {!typing && (
          <>
            <span aria-hidden>·</span>
            <button type="button" className="font-bold text-primary underline-offset-2 hover:underline" onClick={() => setTyping(true)}>
              {t('companion.type')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

/** "Heute bei dir": the close people the camera recognised today (v10 visit-card). */
export function TodayWithYou({ base, urls }: { base: string; urls: Record<string, string> }) {
  const { t } = useTranslation('patient')
  const c = useCompanionCtx()
  const [now] = useState(() => Date.now())
  if (!c?.enabled) return null
  const latest = new Map<string, string>()
  for (const s of c.sightings) latest.set(s.personId, s.at)
  const list = [...latest].sort((a, b) => b[1].localeCompare(a[1])).slice(0, 4)
  return (
    <section data-testid="today-with-you">
      <div className="mt-6 mb-3 flex items-center justify-between">
        <h2 className="text-[19px] font-extrabold">{t('companion.todayWithYou')}</h2>
      </div>
      {list.length === 0 ? (
        <div className="visit-card text-muted-foreground">{t('companion.nobodyYet')}</div>
      ) : (
        <div className="flex flex-col gap-3">
          {list.map(([personId, at]) => {
            const p = c.people.find((x) => x.id === personId)
            if (!p) return null
            const first = p.name.split(' ')[0]
            const recent = Math.max(now, Date.parse(at)) - Date.parse(at) < 30 * 60_000
            const rel = yourRelation(p.relation)
            return (
              <Link key={personId} to={`${base}/person/${personId}`} className="visit-card" data-testid="recognized-person">
                <Avatar name={p.name} url={p.photoUrl ?? urls[p.id]} className="size-[68px] text-xl" />
                <span className="flex min-w-0 grow flex-col gap-1">
                  <span className="chip-v10 self-start">{t('companion.seenAt', { time: timeLabel(at) })}</span>
                  <h3>{recent ? t('companion.isHere', { name: first }) : t('companion.wasHere', { name: first })}</h3>
                  <span className="caption">{rel ? `${rel} · ` : ''}{t('companion.whoIsThis')}</span>
                </span>
                <User className="size-6 shrink-0 text-primary" aria-hidden />
              </Link>
            )
          })}
        </div>
      )}
    </section>
  )
}
