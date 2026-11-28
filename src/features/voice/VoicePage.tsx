import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Check, Mic, Play, Square, Trash2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { callFunction, callFunctionAudio, errorCode } from '@/lib/functions'
import { canManage, register, useCircle } from '@/features/circles/circleContext'
import { areaPath } from '@/features/circles/routing'
import { useConsents } from '@/features/interview/useConsent'
import { ErrorText, PageHeader, Section } from '@/features/manage/PageHeader'
import { playBlob } from '@/features/hints/speech'
import { useVoiceRecorder } from './useVoiceRecorder'

// The same texts as supabase/functions/_shared/voice/phrases.ts (SAMPLE_TEXTS); the server never needs them.
const SAMPLE_TEXTS = [
  'Guten Morgen. Heute ist ein schöner Tag. Ich trinke meinen Kaffee am Fenster und schaue in den Garten.',
  'Wenn ich an früher denke, sehe ich das Haus, die Straße und die Menschen, die mir wichtig sind.',
  'Manchmal lese ich die Zeitung, manchmal höre ich Radio. Am Nachmittag gehe ich gern ein Stück spazieren.',
]
const GAME_COUNT = 5

interface Profile {
  status: 'ready' | 'deleting' | 'failed'
  approved_at: string | null
  game_yes: number
  game_no: number
}

export function VoicePage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation(['voice', 'manage'])
  const circle = useCircle()
  const ctx = register(circle)
  const isSubject = circle.role === 'subject'
  const manager = canManage(circle)
  const consents = useConsents(circle.circle_id, ['voice_clone'])
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('voice_profiles').select('status, approved_at, game_yes, game_no').eq('circle_id', circle.circle_id).maybeSingle()
    setProfile((data as Profile | null) ?? null)
  }, [circle.circle_id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  const fail = (err: unknown) => {
    const code = errorCode(err)
    setError(t(`voice:errors.${code}`, { defaultValue: t(`manage:errors.${code}`, { defaultValue: t('manage:errors.generic') }) }))
  }

  async function approve(approved: boolean) {
    setError(null)
    const { error: e } = await supabase.rpc('set_voice_approval', { p_circle_id: circle.circle_id, p_approved: approved })
    if (e) return fail(e)
    await load()
  }

  async function remove() {
    setError(null)
    try {
      await callFunction('voice', { action: 'delete', circle_id: circle.circle_id })
      setInfo(t('delete.done'))
      await load()
    } catch (err) {
      fail(err)
    }
  }

  const granted = consents?.voice_clone === true
  return (
    <div className="flex flex-col gap-6" data-testid="voice-page">
      <PageHeader title={t('title', { context: ctx })} intro={t('intro', { context: ctx })} backTo={backTo} />
      <p className="text-muted-foreground">{t('provider')}</p>
      {error && <ErrorText>{error}</ErrorText>}
      {info && <p role="status" className="font-bold text-primary">{info}</p>}

      {consents && !granted && !profile && (
        <Section>
          <p className="text-lg">{t('noConsent', { context: ctx })}</p>
          {isSubject && (
            <Button asChild variant="outline" className="self-start">
              <Link to={`${areaPath(circle.circle_id, 'subject')}/consents`}>{t('toConsents')}</Link>
            </Button>
          )}
        </Section>
      )}

      {granted && profile === null && isSubject && <Recorder circleId={circle.circle_id} onCreated={load} onError={fail} />}

      {profile && (
        <>
          <Section title={isSubject ? t('ready.title') : t('ready.title_sie')}>
            <p className="flex flex-wrap items-center gap-2 text-lg" data-testid="voice-status">
              <Badge variant={profile.status === 'ready' && profile.approved_at ? 'default' : 'outline'}>
                {profile.status === 'deleting' ? t('ready.status_deleting') : profile.approved_at ? t('ready.status_approved') : t('ready.status_open')}
              </Badge>
            </p>
            <p className="text-sm text-muted-foreground">{t('aiNotice')}</p>
          </Section>

          {isSubject && profile.status === 'ready' && <Game circleId={circle.circle_id} profile={profile} onAnswered={load} onError={fail} />}

          {profile.status === 'ready' && (
            <Section title={t('approve.title')}>
              <p>{t('approve.body')}</p>
              {profile.approved_at ? (
                manager && (
                  <Button variant="outline" className="self-start" onClick={() => void approve(false)}>
                    {t('approve.withdraw')}
                  </Button>
                )
              ) : isSubject ? (
                <Button className="self-start" onClick={() => void approve(true)}>
                  <Check aria-hidden />
                  {t('approve.yes')}
                </Button>
              ) : (
                <p className="text-muted-foreground">{t('approve.subjectOnly')}</p>
              )}
            </Section>
          )}

          {manager && <DeleteVoice onDelete={remove} />}
          {isSubject && granted && profile.status === 'ready' && (
            <details className="rounded-card border bg-card p-5">
              <summary className="cursor-pointer font-bold">{t('record.again')}</summary>
              <div className="mt-4">
                <Recorder circleId={circle.circle_id} onCreated={load} onError={fail} />
              </div>
            </details>
          )}
        </>
      )}
    </div>
  )
}

function Recorder({ circleId, onCreated, onError }: { circleId: string; onCreated: () => Promise<void>; onError: (e: unknown) => void }) {
  const { t } = useTranslation('voice')
  const rec = useVoiceRecorder()
  const [active, setActive] = useState<number | null>(null)
  const [paths, setPaths] = useState<(string | null)[]>(SAMPLE_TEXTS.map(() => null))
  const [creating, setCreating] = useState(false)

  async function toggle(i: number) {
    if (active === i) {
      const blob = await rec.stop()
      setActive(null)
      if (!blob) return
      const ext = blob.type.includes('mp4') ? 'm4a' : 'webm'
      const path = `${circleId}/voice/${crypto.randomUUID()}.${ext}`
      const { error } = await supabase.storage.from('audio').upload(path, blob, { contentType: blob.type || 'audio/webm' })
      if (error) return onError(new Error('upload_error'))
      setPaths((p) => p.map((x, j) => (j === i ? path : x)))
      return
    }
    if (active !== null) return
    setActive(i)
    await rec.start()
  }

  async function create() {
    setCreating(true)
    try {
      await callFunction('voice', { action: 'clone', circle_id: circleId, sample_paths: paths.filter(Boolean) })
      await onCreated()
    } catch (err) {
      onError(err)
    } finally {
      setCreating(false)
    }
  }

  const done = paths.filter(Boolean).length
  return (
    <Section title={t('record.title')}>
      <p>{t('record.intro')}</p>
      {rec.status === 'denied' && <ErrorText>{t('record.denied')}</ErrorText>}
      {rec.status === 'unsupported' && <ErrorText>{t('record.unsupported')}</ErrorText>}
      <ol className="flex flex-col gap-4">
        {SAMPLE_TEXTS.map((text, i) => (
          <li key={i} className="flex flex-col gap-2 rounded-card border bg-background p-4" data-testid="sample">
            <span className="text-sm font-bold text-muted-foreground">{t('record.text', { n: i + 1, total: SAMPLE_TEXTS.length })}</span>
            <p className="text-xl leading-relaxed">{text}</p>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant={active === i ? 'default' : 'outline'}
                size="lg"
                disabled={(active !== null && active !== i) || creating}
                onClick={() => void toggle(i)}
              >
                {active === i ? <Square aria-hidden /> : <Mic aria-hidden />}
                {active === i ? t('record.stop') : paths[i] ? t('record.again') : t('record.start')}
              </Button>
              {paths[i] && active !== i && (
                <Badge>
                  <Check className="size-4" aria-hidden />
                  {t('record.done')}
                </Badge>
              )}
            </div>
          </li>
        ))}
      </ol>
      <Button size="lg" className="self-start" disabled={done < SAMPLE_TEXTS.length || active !== null || creating} onClick={() => void create()}>
        {creating ? t('record.creating') : t('record.create')}
      </Button>
    </Section>
  )
}

function Game({ circleId, profile, onAnswered, onError }: { circleId: string; profile: Profile; onAnswered: () => Promise<void>; onError: (e: unknown) => void }) {
  const { t } = useTranslation('voice')
  const [phrase, setPhrase] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [heard, setHeard] = useState(false)

  async function play() {
    setPlaying(true)
    try {
      await playBlob(await callFunctionAudio('voice', { action: 'speak_game', circle_id: circleId, phrase }))
      setHeard(true)
    } catch (err) {
      onError(err)
    } finally {
      setPlaying(false)
    }
  }

  async function answer(isMe: boolean) {
    const { error } = await supabase.rpc('voice_game_answer', { p_circle_id: circleId, p_is_me: isMe })
    if (error) return onError(error)
    setHeard(false)
    setPhrase((p) => (p + 1) % GAME_COUNT)
    await onAnswered()
  }

  return (
    <Section title={t('game.title')}>
      <p>{t('game.intro')}</p>
      <p className="text-sm font-bold text-muted-foreground">{t('aiNotice')}</p>
      <Button size="lg" variant="outline" className="self-start" disabled={playing} onClick={() => void play()}>
        <Play aria-hidden />
        {playing ? t('game.playing') : t('game.play', { n: phrase + 1 })}
      </Button>
      {heard && (
        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={() => void answer(true)}>
            <Check aria-hidden />
            {t('game.yes')}
          </Button>
          <Button size="lg" variant="outline" onClick={() => void answer(false)}>
            <X aria-hidden />
            {t('game.no')}
          </Button>
        </div>
      )}
      {profile.game_yes + profile.game_no > 0 && (
        <p className="text-muted-foreground" data-testid="game-tally">
          {t('game.tally', { yes: profile.game_yes, no: profile.game_no })}
          {profile.game_no > profile.game_yes && <> {t('game.suggestRerecord')}</>}
        </p>
      )}
    </Section>
  )
}

function DeleteVoice({ onDelete }: { onDelete: () => Promise<void> }) {
  const { t } = useTranslation('voice')
  const [confirm, setConfirm] = useState(false)
  return (
    <Section>
      {confirm ? (
        <div className="flex flex-col gap-3">
          <p className="font-bold">{t('delete.confirm')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" onClick={() => void onDelete().then(() => setConfirm(false))}>
              {t('delete.yes')}
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              {t('manage:cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" className="self-start" onClick={() => setConfirm(true)}>
          <Trash2 aria-hidden />
          {t('delete.button')}
        </Button>
      )}
    </Section>
  )
}
