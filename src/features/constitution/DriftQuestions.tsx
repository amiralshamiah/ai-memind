import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { Section } from '@/features/manage/PageHeader'
import { DRIFT_QUESTIONS } from './driftQuestionList'

/** The subject's own answers to the 20 fixed questions (§7.7). */
export function DriftQuestions({ circleId, hasConfirmed }: { circleId: string; hasConfirmed: boolean }) {
  const { t } = useTranslation('constitution')
  const [answers, setAnswers] = useState<Record<number, string>>({})
  const [stored, setStored] = useState<Record<number, string>>({})
  const [open, setOpen] = useState(false)

  useEffect(() => {
    void supabase.from('drift_questions').select('idx, subject_answer').eq('circle_id', circleId).then(({ data }) => {
      const m = Object.fromEntries(((data ?? []) as { idx: number; subject_answer: string }[]).map((r) => [r.idx, r.subject_answer]))
      setStored(m)
      setAnswers(m)
    })
  }, [circleId])

  async function save(idx: number) {
    const text = (answers[idx] ?? '').trim()
    if (!text) return
    const { error } = await supabase.rpc('save_drift_answer', { p_circle_id: circleId, p_idx: idx, p_question: DRIFT_QUESTIONS[idx - 1], p_answer: text })
    if (!error) setStored((s) => ({ ...s, [idx]: text }))
  }

  const done = Object.keys(stored).length
  return (
    <Section title={t('drift.title')}>
      <p className="text-muted-foreground">{t('drift.intro')}</p>
      {!hasConfirmed ? (
        <p>{t('drift.needRules')}</p>
      ) : (
        <>
          <p className="font-bold" data-testid="drift-progress">{t('drift.progress', { done, total: DRIFT_QUESTIONS.length })}</p>
          <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
            <summary className="min-h-11 cursor-pointer font-bold text-primary">{DRIFT_QUESTIONS[0]} …</summary>
            <ol className="mt-3 flex flex-col gap-4">
              {DRIFT_QUESTIONS.map((q, i) => {
                const idx = i + 1
                const dirty = (answers[idx] ?? '') !== (stored[idx] ?? '')
                return (
                  <li key={idx} className="flex flex-col gap-2">
                    <Label htmlFor={`drift-${idx}`}>{idx}. {q}</Label>
                    <Textarea id={`drift-${idx}`} value={answers[idx] ?? ''} maxLength={2000} rows={2} onChange={(e) => setAnswers((a) => ({ ...a, [idx]: e.target.value }))} />
                    {dirty && (
                      <Button size="sm" className="self-start" onClick={() => void save(idx)}>{t('drift.save')}</Button>
                    )}
                  </li>
                )
              })}
            </ol>
          </details>
        </>
      )}
    </Section>
  )
}
