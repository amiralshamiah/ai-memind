import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Volume2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { callFunction } from '@/lib/functions'
import { speakHint, stopSpeaking } from './speech'
import type { HintView } from './types'

/**
 * The hint screen (§11): pill "Hinweis 2 von 5", photo, current hint large, earlier hints small above,
 * "Ich erinnere mich" (primary) and "Noch ein Hinweis" (outline). No countdown, no red.
 */
export function HintLadder({ initial, photoUrl, onDone }: { initial: HintView; photoUrl?: string; onDone: (v: HintView) => void }) {
  const { t } = useTranslation('patient')
  const [view, setView] = useState(initial)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const current = view.steps[view.steps.length - 1]
  const earlier = view.steps.slice(0, -1)
  const atAnswer = view.level >= view.max_level
  const photo = [...view.steps].reverse().find((s) => s.photo_url)?.photo_url ?? photoUrl

  // "Noch ein Hinweis" becomes available after the wait the family set (5–20 s) — silently, without a countdown.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the wait for every new level
    setReady(false)
    const id = window.setTimeout(() => setReady(true), view.wait_seconds * 1000)
    return () => window.clearTimeout(id)
  }, [view.level, view.wait_seconds])

  const [voiceUsed, setVoiceUsed] = useState<'clone' | 'device' | null>(null)
  const say = useCallback(
    (step: { level: number; text: string }) =>
      void speakHint({ requestId: view.request_id, level: step.level, text: step.text, cloned: Boolean(view.cloned_voice) }).then(setVoiceUsed),
    [view.request_id, view.cloned_voice],
  )
  useEffect(() => {
    if (view.read_aloud && current) say(current)
  }, [current, view.read_aloud, say])
  useEffect(() => () => stopSpeaking(), [])

  async function act(action: 'next' | 'remembered' | 'close') {
    setBusy(true)
    try {
      const next = await callFunction<HintView>('hints', { action, request_id: view.request_id })
      if (action === 'next') setView(next)
      else onDone(next)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-5" data-testid="hint-ladder">
      <Badge className="self-start px-4 py-1 text-lg">{t('hint.pill', { level: view.level, max: view.max_level })}</Badge>
      {photo && <img src={photo} alt="" className="mx-auto aspect-square w-full max-w-72 rounded-card object-cover shadow-md" />}
      {earlier.length > 0 && (
        <ol className="flex flex-col gap-1 text-lg text-muted-foreground">
          {earlier.map((s) => (
            <li key={s.level}>{s.text}</li>
          ))}
        </ol>
      )}
      <p className="text-[2rem] font-extrabold leading-tight text-balance" aria-live="polite" data-testid="current-hint">
        {current?.text}
      </p>
      <Button size="patient" className="justify-center text-center" disabled={busy} onClick={() => void act('remembered')}>
        {t('hint.remembered')}
      </Button>
      {atAnswer ? (
        <Button size="patient" variant="outline" className="justify-center text-center" disabled={busy} onClick={() => void act('close')}>
          {t('hint.thanks')}
        </Button>
      ) : (
        <Button size="patient" variant="outline" className="justify-center text-center" disabled={busy || !ready} onClick={() => void act('next')}>
          {t('hint.more')}
        </Button>
      )}
      <Button variant="ghost" size="lg" className="self-center" onClick={() => current && say(current)}>
        <Volume2 aria-hidden />
        {t('hint.readAloud')}
      </Button>
      {/* AI transparency (§10): a cloned voice is always marked */}
      {voiceUsed === 'clone' && (
        <Badge variant="outline" className="self-center text-base" data-testid="ai-voice">
          {t('hint.aiVoice')}
        </Badge>
      )}
    </section>
  )
}
