export interface HintStep {
  level: number
  text: string
  photo_url: string | null
}
export interface HintView {
  request_id: string
  kind: 'question' | 'person' | 'evening'
  status: 'open' | 'gentle' | 'unknown' | 'error' | 'closed'
  level: number
  max_level: number
  person_id: string | null
  steps: HintStep[]
  wait_seconds: number
  read_aloud: boolean
  outcome?: 'self_recall' | 'needed_answer'
  remaining?: number
}
