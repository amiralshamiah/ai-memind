import { useTranslation } from 'react-i18next'
import { Bot, BookOpen, HelpCircle, MessageCircle, Sparkles } from 'lucide-react'
import type { Trust, TwinReply } from './types'

const ICON = { remember: BookOpen, told: MessageCircle, guess: HelpCircle, unknown: HelpCircle } as const
const STYLE: Record<Trust, string> = {
  remember: 'bg-secondary text-primary',
  told: 'bg-secondary text-primary',
  guess: 'border border-warning text-warning',
  unknown: 'border text-muted-foreground',
}

/** One twin answer (§8.5): always the trust label and the AI notice, whatever the answer is. */
export function TwinAnswerCard({ question, reply, name }: { question: string; reply: TwinReply; name: string }) {
  const { t } = useTranslation('twin')
  const Icon = ICON[reply.trust]
  return (
    <article className="flex flex-col gap-3 rounded-card border bg-background p-4" data-testid="twin-answer" data-trust={reply.trust}>
      <p className="text-muted-foreground">„{question}“</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-bold ${STYLE[reply.trust]}`} data-testid="trust-label">
          <Icon className="size-4" aria-hidden />
          {t(`trust.${reply.trust}`)}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm font-bold text-muted-foreground" data-testid="ai-label">
          <Bot className="size-4" aria-hidden />
          {t('answerAi')}
        </span>
      </div>
      <p className="text-xl leading-snug">{reply.answer}</p>
      <p className="text-sm text-muted-foreground">
        {reply.kind === 'no_decision' || reply.kind === 'protected' ? t(`kind.${reply.kind}`, { name }) : t(`trustHint.${reply.trust}`, { name })}
      </p>
      {reply.evidence.length > 0 && (
        <div className="text-sm">
          <span className="font-bold">{t('basedOn')} </span>
          {reply.evidence.map((e) => e.title).join(', ')}
        </div>
      )}
      <p className="flex items-start gap-2 border-t pt-2 text-sm text-muted-foreground" data-testid="ai-notice">
        <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t('notice', { name })}
      </p>
    </article>
  )
}
