// The 20 fixed questions of the drift check (§7.7). The subject answers them once, in their own words.
// Changing the list changes what is compared: keep it stable (the index is stored).
export const DRIFT_QUESTIONS = [
  'Was ist dir im Leben am wichtigsten?',
  'Wie beginnst du gern deinen Tag?',
  'Was machst du, wenn du nervös bist?',
  'Worauf bist du stolz?',
  'Was isst du am liebsten?',
  'Welche Musik hörst du gern?',
  'Wo bist du am liebsten?',
  'Was bedeutet dir deine Familie?',
  'Wie gehst du mit Streit um?',
  'Was hat dich als Kind glücklich gemacht?',
  'Was war deine Arbeit, und was mochtest du daran?',
  'Wem vertraust du?',
  'Was bringt dich zum Lachen?',
  'Was ärgert dich?',
  'Wie verbringst du einen freien Sonntag?',
  'Was würdest du einem jungen Menschen raten?',
  'Woran glaubst du?',
  'Was tröstet dich, wenn du traurig bist?',
  'Welcher Ort war dein schönstes Zuhause?',
  'Wie möchtest du, dass man sich an dich erinnert?',
] as const

export const DRIFT_THRESHOLD = 0.7
/** Fewer answers make the comparison meaningless; the check waits until there are enough. */
export const DRIFT_MIN_ANSWERS = 5
