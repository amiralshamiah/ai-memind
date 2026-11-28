import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import '@/i18n'
import { TwinAnswerCard } from './TwinAnswerCard'
import type { Trust, TwinReply } from './types'

const reply = (trust: Trust, extra: Partial<TwinReply> = {}): TwinReply => ({
  answer: trust === 'unknown' ? 'Das weiß ich nicht.' : 'Samstags war ich in der Werkstatt.',
  trust,
  kind: trust === 'unknown' ? 'unknown' : 'answer',
  evidence: trust === 'unknown' ? [] : [{ id: '1', title: 'Samstags in der Werkstatt' }],
  ai_notice: true,
  ...extra,
})

const LABEL: Record<Trust, string> = { remember: 'Ich erinnere mich', told: 'Man hat mir erzählt', guess: 'Ich vermute', unknown: 'Das weiß ich nicht' }

describe('Done when (§12 phase 8): every twin answer shows a trust label and the AI notice', () => {
  it.each(Object.keys(LABEL) as Trust[])('%s', (trust) => {
    const { unmount } = render(<TwinAnswerCard question="Was hast du samstags gemacht?" reply={reply(trust)} name="Peter" />)
    expect(screen.getByTestId('trust-label')).toHaveTextContent(LABEL[trust])
    expect(screen.getByTestId('ai-label')).toHaveTextContent('KI-Antwort')
    expect(screen.getByTestId('ai-notice')).toHaveTextContent('Das ist eine KI-Kopie, nicht Peter.')
    unmount()
  })
  it('also for refusals', () => {
    render(<TwinAnswerCard question="Würde er ins Heim wollen?" reply={reply('unknown', { kind: 'no_decision', answer: 'Das kann ich nicht für ihn entscheiden.' })} name="Peter" />)
    expect(screen.getByTestId('trust-label')).toHaveTextContent('Das weiß ich nicht')
    expect(screen.getByText('Die KI-Kopie entscheidet nichts für Peter.')).toBeInTheDocument()
    expect(screen.getByTestId('ai-notice')).toBeInTheDocument()
  })
})
