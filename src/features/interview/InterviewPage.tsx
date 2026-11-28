import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Mic, MessageSquareOff, ShieldAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { callFunction, errorCode } from '@/lib/functions'
import { useCircle } from '@/features/circles/circleContext'
import { areaPath } from '@/features/circles/routing'
import { ErrorText, PageHeader, Section } from '@/features/manage/PageHeader'
import { DualBrain } from '@/features/voice/DualBrain'
import { useVoiceRecorder } from '@/features/voice/useVoiceRecorder'
import { RELATION_GROUPS, type RelationGroup } from '@/features/people/types'
import { useConsents } from './useConsent'

interface Turn {
  speaker: 'ai' | 'subject'
  text: string
}
interface StartResult {
  interview_id?: string
  life_area?: string
  turns?: Turn[]
  status?: 'done_today'
  ai?: string
}
interface EndResult {
  memories: { id: string; title: string; quote: string; people: string[] }[]
  proposed: string[]
}

const ENOUGH_AFTER = 8
// what the select shows and what is saved must be the same default
const DEFAULT_GROUP: RelationGroup = 'friends'

export function InterviewPage() {
  const { t } = useTranslation(['interview', 'people'])
  const circle = useCircle()
  const base = areaPath(circle.circle_id, 'subject')
  const consents = useConsents(circle.circle_id, ['interviews_audio'])
  const recorder = useVoiceRecorder()
  const [interviewId, setInterviewId] = useState<string | null>(null)
  const [area, setArea] = useState<string | null>(null)
  const [aiMode, setAiMode] = useState<string | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [doneToday, setDoneToday] = useState(false)
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState<'start' | 'answer' | 'end' | null>('start')
  const [sad, setSad] = useState(false)
  const [topic, setTopic] = useState<string | null>(null)
  const [topicSaved, setTopicSaved] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<EndResult | null>(null)
  const [proposedState, setProposedState] = useState<Record<string, 'added' | 'dismissed'>>({})
  const [groups, setGroups] = useState<Record<string, RelationGroup>>({})
  const endRef = useRef<HTMLDivElement>(null)

  const fail = useCallback((err: unknown) => setError(t(`errors.${errorCode(err)}`, { defaultValue: t('errors.generic') })), [t])

  const start = useCallback(
    async (again = false) => {
      setBusy('start')
      setError(null)
      try {
        const res = await callFunction<StartResult>('interview', { action: 'start', circle_id: circle.circle_id, again })
        if (res.status === 'done_today') setDoneToday(true)
        else {
          setDoneToday(false)
          setInterviewId(res.interview_id!)
          setArea(res.life_area!)
          setTurns(res.turns ?? [])
          setAiMode(res.ai ?? null)
        }
      } catch (err) {
        fail(err)
      } finally {
        setBusy(null)
      }
    },
    [circle.circle_id, fail],
  )

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- start or resume today's session on mount
    void start()
  }, [start])

  useEffect(() => {
    // newer browsers return a Promise from scrollIntoView: never hand it to React as a cleanup
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [turns.length, sad])

  async function send(payload: { text?: string; audio_path?: string }) {
    if (!interviewId) return
    setBusy('answer')
    setError(null)
    setNote(null)
    try {
      const res = await callFunction<{ question?: string; sad?: boolean; transcribed?: boolean; text?: string }>('interview', {
        action: 'answer',
        interview_id: interviewId,
        ...payload,
      })
      if (res.transcribed === false) {
        setNote(t('session.voiceNotUnderstood'))
        return
      }
      const said = payload.text ?? res.text ?? ''
      setTurns((prev) => [...prev, { speaker: 'subject', text: said }, { speaker: 'ai', text: res.question ?? '' }])
      setSad(Boolean(res.sad))
      setTopicSaved(false)
      setAnswer('')
    } catch (err) {
      fail(err)
    } finally {
      setBusy(null)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (answer.trim()) void send({ text: answer.trim() })
  }

  async function toggleVoice() {
    if (recorder.status === 'recording') {
      const blob = await recorder.stop()
      if (!blob || !interviewId) return
      const ext = blob.type.includes('mp4') ? 'm4a' : 'webm'
      const path = `${circle.circle_id}/interviews/${interviewId}/${crypto.randomUUID()}.${ext}`
      const up = await supabase.storage.from('audio').upload(path, blob, { contentType: blob.type })
      if (up.error) return fail(up.error)
      await send({ audio_path: path })
    } else {
      await recorder.start()
    }
  }

  async function changeTopic() {
    if (!interviewId) return
    setBusy('answer')
    try {
      const res = await callFunction<{ question: string; life_area: string }>('interview', { action: 'change_area', interview_id: interviewId })
      setArea(res.life_area)
      setTurns((prev) => [...prev, { speaker: 'ai', text: res.question }])
      setSad(false)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(null)
    }
  }

  async function saveTopic(e: FormEvent) {
    e.preventDefault()
    if (!topic?.trim()) return
    const { error: insErr } = await supabase.from('sensitive_topics').insert({ circle_id: circle.circle_id, topic: topic.trim(), mode: 'gentle' })
    if (insErr) return fail(insErr)
    void callFunction('embed-topics', { circle_id: circle.circle_id }).catch(() => undefined)
    setTopic(null)
    setTopicSaved(true)
  }

  async function end() {
    if (!interviewId) return
    if (recorder.status === 'recording') await recorder.stop()
    setBusy('end')
    try {
      setResult(await callFunction<EndResult>('interview', { action: 'end', interview_id: interviewId }))
    } catch (err) {
      fail(err)
    } finally {
      setBusy(null)
    }
  }

  async function addPerson(name: string) {
    if (!interviewId) return
    const { error: rpcErr } = await supabase.rpc('confirm_proposed_person', {
      p_interview_id: interviewId,
      p_name: name,
      p_relation_group: groups[name] ?? DEFAULT_GROUP,
      p_relation: null,
    })
    if (rpcErr) return fail(rpcErr)
    setProposedState((s) => ({ ...s, [name]: 'added' }))
  }
  async function dismissPerson(name: string) {
    if (!interviewId) return
    await supabase.rpc('dismiss_proposed_person', { p_interview_id: interviewId, p_name: name })
    setProposedState((s) => ({ ...s, [name]: 'dismissed' }))
  }

  if (result) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('result.title')} backTo={base} />
        <p className="text-lg" data-testid="interview-result">
          {result.memories.length ? t('result.found', { count: result.memories.length }) : t('result.none')}
        </p>
        <ul className="flex flex-col gap-3">
          {result.memories.map((m) => (
            <li key={m.id}>
              <Section>
                <h2 className="text-lg font-extrabold">{m.title}</h2>
                <blockquote className="border-l-4 border-primary pl-3 text-muted-foreground">„{m.quote}“</blockquote>
                {m.people.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {m.people.map((p) => (
                      <Badge key={p}>{p}</Badge>
                    ))}
                  </div>
                )}
              </Section>
            </li>
          ))}
        </ul>
        {result.proposed.length > 0 && (
          <Section title={t('result.proposedTitle')}>
            <p className="text-muted-foreground">{t('result.proposedIntro')}</p>
            <ul className="flex flex-col gap-3">
              {result.proposed.map((name) => (
                <li key={name} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-24 font-extrabold">{name}</span>
                  {proposedState[name] === 'added' ? (
                    <Badge>{t('result.added')}</Badge>
                  ) : proposedState[name] === 'dismissed' ? null : (
                    <>
                      <Select
                        aria-label={t('people:form.group')}
                        className="w-auto"
                        value={groups[name] ?? DEFAULT_GROUP}
                        onChange={(e) => setGroups((g) => ({ ...g, [name]: e.target.value as RelationGroup }))}
                      >
                        {RELATION_GROUPS.map((g) => (
                          <option key={g} value={g}>
                            {t(`people:groups.${g}`)}
                          </option>
                        ))}
                      </Select>
                      <Button size="sm" onClick={() => void addPerson(name)}>
                        {t('result.add')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void dismissPerson(name)}>
                        {t('result.dismiss')}
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <Link to={`${base}/memories`}>{t('result.toMemories')}</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to={base}>{t('result.toOverview')}</Link>
          </Button>
        </div>
      </div>
    )
  }

  if (doneToday) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('session.doneToday')} intro={t('session.doneTodayBody')} backTo={base} />
        <Button variant="outline" className="self-start" onClick={() => void start(true)}>
          {t('session.again')}
        </Button>
      </div>
    )
  }

  const answers = turns.filter((x) => x.speaker === 'subject').length
  const recording = recorder.status === 'recording'
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t('session.title')} backTo={base}>
        <div className="flex flex-wrap gap-2">
          {area && <Badge>{t('session.area', { area: t(`areas.${area}`) })}</Badge>}
          <Badge variant="outline">{t('session.aiNotice')}</Badge>
        </div>
      </PageHeader>
      {error && <ErrorText>{error}</ErrorText>}

      <ol className="flex flex-col gap-4" aria-live="polite" data-testid="interview-turns">
        {turns.map((turn, i) =>
          turn.speaker === 'ai' ? (
            <li key={i} className="max-w-prose text-2xl font-extrabold leading-snug text-balance">
              {turn.text}
            </li>
          ) : (
            <li key={i} className="ml-auto max-w-[85%] rounded-card bg-secondary px-4 py-3 text-lg">
              <span className="sr-only">{t('session.you')}: </span>
              {turn.text}
            </li>
          ),
        )}
      </ol>

      {sad && (
        <Section>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void changeTopic()} disabled={busy !== null}>
              <MessageSquareOff aria-hidden />
              {t('session.changeTopic')}
            </Button>
            {!topicSaved && topic === null && (
              <Button variant="ghost" onClick={() => setTopic('')}>
                <ShieldAlert aria-hidden />
                {t('session.addTopic')}
              </Button>
            )}
          </div>
          {topic !== null && (
            <form onSubmit={saveTopic} className="flex flex-col gap-2">
              <Label htmlFor="sad-topic">{t('session.topicLabel')}</Label>
              <div className="flex flex-wrap gap-2">
                <Input id="sad-topic" value={topic} onChange={(e) => setTopic(e.target.value)} className="min-w-0 flex-1" />
                <Button type="submit">{t('session.topicSave')}</Button>
              </div>
            </form>
          )}
          {topicSaved && <p className="font-bold text-primary">{t('session.topicSaved')}</p>}
          <p className="text-sm text-muted-foreground">{t('session.sadNote')}</p>
        </Section>
      )}

      {interviewId && (
        <Section>
          {recording && (
            <>
              <DualBrain state="listening" levelsRef={recorder.levelsRef} />
              <p role="status" className="text-center text-xl font-bold">
                {t('session.listening')}
              </p>
            </>
          )}
          {!recording && (
            <form onSubmit={submit} className="flex flex-col gap-3">
              <Label htmlFor="answer">{t('session.answerLabel')}</Label>
              <Textarea id="answer" value={answer} rows={4} maxLength={4000} placeholder={t('session.answerPlaceholder')} onChange={(e) => setAnswer(e.target.value)} className="text-lg" />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="lg" disabled={busy !== null || !answer.trim()}>
                  {busy === 'answer' ? t('session.processing') : t('session.send')}
                </Button>
                {consents?.interviews_audio && (
                  <Button type="button" size="lg" variant="outline" onClick={() => void toggleVoice()} disabled={busy !== null}>
                    <Mic aria-hidden />
                    {t('session.speak')}
                  </Button>
                )}
              </div>
            </form>
          )}
          {recording && (
            <Button size="lg" variant="outline" className="self-center" onClick={() => void toggleVoice()}>
              {t('session.stopSpeaking')}
            </Button>
          )}
          {consents && !consents.interviews_audio && <p className="text-sm text-muted-foreground">{t('session.voiceHint')}</p>}
          {(recorder.status === 'denied' || recorder.status === 'unsupported') && <p className="font-semibold">{t('session.micDenied')}</p>}
          {note && <p className="font-semibold">{note}</p>}
        </Section>
      )}

      {answers >= ENOUGH_AFTER && <p className="text-lg">{t('session.enough')}</p>}
      {interviewId && (
        <Button variant="outline" size="lg" className="self-start" onClick={() => void end()} disabled={busy !== null || answers === 0}>
          {busy === 'end' ? t('session.ending') : t('session.end')}
        </Button>
      )}
      {aiMode === 'mock' && <p className="text-sm text-muted-foreground">{t('session.mock')}</p>}
      <div ref={endRef} />
    </div>
  )
}
