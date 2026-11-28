export type CircleRole = 'subject' | 'family' | 'doctor'
export type DiseaseStage = 'well' | 'early' | 'moderate' | 'advanced'

export interface MyCircle {
  circle_id: string
  subject_name: string
  nickname: string | null
  disease_stage: DiseaseStage | null
  role: CircleRole
  is_guardian: boolean
  guardianship_active: boolean
  /** core_storage revoked: no processing, no new data (decision 2026-11-28) */
  locked: boolean
  /** only known to the subject and the guardian */
  has_patient_pin: boolean | null
}

export type Area = 'subject' | 'family' | 'doctor' | 'patient'
