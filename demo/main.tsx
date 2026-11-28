import { StrictMode, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useTranslation } from 'react-i18next'
import '@/i18n'
import './demo.css'
import { Button } from '@/components/ui/button'
import { DualBrain } from '@/features/voice/DualBrain'
import { SILENT, type AudioLevels } from '@/features/voice/audioLevels'

/*
 * Standalone demo of the patient "Erinnern" screen for the claude.ai test page.
 * A published page has no raw microphone access, so the brains are driven by
 * dictation (each recognised word pushes a burst) or by a simulated demo voice.
 */

interface Dictation {
  start: () => Promise<void>
  stop: () => Promise<void>
  onPartial: (h: (e: { text: string }) => void) => () => void
  onFinal: (h: (e: { text: string }) => void) => () => void
  onState: (h: (e: { state: string; reason?: string }) => void) => () => void
}
declare global {
  interface Window {
    claude?: { use: (name: string) => Promise<unknown> }
  }
}

type Mode = 'idle' | 'dictation' | 'demo'

function useVoiceDriver() {
  const levelsRef = useRef<AudioLevels>({ ...SILENT })
  const energy = useRef(0)

  // Turn bursts of energy into smooth, voice-like levels.
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      energy.current *= Math.exp(-dt * 3.2)
      const t = now / 1000
      const e = Math.min(1, energy.current)
      const wobble = 0.75 + 0.25 * Math.sin(t * 17) * Math.sin(t * 5.3)
      levelsRef.current = {
        level: e * wobble,
        low: e * (0.6 + 0.4 * Math.sin(t * 3.1)),
        mid: e * (0.6 + 0.4 * Math.sin(t * 4.7 + 1)),
        high: e * (0.5 + 0.5 * Math.sin(t * 7.9 + 2)),
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  const push = useCallback((amount: number) => {
    energy.current = Math.min(1.2, energy.current + amount)
  }, [])
  return { levelsRef, push }
}

function Demo() {
  const { t } = useTranslation('patient')
  const { levelsRef, push } = useVoiceDriver()
  const [dictation, setDictation] = useState<Dictation | null>(null)
  const [mode, setMode] = useState<Mode>('idle')
  const [heard, setHeard] = useState('')
  const [partial, setPartial] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const lastPartial = useRef('')
  const demoTimer = useRef<number>(0)

  useEffect(() => {
    let cancelled = false
    void window.claude?.use('dictation').then((d) => {
      if (cancelled || !d) return
      const dict = d as Dictation
      setDictation(dict)
      dict.onPartial(({ text }) => {
        const grown = Math.max(0, text.length - lastPartial.current.length)
        lastPartial.current = text
        setPartial(text)
        push(0.25 + grown * 0.06)
      })
      dict.onFinal(({ text }) => {
        lastPartial.current = ''
        setPartial('')
        setHeard((h) => (h + text).trimStart().slice(-160))
        push(0.5)
      })
      dict.onState(({ state }) => {
        if (state === 'idle') setMode((m) => (m === 'dictation' ? 'idle' : m))
      })
    })
    return () => {
      cancelled = true
    }
  }, [push])

  const startDictation = () => {
    if (!dictation) return
    setNote(null)
    setHeard('')
    setMode('dictation')
    dictation.start().catch((err: { code?: string }) => {
      setMode('idle')
      setNote(err?.code === 'not_granted' ? 'Mikrofon nicht erlaubt. Nutze die Demo-Stimme.' : 'Diktat gerade nicht verfügbar. Nutze die Demo-Stimme.')
    })
  }

  const startDemo = () => {
    setNote(null)
    setMode('demo')
    // Syllable-like bursts for about seven seconds
    let n = 0
    const step = () => {
      n++
      push(0.25 + Math.random() * 0.55)
      if (n < 26) demoTimer.current = window.setTimeout(step, 140 + Math.random() * 260)
      else setMode('idle')
    }
    step()
  }

  const stop = () => {
    window.clearTimeout(demoTimer.current)
    if (mode === 'dictation') void dictation?.stop()
    setMode('idle')
  }

  const listening = mode !== 'idle'
  return (
    <div className="patient-mode mx-auto flex min-h-dvh max-w-lg flex-col gap-5 pb-10" style={{ paddingLeft: 'max(16px, env(safe-area-inset-left, 0px))', paddingRight: 'max(16px, env(safe-area-inset-right, 0px))', paddingTop: '1.5rem' }}>
      <h1 className="text-4xl font-extrabold">{t('remember.title')}</h1>
      <DualBrain state={listening ? 'listening' : 'idle'} levelsRef={levelsRef} className="-mx-3 w-[calc(100%+1.5rem)] max-w-none" />
      <p role="status" aria-live="polite" className="min-h-[3.5rem] text-center text-2xl font-semibold leading-snug">
        {listening ? t('remember.listening') : t('remember.body')}
      </p>
      {(heard || partial) && (
        <p className="rounded-card bg-card p-4 text-center text-lg">
          {heard} <span className="text-muted-foreground">{partial}</span>
        </p>
      )}
      {listening ? (
        <Button size="patient" variant="outline" className="justify-center text-center" onClick={stop}>
          {t('remember.stop')}
        </Button>
      ) : (
        <>
          {dictation && (
            <Button size="patient" className="justify-center text-center" onClick={startDictation}>
              {t('remember.start')}
            </Button>
          )}
          <Button size="patient" variant={dictation ? 'outline' : 'default'} className="justify-center text-center" onClick={startDemo}>
            Demo-Stimme
          </Button>
        </>
      )}
      {note && <p className="text-center text-base text-warning">{note}</p>}
      <div dir="rtl" lang="ar" className="mt-2 rounded-card border p-4 text-base leading-relaxed text-muted-foreground">
        صفحة تجربة لشاشة «Erinnern» في Memind. «Tippe und sprich» يستخدم إملاء Claude: يتحرك العقلان مع كل كلمة تُسمع. «Demo-Stimme» صوت محاكى لرؤية الحركة على أي جهاز. التطبيق الحقيقي يحلّل مستوى الصوت داخل المتصفح ولا يرسله.
      </div>
    </div>
  )
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
)
