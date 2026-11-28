// Life areas (§7.1). Keys match public.life_areas() in the database.
export const LIFE_AREAS = ['childhood', 'family', 'school', 'work', 'friendships', 'homes', 'decisions', 'values', 'habits', 'taste'] as const
export type LifeArea = (typeof LIFE_AREAS)[number]

export const AREA_LABEL_DE: Record<LifeArea, string> = {
  childhood: 'Kindheit',
  family: 'Familie',
  school: 'Schule',
  work: 'Arbeit',
  friendships: 'Freundschaften',
  homes: 'Wohnorte',
  decisions: 'Entscheidungen',
  values: 'Werte und Glaube',
  habits: 'Gewohnheiten',
  taste: 'Geschmack (Essen, Musik)',
}

/** Opening questions: short, "du", warm (§8.1: max 20 words per sentence). */
export const OPENING_QUESTION: Record<LifeArea, string> = {
  childhood: 'Erzähl mir von einem Ort, an dem du als Kind gern warst.',
  family: 'Wer gehörte zu deiner Familie, als du klein warst?',
  school: 'Woran erinnerst du dich, wenn du an deine Schulzeit denkst?',
  work: 'Was war deine erste richtige Arbeit?',
  friendships: 'Wer war früher dein bester Freund oder deine beste Freundin?',
  homes: 'Wo hast du schon überall gewohnt? Wo war es am schönsten?',
  decisions: 'Gab es eine Entscheidung, die dein Leben verändert hat?',
  values: 'Was ist dir im Leben besonders wichtig?',
  habits: 'Wie sieht ein guter Morgen für dich aus?',
  taste: 'Welches Essen erinnert dich an zu Hause?',
}
