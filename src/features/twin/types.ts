export type Trust = 'remember' | 'told' | 'guess' | 'unknown'

export interface TwinReply {
  answer: string
  trust: Trust
  kind: 'answer' | 'unknown' | 'no_decision' | 'protected'
  evidence: { id: string; title: string }[]
  ai_notice: true
  /** the person has died; the will allows this copy (§12 phase 10) */
  legacy?: boolean
}
