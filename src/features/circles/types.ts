export type CircleRole = 'subject' | 'family' | 'doctor'
export type DiseaseStage = 'well' | 'early' | 'moderate' | 'advanced'

export interface MyCircle {
  circle_id: string
  subject_name: string
  nickname: string | null
  disease_stage: DiseaseStage | null
  role: CircleRole
  is_guardian: boolean
}

export type Area = 'subject' | 'family' | 'doctor' | 'patient'
