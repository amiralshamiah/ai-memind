import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Volume2 } from 'lucide-react'
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Brain, CalendarHeart, Home as HomeIcon, Mic, MoonStar, Pill, Sun, Users, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { useCircle } from '@/features/circles/circleContext'
import { UnlockSheet } from './UnlockSheet'
import { clearPatientLock, setPatientLock } from './patientLock'
import { areaPath } from '@/features/circles/routing'
import { dayPart, formatPatientDate } from './greeting'
import { DualBrain } from '@/features/voice/DualBrain'
import { supabase } from '@/lib/supabase'
import { Avatar } from '@/features/people/Avatar'
import { usePhotoUrls } from '@/features/people/photo'
import { callFunction } from '@/lib/functions'
import { HintLadder } from '@/features/hints/HintLadder'
import { useDoses } from '@/features/family/useDoses'
import { dayLabel, relativeDay, timeLabel } from '@/features/family/time'
import type { HintView } from '@/features/hints/types'
import { speak } from '@/features/hints/speech'
import { allowedPatientPage, stageView, todaySentence } from './stage'
import { useCompanion, type CompanionPerson } from '@/features/companion/useCompanion'
import { CompanionContext, useCompanionCtx } from '@/features/companion/context'
import { CompanionBar, CompanionHero, TodayWithYou } from '@/features/companion/CompanionUI'
import { useLocation } from 'react-router'

/**
 * Patient mode shell (§11): base font 20px, tap targets ≥ 56px, max 3 actions per screen,
 * bottom tab bar Heute · Erinnern · Abend, no settings, no red, no countdowns.
 */
export function PatientLayout() {
  const { t } = useTranslation('patient')
  const circle = useCircle()
  const { circle_id } = circle
  const navigate = useNavigate()
  const location = useLocation()
  const [unlocking, setUnlocking] = useState(false)
  const view = stageView(circle.disease_stage)
  // Reloading or opening any other page keeps the device in patient mode.
  useEffect(() => {
    setPatientLock(circle_id)
  }, [circle_id])
  const base = areaPath(circle_id, 'patient')
  const page = location.pathname.startsWith(`${base}/remember`) ? 'remember' : location.pathname.startsWith(`${base}/evening`) ? 'evening'
    : location.pathname.startsWith(`${base}/person`) ? 'person' : 'today'
  // pages the chosen view does not offer lead back to "Heute"
  useEffect(() => {
    if (!allowedPatientPage(view, page)) navigate(base, { replace: true })
  }, [view, page, base, navigate])
  // PROTOTYP Begleitmodus: runs while "Heute" is open and the family switched it on
  const [ambient, setAmbient] = useState({ enabled: false, photoSeconds: 60, hesitationSeconds: 4, hintEverySeconds: 8 })
  const [people, setPeople] = useState<CompanionPerson[]>([])
  const [photoPaths, setPhotoPaths] = useState<string[]>([])
  const photoUrls = usePhotoUrls(photoPaths)
  useEffect(() => {
    void supabase.from('patient_settings').select('ambient_enabled, ambient_photo_seconds, ambient_hesitation_seconds, hint_wait_seconds').eq('circle_id', circle_id).maybeSingle().then(({ data }) => {
      if (data)
        setAmbient({
          enabled: Boolean(data.ambient_enabled),
          photoSeconds: data.ambient_photo_seconds ?? 60,
          hesitationSeconds: data.ambient_hesitation_seconds ?? 4,
          hintEverySeconds: data.hint_wait_seconds ?? 8,
        })
    })
    void supabase.rpc('patient_people', { p_circle_id: circle_id }).then(({ data }) => {
      const list = ((data ?? []) as { id: string; name: string; relation: string | null; life_status: string; photo_path: string | null }[]).filter((p) => p.life_status === 'living')
      setPeople(list.map((p) => ({ id: p.id, name: p.name, relation: p.relation })))
      setPhotoPaths(list.map((p) => p.photo_path).filter(Boolean) as string[])
      pathsById.current = Object.fromEntries(list.map((p) => [p.id, p.photo_path]))
    })
  }, [circle_id])
  const pathsById = useRef<Record<string, string | null>>({})
  const companionPeople = people.map((p) => ({ ...p, photoUrl: pathsById.current[p.id] ? photoUrls[pathsById.current[p.id]!] : undefined }))
  const patientNames = useMemo(() => [...new Set([circle.nickname, circle.subject_name.split(' ')[0]].filter(Boolean) as string[])], [circle.nickname, circle.subject_name])
  const companion = useCompanion({
    circleId: circle_id,
    enabled: ambient.enabled && page === 'today',
    photoSeconds: ambient.photoSeconds,
    people: companionPeople,
    hesitationSeconds: ambient.hesitationSeconds,
    hintEverySeconds: ambient.hintEverySeconds,
    patientNames,
  })

  const tabs = [
    { to: base, label: t('tabs.today'), icon: HomeIcon, end: true },
    { to: `${base}/remember`, label: t('tabs.remember'), icon: Brain, end: false },
    { to: `${base}/evening`, label: t('tabs.evening'), icon: MoonStar, end: false },
  ]
  return (
    <CompanionContext.Provider value={{ ...companion, enabled: ambient.enabled && page === 'today', ambientOn: ambient.enabled, people: companionPeople }}>
    <div className={cn('patient-mode flex min-h-dvh flex-col', view.sizeClass)} data-testid="area-patient" data-stage={circle.disease_stage ?? 'well'}>
      {/* Leaving patient mode needs the PIN (§9.3). */}
      <header className="flex h-[70px] shrink-0 items-center justify-between border-b border-[var(--line)] bg-background px-5">
        <span className="flex items-center gap-2.5 text-[27px] leading-none font-extrabold tracking-[-1.2px]" aria-label="Memind">
          <span className="grid size-[34px] place-items-center rounded-[11px] bg-primary text-primary-foreground" aria-hidden>
            <Brain className="size-6" />
          </span>
          <span>
            Me<b className="text-primary">mind</b>
          </span>
        </span>
        <button
          type="button"
          onClick={() => setUnlocking(true)}
          aria-label={t('exit')}
          className="flex size-14 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"
        >
          <X className="size-6" aria-hidden />
        </button>
      </header>
      <CompanionBar />
      {unlocking && (
        <UnlockSheet
          circleId={circle_id}
          onCancel={() => setUnlocking(false)}
          onUnlocked={() => {
            clearPatientLock()
            navigate(areaPath(circle_id, 'subject'), { replace: true })
          }}
        />
      )}
      <main className={cn('mx-auto flex w-full max-w-lg flex-1 flex-col gap-6 px-4', view.tabs ? 'pb-32' : 'pb-10')}>
        {!view.tabs && page !== 'today' && (
          <Link to={base} className="inline-flex min-h-14 items-center gap-2 self-start text-xl font-extrabold text-primary">
            <Sun className="size-7" aria-hidden />
            {t('tabs.today')}
          </Link>
        )}
        <Outlet />
      </main>
      {view.tabs && (
      <nav
        aria-label={t('tabs.today')}
        className="fixed inset-x-0 bottom-0 grid grid-cols-3 gap-[5px] border-t border-[var(--line)] bg-card px-3 pt-2 pb-[calc(11px+env(safe-area-inset-bottom))]"
      >
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              cn(
                'flex min-h-[62px] flex-col items-center justify-center gap-[5px] rounded-[15px] px-0.5 py-1.5 text-sm font-extrabold whitespace-nowrap',
                isActive ? 'bg-secondary text-primary' : 'text-[var(--muted)]',
              )
            }
          >
            <tab.icon className="size-[23px]" aria-hidden />
            {tab.label}
          </NavLink>
        ))}
      </nav>
      )}
    </div>
    </CompanionContext.Provider>
  )
}

export function PatientToday() {
  const { t } = useTranslation('patient')
  const circle = useCircle()
  const navigate = useNavigate()
  const [now] = useState(() => new Date())
  const name = circle.nickname ?? circle.subject_name.split(' ')[0] ?? circle.subject_name
  const view = stageView(circle.disease_stage)
  const [visitText, setVisitText] = useState<string | null>(null)
  const greeting = t(`greeting.${dayPart(now)}`, { name })
  const sentence = todaySentence(greeting, formatPatientDate(now), visitText)
  // audio first (§11 "advanced"): the screen reads itself once it is ready
  const spoken = useRef(false)
  useEffect(() => {
    if (!view.autoRead || spoken.current || visitText === null) return
    spoken.current = true
    speak(sentence)
  }, [view.autoRead, visitText, sentence])
  const companion = useCompanionCtx()
  if (companion?.enabled) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col">
          <div className="v10-title">
            <p className="eyebrow">{formatPatientDate(now)}</p>
            <h1>{t('companion.hello', { name })}</h1>
            <p className="sub">{t('companion.welcome')}</p>
          </div>
          <CompanionHero name={name} />
          <TodayWithYou base={areaPath(circle.circle_id, 'patient')} urls={{}} />
        </div>
        {view.visit && <NextVisit onText={setVisitText} />}
        {view.medication && <DueMedication />}
        <p className="text-center text-sm text-muted-foreground">{t('companion.prototype')}</p>
      </div>
    )
  }
  return (
    <>
      <header className="flex flex-col gap-1">
        <p className="text-xl font-semibold capitalize text-muted-foreground">{formatPatientDate(now)}</p>
        <h1 className="text-4xl font-extrabold leading-tight">{greeting}</h1>
      </header>

      {view.ask && (
        <Button size="patient" className="min-h-28" onClick={() => navigate(`${areaPath(circle.circle_id, 'patient')}/remember`, { state: { autoStart: true } })}>
          <Mic aria-hidden />
          {t('helpMeRemember')}
        </Button>
      )}
      {view.autoRead && (
        <Button size="patient" className="min-h-28 justify-center" onClick={() => speak(sentence)} data-testid="read-today">
          <Volume2 aria-hidden />
          {t('readToday')}
        </Button>
      )}

      {view.visit && <NextVisit onText={setVisitText} />}
      {view.medication && <DueMedication />}
      {view.faces && <FacesGrid />}
    </>
  )
}

type Phase = { kind: 'ask' } | { kind: 'thinking' } | { kind: 'ladder'; view: HintView } | { kind: 'message'; text: string }

function useHintFlow() {
  const { t } = useTranslation('patient')
  const [phase, setPhase] = useState<Phase>({ kind: 'ask' })
  const show = (view: HintView) => {
    if (view.status === 'open') setPhase({ kind: 'ladder', view })
    else setPhase({ kind: 'message', text: view.steps[0]?.text ?? '' })
  }
  const done = (view: HintView) =>
    setPhase({ kind: 'message', text: view.outcome === 'self_recall' ? t('hint.doneSelf') : t('hint.doneAnswer') })
  const fail = () => setPhase({ kind: 'message', text: 'Ich finde gerade nichts dazu. Frag gern später noch einmal.' })
  return { phase, setPhase, show, done, fail }
}

export function PatientRemember() {
  const { t } = useTranslation('patient')
  const { circle_id } = useCircle()
  const companion = useCompanionCtx()
  const [typeInstead, setTypeInstead] = useState(false)
  const [question, setQuestion] = useState('')
  const flow = useHintFlow()

  async function ask(e: FormEvent) {
    e.preventDefault()
    if (question.trim().length < 2) return
    flow.setPhase({ kind: 'thinking' })
    try {
      flow.show(await callFunction<HintView>('hints', { action: 'ask', circle_id, question: question.trim() }))
    } catch {
      flow.fail() // calm fixed text on any failure (§8.1)
    }
  }

  const p = flow.phase
  if (companion?.ambientOn && !typeInstead) {
    return (
      <section className="flex flex-1 flex-col gap-4 pt-2" data-testid="remember-history">
        <div>
          <p className="mb-1.5 text-xs font-extrabold tracking-[0.12em] text-primary uppercase">{t('companion.rememberKicker')}</p>
          <h1 className="text-[36px] leading-tight font-extrabold tracking-[-1.2px]">{t('companion.rememberTitle')}</h1>
          <p className="text-xl text-[var(--muted)]">{t('companion.rememberSub')}</p>
        </div>
        {companion.history.length === 0 ? (
          <div className="visit-card text-[var(--muted)]">{t('companion.rememberEmpty')}</div>
        ) : (
          companion.history.map((h) => (
            <article key={h.at} className="flex flex-col gap-3 rounded-[24px] border border-[var(--line)] bg-card p-4">
              <div className="flex items-center gap-3">
                <span className="grid size-[42px] shrink-0 place-items-center rounded-[14px] bg-secondary text-primary" aria-hidden>
                  {h.kind === 'person' ? <Users className="size-[22px]" /> : <Brain className="size-[22px]" />}
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="chip-v10 self-start">{t('companion.automatic')} · {timeLabel(new Date(h.at).toISOString())} Uhr</span>
                  <h3 className="text-[19px] font-extrabold">{h.question}</h3>
                </div>
              </div>
              <p className="text-lg leading-snug">{h.answer}</p>
            </article>
          ))
        )}
        <button type="button" className="min-h-11 self-start font-bold text-primary underline-offset-4 hover:underline" onClick={() => setTypeInstead(true)}>
          {t('companion.type')}
        </button>
      </section>
    )
  }
  return (
    <section className="flex flex-1 flex-col gap-5 pt-2">
      <h1 className="text-4xl font-extrabold">{t('remember.title')}</h1>
      {(p.kind === 'ask' || p.kind === 'thinking') && (
        <>
          <DualBrain state={p.kind === 'thinking' ? 'thinking' : 'idle'} className="-mx-3 w-[calc(100%+1.5rem)] max-w-none" />
          {p.kind === 'thinking' ? (
            <p role="status" className="text-center text-2xl font-semibold">{t('remember.thinking')}</p>
          ) : (
            <form onSubmit={ask} className="flex flex-col gap-4">
              <label htmlFor="patient-question" className="text-2xl font-extrabold">{t('remember.questionLabel')}</label>
              <textarea
                id="patient-question"
                value={question}
                rows={2}
                maxLength={300}
                placeholder={t('remember.questionPlaceholder')}
                onChange={(e) => setQuestion(e.target.value)}
                className="min-h-28 w-full rounded-card border-2 bg-card p-4 text-2xl focus-visible:border-primary focus-visible:outline-none"
              />
              <Button type="submit" size="patient" className="justify-center text-center" disabled={question.trim().length < 2}>
                {t('remember.ask')}
              </Button>
              <p className="text-base text-muted-foreground">{t('remember.voiceSoon')}</p>
            </form>
          )}
        </>
      )}
      {p.kind === 'ladder' && <HintLadder initial={p.view} onDone={flow.done} />}
      {p.kind === 'message' && (
        <div className="flex flex-col gap-6 pt-4">
          <p className="text-[2rem] font-extrabold leading-tight" role="status" data-testid="hint-message">{p.text}</p>
          <Button size="patient" className="justify-center text-center" onClick={() => (setQuestion(''), flow.setPhase({ kind: 'ask' }))}>
            {t('hint.newQuestion')}
          </Button>
        </div>
      )}
      <p className="text-base text-muted-foreground">{t('remember.privacy')}</p>
    </section>
  )
}

export function PatientPersonCard() {
  const { t } = useTranslation('patient')
  const { circle_id } = useCircle()
  const { personId } = useParams()
  const navigate = useNavigate()
  const flow = useHintFlow()
  const [person, setPerson] = useState<PatientPerson | null>(null)
  const urls = usePhotoUrls([person?.photo_path])
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    void supabase.rpc('patient_people', { p_circle_id: circle_id }).then(async ({ data }) => {
      const p = ((data ?? []) as PatientPerson[]).find((x) => x.id === personId) ?? null
      setPerson(p)
      if (!p) return flow.fail()
      try {
        flow.show(await callFunction<HintView>('hints', { action: 'person', circle_id, person_id: p.id }))
      } catch {
        flow.fail()
      }
    })
  }, [circle_id, personId, flow])

  const p = flow.phase
  const photo = person?.photo_path ? urls[person.photo_path] : undefined
  return (
    <section className="flex flex-1 flex-col gap-5 pt-2">
      <h1 className="text-4xl font-extrabold">{t('hint.whoIsThis')}</h1>
      {p.kind === 'ladder' && (photo || !person?.photo_path) && <HintLadder initial={p.view} photoUrl={photo} onDone={flow.done} />}
      {p.kind === 'message' && <p className="text-[2rem] font-extrabold leading-tight" role="status">{p.text}</p>}
      {p.kind === 'message' && (
        <Button size="patient" variant="outline" className="justify-center text-center" onClick={() => navigate(areaPath(circle_id, 'patient'))}>
          {t('hint.back')}
        </Button>
      )}
    </section>
  )
}

export function PatientEvening() {
  const { t } = useTranslation('patient')
  const { circle_id } = useCircle()
  const [phase, setPhase] = useState<'intro' | 'loading' | 'ladder' | 'done' | 'between'>('intro')
  const [view, setView] = useState<HintView | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  async function nextItem() {
    setPhase('loading')
    try {
      const res = await callFunction<HintView | { done: true }>('hints', { action: 'evening', circle_id })
      if ('done' in res) return setPhase('done')
      setView(res)
      setPhase('ladder')
    } catch {
      setPhase('done')
    }
  }

  return (
    <section className="flex flex-col gap-5 pt-2">
      <h1 className="text-4xl font-extrabold">{t('evening.title')}</h1>
      {phase === 'intro' && (
        <>
          <p className="text-2xl">{t('evening.intro')}</p>
          <Button size="patient" className="justify-center text-center" onClick={() => void nextItem()}>{t('evening.start')}</Button>
        </>
      )}
      {phase === 'loading' && <DualBrain state="thinking" className="-mx-3 w-[calc(100%+1.5rem)] max-w-none" />}
      {phase === 'ladder' && view && <p className="text-2xl font-semibold">{t('evening.prompt')}</p>}
      {phase === 'ladder' && view && (
        <HintLadder
          key={view.request_id}
          initial={view}
          onDone={(v) => {
            setMessage(v.outcome === 'self_recall' ? t('hint.doneSelf') : t('hint.doneAnswer'))
            setPhase('between')
          }}
        />
      )}
      {phase === 'between' && (
        <>
          <p className="text-[2rem] font-extrabold leading-tight" role="status">{message}</p>
          <Button size="patient" className="justify-center text-center" onClick={() => void nextItem()}>{t('evening.next')}</Button>
        </>
      )}
      {phase === 'done' && <p className="text-2xl" role="status" data-testid="evening-done">{t('evening.done')}</p>}
    </section>
  )
}

interface PatientPerson {
  id: string
  name: string
  relation: string | null
  life_status: 'living' | 'deceased'
  photo_path: string | null
}

/** Faces of living people who agreed (§11 patient home). Only via patient_people(): never pending or declined. */
function FacesGrid() {
  const { t } = useTranslation('patient')
  const { circle_id } = useCircle()
  const [people, setPeople] = useState<PatientPerson[]>([])
  const urls = usePhotoUrls(people.map((p) => p.photo_path))

  useEffect(() => {
    void supabase.rpc('patient_people', { p_circle_id: circle_id }).then(({ data }) => {
      // no lists longer than 6 in patient mode (§11)
      setPeople(((data ?? []) as PatientPerson[]).filter((p) => p.life_status === 'living').slice(0, 6))
    })
  }, [circle_id])

  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-2xl font-extrabold">
        <Users className="size-7 text-primary" aria-hidden />
        {t('faces')}
      </h2>
      {people.length === 0 ? (
        <p className="text-muted-foreground">{t('noFaces')}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3" data-testid="faces-grid">
          {people.map((p) => (
            <li key={p.id}>
              {/* the face is the question "Wer ist das?"; the name is not shown before the ladder (§7.3) */}
              <Link
                to={`${areaPath(circle_id, 'patient')}/person/${p.id}`}
                aria-label={t('hint.whoIsThis')}
                className="flex min-h-14 flex-col items-center gap-2 rounded-card p-2 text-center hover:bg-secondary"
              >
                <Avatar name={p.name} url={p.photo_path ? urls[p.photo_path] : undefined} className="size-28 text-3xl" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

interface Visit {
  id: string
  title: string
  starts_at: string
  person_name: string | null
  person_relation: string | null
  photo_path: string | null
}

/** Next visit card with photo (§11, §12 phase 6). */
function NextVisit({ onText }: { onText?: (text: string) => void }) {
  const { t } = useTranslation('patient')
  const { circle_id } = useCircle()
  const [visit, setVisit] = useState<Visit | null | undefined>(undefined)
  const [prepared, setPrepared] = useState<{ person_id: string; appointment_id: string }[]>([])
  const urls = usePhotoUrls([visit?.photo_path])
  useEffect(() => {
    void Promise.all([supabase.rpc('next_visit', { p_circle_id: circle_id }), supabase.rpc('prepared_today', { p_circle_id: circle_id })]).then(([v, p]) => {
      setVisit(((v.data ?? []) as Visit[])[0] ?? null)
      setPrepared((p.data ?? []) as { person_id: string; appointment_id: string }[])
    })
  }, [circle_id])
  const rel = visit ? relativeDay(visit.starts_at) : null
  const day = rel === 'today' ? t('today_word') : rel === 'tomorrow' ? t('tomorrow_word') : visit ? dayLabel(visit.starts_at) : ''
  useEffect(() => {
    if (visit === undefined || !onText) return
    onText(visit ? `${t('visitAt', { day, time: timeLabel(visit.starts_at) })}${visit.person_name ? ` ${visit.person_name.split(' ')[0]}.` : '.'}` : '')
  }, [visit, day, onText, t])
  if (visit === undefined) return null
  // the night prepared today's visitor (§7.6): one tap to their person card
  const preparedPerson = visit && prepared.find((p) => p.appointment_id === visit.id)?.person_id
  return (
    <section className="flex flex-col gap-3 rounded-card bg-card p-6 shadow-sm" data-testid="next-visit">
      <h2 className="flex items-center gap-2 text-2xl font-extrabold">
        <CalendarHeart className="size-7 text-primary" aria-hidden />
        {t('nextVisit')}
      </h2>
      {visit ? (
        <div className="flex items-center gap-4">
          {visit.person_name && <Avatar name={visit.person_name} url={visit.photo_path ? urls[visit.photo_path] : undefined} className="size-24 text-2xl" />}
          <div className="flex flex-col">
            <span className="text-2xl font-extrabold">{t('visitAt', { day, time: timeLabel(visit.starts_at) })}</span>
            {visit.person_name && (
              <span className="text-xl">
                {visit.person_relation ? t('visitWho', { name: visit.person_name.split(' ')[0], relation: visit.person_relation }) : visit.person_name.split(' ')[0]}
              </span>
            )}
            <span className="text-lg text-muted-foreground">{visit.title}</span>
          </div>
        </div>
      ) : null}
      {visit && preparedPerson ? (
        <Button asChild size="patient" variant="outline" className="justify-center text-center">
          <Link to={`${areaPath(circle_id, 'patient')}/person/${preparedPerson}`} data-testid="prepared-visitor">{t('hint.whoIsThis')}</Link>
        </Button>
      ) : visit ? null : (
        <p className="text-muted-foreground">{t('noVisit')}</p>
      )}
    </section>
  )
}

/** The next dose that is due (or was missed) today, with one button (§12 phase 6). Calm, no red. */
function DueMedication() {
  const { t } = useTranslation('patient')
  const { circle_id } = useCircle()
  const { doses, confirm } = useDoses(circle_id)
  const [thanks, setThanks] = useState(false)
  const next = doses.find((d) => d.state === 'due' || d.state === 'missed')
  if (!next && !thanks) return null
  return (
    <section className="flex flex-col gap-3 rounded-card bg-card p-6 shadow-sm" data-testid="due-medication">
      <h2 className="flex items-center gap-2 text-2xl font-extrabold">
        <Pill className="size-7 text-primary" aria-hidden />
        {t('medTitle')}
      </h2>
      {next ? (
        <>
          <p className="text-xl">
            {timeLabel(next.due_at)} · {next.dose ? t('medDue', { name: next.name, dose: next.dose }) : next.name}
          </p>
          <Button size="patient" variant="outline" className="justify-center text-center" onClick={() => void confirm(next.event_id).then(() => setThanks(true))}>
            {t('medTaken')}
          </Button>
        </>
      ) : (
        <p className="text-xl" role="status">{t('medThanks')}</p>
      )}
    </section>
  )
}
