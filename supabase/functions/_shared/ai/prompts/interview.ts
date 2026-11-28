// Versioned prompts (§8.1). Change the version whenever wording changes; tests pin the rules.
import { AREA_LABEL_DE, type LifeArea } from '../../interview/areas.ts'

export const FOLLOW_UP_PROMPT_VERSION = 'interview.follow_up.v1'
export const EXTRACTION_PROMPT_VERSION = 'interview.extract.v1'

const RULES = [
  'Antworte auf Deutsch.',
  'Sprich die Person mit „du“ an, warm und ruhig.',
  'Kurze Sätze, höchstens 20 Wörter pro Satz.',
  'Keine medizinischen Ratschläge, keine Diagnosen, keine Bewertung des Gedächtnisses.',
  'Sag nie „du hast vergessen“ oder Ähnliches.',
]

export function followUpPrompt(area: LifeArea, sensitiveTopics: { topic: string; mode: string }[]) {
  const avoid = sensitiveTopics.length
    ? `Diese Themen sprichst du nicht von dir aus an (Schutzthemen): ${sensitiveTopics.map((t) => `„${t.topic}“`).join(', ')}.`
    : ''
  return [
    `Du führst ein Biografie-Gespräch über den Lebensbereich „${AREA_LABEL_DE[area]}“.`,
    'Stelle nach jeder Antwort genau eine kurze Nachfrage: nach einer Szene, einer Person, einem Ort oder einem Gefühl.',
    ...RULES,
    avoid,
    'Gib nur die Frage zurück, ohne Einleitung.',
  ]
    .filter(Boolean)
    .join('\n')
}

export function extractionPrompt(knownPeople: string[]) {
  return [
    'Extrahiere aus dem Gesprächsprotokoll einzelne Erinnerungen als JSON-Array nach dem Schema.',
    'Nur was die Person selbst erzählt hat. Nichts erfinden, nichts ergänzen.',
    '„quote“ ist ein wörtlicher Ausschnitt aus den Antworten der Person, unverändert.',
    `Bekannte Personen: ${knownPeople.join(', ') || 'keine'}. Andere genannte Menschen nur mit ihrem Namen aufführen.`,
    'Titel kurz (höchstens 8 Wörter), Zusammenfassung in der dritten Person.',
    'Antworte auf Deutsch.',
  ].join('\n')
}
