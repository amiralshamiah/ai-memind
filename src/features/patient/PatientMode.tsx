import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { CalendarHeart, Mic, Moon, Sun, Users, X } from 'lucide-react'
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
import { useMicLevels } from '@/features/voice/useMicLevels'

/**
 * Patient mode shell (§11): base font 20px, tap targets ≥ 56px, max 3 actions per screen,
 * bottom tab bar Heute · Erinnern · Abend, no settings, no red, no countdowns.
 */
export function PatientLayout() {
  const { t } = useTranslation('patient')
  const { circle_id } = useCircle()
  const navigate = useNavigate()
  const [unlocking, setUnlocking] = useState(false)
  // Reloading or opening any other page keeps the device in patient mode.
  useEffect(() => {
    setPatientLock(circle_id)
  }, [circle_id])
  const base = areaPath(circle_id, 'patient')
  const tabs = [
    { to: base, label: t('tabs.today'), icon: Sun, end: true },
    { to: `${base}/remember`, label: t('tabs.remember'), icon: Mic, end: false },
    { to: `${base}/evening`, label: t('tabs.evening'), icon: Moon, end: false },
  ]
  return (
    <div className="patient-mode flex min-h-dvh flex-col" data-testid="area-patient">
      {/* Leaving patient mode needs the PIN (§9.3). */}
      <div className="flex justify-end px-4 pt-3">
        <button
          type="button"
          onClick={() => setUnlocking(true)}
          aria-label={t('exit')}
          className="flex size-14 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"
        >
          <X className="size-6" aria-hidden />
        </button>
      </div>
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
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-6 px-4 pb-32">
        <Outlet />
      </main>
      <nav
        aria-label={t('tabs.today')}
        className="fixed inset-x-0 bottom-0 grid grid-cols-3 border-t bg-card pb-[env(safe-area-inset-bottom)]"
      >
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              cn(
                'flex min-h-20 flex-col items-center justify-center gap-1 text-lg font-extrabold',
                isActive ? 'text-primary' : 'text-muted-foreground',
              )
            }
          >
            <tab.icon className="size-8" aria-hidden />
            {tab.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

export function PatientToday() {
  const { t } = useTranslation('patient')
  const circle = useCircle()
  const navigate = useNavigate()
  const now = new Date()
  const name = circle.nickname ?? circle.subject_name.split(' ')[0] ?? circle.subject_name
  return (
    <>
      <header className="flex flex-col gap-1">
        <p className="text-xl font-semibold capitalize text-muted-foreground">{formatPatientDate(now)}</p>
        <h1 className="text-4xl font-extrabold leading-tight">{t(`greeting.${dayPart(now)}`, { name })}</h1>
      </header>

      <Button size="patient" className="min-h-28" onClick={() => navigate(`${areaPath(circle.circle_id, 'patient')}/remember`, { state: { autoStart: true } })}>
        <Mic aria-hidden />
        {t('helpMeRemember')}
      </Button>

      <section className="flex flex-col gap-3 rounded-card bg-card p-6 shadow-sm">
        <h2 className="flex items-center gap-2 text-2xl font-extrabold">
          <CalendarHeart className="size-7 text-primary" aria-hidden />
          {t('nextVisit')}
        </h2>
        <p className="text-muted-foreground">{t('noVisit')}</p>
      </section>

      <FacesGrid />
    </>
  )
}

export function PatientRemember() {
  const { t } = useTranslation('patient')
  const location = useLocation()
  const { status, levelsRef, start, stop } = useMicLevels()
  const [finished, setFinished] = useState(false)
  const autoStarted = useRef(false)

  // Coming from "Hilf mir, mich zu erinnern": start listening right away (the tap counts as consent to listen).
  useEffect(() => {
    if (autoStarted.current) return
    autoStarted.current = true
    if ((location.state as { autoStart?: boolean } | null)?.autoStart) void start()
  }, [location.state, start])

  const listening = status === 'listening'
  const message = listening
    ? t('remember.listening')
    : status === 'requesting'
      ? t('remember.requesting')
      : status === 'denied' || status === 'unsupported' || status === 'error'
        ? t(`remember.${status}`)
        : finished
          ? t('remember.done')
          : t('remember.body')

  return (
    <section className="flex flex-1 flex-col items-center gap-6 pt-2 text-center">
      <h1 className="self-start text-4xl font-extrabold">{t('remember.title')}</h1>
      <DualBrain state={listening ? 'listening' : 'idle'} levelsRef={levelsRef} className="-mx-3 my-4 w-[calc(100%+1.5rem)] max-w-none" />
      <p role="status" aria-live="polite" className="min-h-[3.5rem] text-2xl font-semibold leading-snug">
        {message}
      </p>
      {status !== 'unsupported' && (
        <Button
          size="patient"
          variant={listening ? 'outline' : 'default'}
          className="justify-center text-center"
          disabled={status === 'requesting'}
          onClick={() => {
            if (listening) {
              stop()
              setFinished(true)
            } else {
              setFinished(false)
              void start()
            }
          }}
        >
          {listening ? t('remember.stop') : t('remember.start')}
        </Button>
      )}
      <p className="text-base text-muted-foreground">{t('remember.privacy')}</p>
    </section>
  )
}

export function PatientEvening() {
  const { t } = useTranslation('patient')
  return (
    <section className="flex flex-col gap-4 pt-6">
      <h1 className="text-4xl font-extrabold">{t('evening.title')}</h1>
      <p>{t('evening.body')}</p>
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
            <li key={p.id} className="flex flex-col items-center gap-2 text-center">
              <Avatar name={p.name} url={p.photo_path ? urls[p.photo_path] : undefined} className="size-28 text-3xl" />
              <span className="text-xl font-extrabold leading-tight">{p.name.split(' ')[0]}</span>
              {p.relation && <span className="text-base text-muted-foreground">{p.relation}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
