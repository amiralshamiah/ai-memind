import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { EyeOff, Mic, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { register, useCircle } from '@/features/circles/circleContext'
import { Section } from '@/features/manage/PageHeader'
import { DualBrain } from '@/features/voice/DualBrain'
import { useVoiceRecorder } from '@/features/voice/useVoiceRecorder'
import { SIGNED_URL_SECONDS } from '@/features/people/photo'

interface SelfMessage {
  id: string
  title: string
  audio_path: string | null
  transcript: string | null
  hidden_from_family: boolean
  created_at: string
}

/** Self-recorded messages (§5): hidden from family by default; only the person records them. */
export function SelfMessages() {
  const { t } = useTranslation('library')
  const circle = useCircle()
  const isSubject = circle.role === 'subject'
  const recorder = useVoiceRecorder()
  const [items, setItems] = useState<SelfMessage[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [title, setTitle] = useState('')
  const [transcript, setTranscript] = useState('')
  const [audio, setAudio] = useState<Blob | null>(null)
  const [started, setStarted] = useState(0)
  const [seconds, setSeconds] = useState(0)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('self_messages')
      .select('id, title, audio_path, transcript, hidden_from_family, created_at')
      .eq('circle_id', circle.circle_id)
      .order('created_at', { ascending: false })
    const list = (data ?? []) as SelfMessage[]
    setItems(list)
    const paths = list.map((m) => m.audio_path).filter((p): p is string => Boolean(p))
    if (paths.length) {
      const { data: signed } = await supabase.storage.from('audio').createSignedUrls(paths, SIGNED_URL_SECONDS)
      setUrls(Object.fromEntries((signed ?? []).flatMap((s) => (s.signedUrl && s.path ? [[s.path, s.signedUrl] as const] : []))))
    }
  }, [circle.circle_id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  async function toggleRecording() {
    if (recorder.status === 'recording') {
      const blob = await recorder.stop()
      setAudio(blob)
      setSeconds(Math.round((Date.now() - started) / 1000))
    } else {
      setAudio(null)
      setStarted(Date.now())
      await recorder.start()
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    const id = crypto.randomUUID()
    let audio_path: string | null = null
    if (audio) {
      const ext = audio.type.includes('mp4') ? 'm4a' : 'webm'
      audio_path = `${circle.circle_id}/self/${id}.${ext}`
      const up = await supabase.storage.from('audio').upload(audio_path, audio, { contentType: audio.type })
      if (up.error) return
    }
    const { error } = await supabase
      .from('self_messages')
      .insert({ id, circle_id: circle.circle_id, title: title.trim(), transcript: transcript.trim() || null, audio_path })
    if (error && audio_path) await supabase.storage.from('audio').remove([audio_path])
    if (!error) {
      setTitle('')
      setTranscript('')
      setAudio(null)
      await load()
    }
  }

  async function toggleHidden(m: SelfMessage) {
    await supabase.from('self_messages').update({ hidden_from_family: !m.hidden_from_family }).eq('id', m.id)
    await load()
  }
  async function remove(m: SelfMessage) {
    if (m.audio_path) await supabase.storage.from('audio').remove([m.audio_path])
    await supabase.from('self_messages').delete().eq('id', m.id)
    await load()
  }

  const ctx = register(circle)
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground">{t('self.intro', { context: ctx })}</p>
      {isSubject && !circle.locked && (
        <Section>
          <form onSubmit={save} className="flex flex-col gap-3">
            <Label htmlFor="self-title">{t('self.titleLabel')}</Label>
            <Input id="self-title" value={title} maxLength={200} placeholder={t('self.titlePlaceholder')} onChange={(e) => setTitle(e.target.value)} />
            {recorder.status === 'recording' && (
              <>
                <DualBrain state="listening" levelsRef={recorder.levelsRef} />
                <p role="status" className="text-center font-bold">{t('self.listening')}</p>
              </>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" onClick={() => void toggleRecording()}>
                <Mic aria-hidden />
                {recorder.status === 'recording' ? t('self.stop') : t('self.record')}
              </Button>
              {audio && <Badge>{t('self.recorded', { seconds })}</Badge>}
              {recorder.status === 'denied' && <span>{t('self.micDenied')}</span>}
            </div>
            <Label htmlFor="self-transcript">{t('self.transcript')}</Label>
            <Textarea id="self-transcript" value={transcript} maxLength={8000} onChange={(e) => setTranscript(e.target.value)} />
            <p className="text-sm text-muted-foreground">{t('self.transcriptHint')}</p>
            <Button type="submit" className="self-start" disabled={!title.trim() || recorder.status === 'recording'}>
              {t('self.save')}
            </Button>
          </form>
        </Section>
      )}
      {items.length === 0 && <p className="text-muted-foreground">{t('self.empty', { context: ctx })}</p>}
      <ul className="flex flex-col gap-3" data-testid="self-messages">
        {items.map((m) => (
          <li key={m.id}>
            <Section>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="text-lg font-extrabold">{m.title}</h3>
                {m.hidden_from_family && <Badge variant="outline"><EyeOff className="size-3.5" aria-hidden />{t('hidden')}</Badge>}
              </div>
              {m.audio_path && urls[m.audio_path] ? <audio controls src={urls[m.audio_path]} className="w-full" /> : !m.audio_path && <span className="text-sm text-muted-foreground">{t('self.noAudio')}</span>}
              {m.transcript && <p>{m.transcript}</p>}
              {isSubject && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" size="sm" onClick={() => void toggleHidden(m)}>
                    <EyeOff aria-hidden />
                    {m.hidden_from_family ? t('show') : t('hide')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => void remove(m)}>
                    <Trash2 aria-hidden />
                    {t('self.delete')}
                  </Button>
                </div>
              )}
            </Section>
          </li>
        ))}
      </ul>
    </div>
  )
}
