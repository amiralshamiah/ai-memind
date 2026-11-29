import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Bot } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { callFunction, errorCode } from '@/lib/functions'
import { register, useCircle } from '@/features/circles/circleContext'
import { ErrorText, PageHeader, Section } from '@/features/manage/PageHeader'
import { TwinAnswerCard } from './TwinAnswerCard'
import { useLegacyState } from '@/features/legacy/useLegacyState'
import type { TwinReply } from './types'

/** "Was würde er sagen?" for family; "Deine KI-Kopie ausprobieren" for the subject (§8.5). */
export function TwinPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation(['twin', 'manage', 'legacy'])
  const circle = useCircle()
  const ctx = register(circle)
  const name = circle.nickname ?? circle.subject_name.split(' ')[0]!
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<{ question: string; reply: TwinReply }[]>([])
  const { state } = useLegacyState(circle.circle_id)
  const deceased = state?.status === 'confirmed'

  async function ask(e: FormEvent) {
    e.preventDefault()
    const q = question.trim()
    if (q.length < 3) return
    setBusy(true)
    setError(null)
    try {
      const reply = await callFunction<TwinReply>('twin', { circle_id: circle.circle_id, question: q })
      setHistory((h) => [{ question: q, reply }, ...h])
      setQuestion('')
    } catch (err) {
      const code = errorCode(err)
      if (code === 'twin_daily_limit') return setError(t('legacy:twin.limit', { limit: (err as { extra?: { limit?: number } }).extra?.limit ?? 20 }))
      if (code === 'twin_closed') return setError(t('legacy:twin.closed'))
      setError(t(`twin:errors.${code}`, { defaultValue: t(`manage:errors.${code}`, { defaultValue: t('manage:errors.generic') }) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6" data-testid="twin-page">
      <PageHeader title={t('title', { context: ctx, name })} intro={t('intro', { context: ctx, name })} backTo={backTo} />
      <p className="flex items-start gap-3 rounded-card border-2 border-primary/40 bg-secondary p-4 font-bold" role="note">
        <Bot className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden />
        {deceased ? t('legacy:twin.legacyNotice', { name }) : t('notice', { name })}
      </p>
      <Section>
        <form onSubmit={ask} className="flex flex-col gap-3">
          <Label htmlFor="twin-question">{ctx === 'du' ? t('question_du') : t('question')}</Label>
          <Textarea id="twin-question" value={question} maxLength={300} placeholder={t('placeholder')} onChange={(e) => setQuestion(e.target.value)} />
          {error && <ErrorText>{error}</ErrorText>}
          <Button type="submit" className="self-start" disabled={busy || question.trim().length < 3}>
            {busy ? t('asking') : t('ask')}
          </Button>
        </form>
      </Section>
      {history.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="flex flex-col gap-4" aria-live="polite">
          {history.map((h, i) => (
            <li key={history.length - i}>
              <TwinAnswerCard question={h.question} reply={h.reply} name={name} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Card on the family overview. */
export function TwinCard({ to }: { to: string }) {
  const { t } = useTranslation('twin')
  const circle = useCircle()
  const name = circle.nickname ?? circle.subject_name.split(' ')[0]!
  return (
    <section className="flex flex-col items-start gap-2 rounded-card border bg-card p-5 md:p-6" data-testid="twin-card">
      <h2 className="flex items-center gap-2 text-xl font-extrabold">
        <Bot className="size-6 text-primary" aria-hidden />
        {t('card.title', { name })}
      </h2>
      <p className="text-muted-foreground">{t('card.body')}</p>
      <Button asChild variant="outline">
        <Link to={to}>{t('card.open')}</Link>
      </Button>
    </section>
  )
}
