import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { callFunction, errorCode, FunctionError } from '@/lib/functions'
import { register, useCircle } from '@/features/circles/circleContext'
import { ErrorText, PageHeader, Section } from './PageHeader'

interface Topic {
  id: string
  topic: string
  mode: 'never' | 'gentle'
  gentle_reply: string | null
  embedded: boolean
}

export function TopicsPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('manage')
  const circle = useCircle()
  const editable = (circle.role === 'subject' || circle.role === 'family') && !circle.locked
  const [topics, setTopics] = useState<Topic[]>([])
  const [topic, setTopic] = useState('')
  const [mode, setMode] = useState<'never' | 'gentle'>('gentle')
  const [reply, setReply] = useState('')
  const [info, setInfo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('sensitive_topics')
      .select('id, topic, mode, gentle_reply, embedded')
      .eq('circle_id', circle.circle_id)
      .order('created_at')
    setTopics((data ?? []) as Topic[])
  }, [circle.circle_id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  async function embed() {
    try {
      await callFunction('embed-topics', { circle_id: circle.circle_id })
      setInfo(null)
    } catch (err) {
      if (err instanceof FunctionError && err.code === 'consent_required') setInfo(t('topics.noAi'))
    }
    await load()
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!topic.trim()) return
    setError(null)
    const { error: insError } = await supabase
      .from('sensitive_topics')
      .insert({ circle_id: circle.circle_id, topic: topic.trim(), mode, gentle_reply: reply.trim() || null })
    if (insError) return setError(t(`errors.${errorCode(insError)}`, { defaultValue: t('errors.generic') }))
    setTopic('')
    setReply('')
    await embed()
  }

  async function remove(id: string) {
    const { error: delError } = await supabase.from('sensitive_topics').delete().eq('id', id)
    if (delError) return setError(t('errors.generic'))
    await load()
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('topics.title')} intro={t('topics.intro', { context: register(circle) })} backTo={backTo} />
      {!editable && circle.role === 'doctor' && <p className="text-muted-foreground">{t('topics.readOnly')}</p>}
      {error && <ErrorText>{error}</ErrorText>}
      {info && <p className="rounded-md border-2 border-warning p-4 text-warning" role="status">{info}</p>}

      <Section>
        {topics.length === 0 ? (
          <p className="text-muted-foreground">{t('topics.empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {topics.map((x) => (
              <li key={x.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-lg font-bold break-words">{x.topic}</span>
                  <span className="flex flex-wrap gap-2">
                    <Badge variant={x.mode === 'never' ? 'warning' : 'default'}>{t(`topics.${x.mode}`)}</Badge>
                    <Badge variant="outline">{x.embedded ? t('topics.matched') : t('topics.notMatched')}</Badge>
                  </span>
                  {x.gentle_reply && <span className="text-muted-foreground">„{x.gentle_reply}“</span>}
                </div>
                {editable && (
                  <Button variant="ghost" size="icon" aria-label={`${t('delete')}: ${x.topic}`} onClick={() => void remove(x.id)}>
                    <Trash2 aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {editable && (
        <Section title={t('topics.add')}>
          <form onSubmit={add} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="topic">{t('topics.topic')}</Label>
              <Input id="topic" value={topic} maxLength={200} placeholder={t('topics.topicPlaceholder')} onChange={(e) => setTopic(e.target.value)} />
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 font-bold">{t('topics.mode')}</legend>
              {(['never', 'gentle'] as const).map((m) => (
                <label key={m} className="flex min-h-12 cursor-pointer items-start gap-3">
                  <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="mt-1 size-6 accent-[var(--primary)]" />
                  <span>
                    <span className="block font-bold">{t(`topics.${m}`)}</span>
                    <span className="text-muted-foreground">{t(`topics.${m}Desc`)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="flex flex-col gap-2">
              <Label htmlFor="reply">{t('topics.reply')}</Label>
              <Textarea id="reply" value={reply} maxLength={300} placeholder={t('topics.replyPlaceholder')} onChange={(e) => setReply(e.target.value)} />
            </div>
            <Button type="submit" className="self-start" disabled={!topic.trim()}>
              {t('topics.add')}
            </Button>
          </form>
        </Section>
      )}
    </div>
  )
}
