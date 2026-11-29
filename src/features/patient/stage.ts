// Adaptive patient mode (§11): the view follows the setting the subject or guardian chose.
// The stage is a setting of the view, not an assessment made by Memind (§10).
import type { DiseaseStage } from '@/features/circles/types'

export interface StageView {
  /** css class on the patient shell */
  sizeClass: 'patient-size-base' | 'patient-size-large' | 'patient-size-larger'
  tabs: boolean
  ask: boolean
  visit: boolean
  medication: boolean
  faces: boolean
  evening: boolean
  /** read today's screen aloud when it opens (audio first) */
  autoRead: boolean
}

const VIEWS: Record<DiseaseStage, StageView> = {
  // well → full
  well: { sizeClass: 'patient-size-base', tabs: true, ask: true, visit: true, medication: true, faces: true, evening: true, autoRead: false },
  // early → larger
  early: { sizeClass: 'patient-size-large', tabs: true, ask: true, visit: true, medication: true, faces: true, evening: true, autoRead: false },
  // moderate → one button + faces
  moderate: { sizeClass: 'patient-size-large', tabs: false, ask: true, visit: false, medication: false, faces: true, evening: false, autoRead: false },
  // advanced → today screen only, audio first
  advanced: { sizeClass: 'patient-size-larger', tabs: false, ask: false, visit: true, medication: false, faces: false, evening: false, autoRead: true },
}

export function stageView(stage: DiseaseStage | null | undefined): StageView {
  return VIEWS[stage ?? 'well'] ?? VIEWS.well
}

/** Which patient pages a view allows; others lead back to "Heute". */
export function allowedPatientPage(view: StageView, page: 'today' | 'remember' | 'evening' | 'person'): boolean {
  if (page === 'today') return true
  if (page === 'remember') return view.ask
  if (page === 'evening') return view.evening
  return view.faces || view.visit
}

/** The sentence read aloud in "today only" mode. */
export function todaySentence(greeting: string, date: string, visit: string | null): string {
  return [greeting, `Heute ist ${date}.`, visit].filter(Boolean).join(' ')
}
