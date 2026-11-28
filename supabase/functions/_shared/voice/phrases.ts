// Fixed texts for the voice. The clone only ever says these, or hint steps the server wrote (§8.2):
// no endpoint lets anyone make the voice say arbitrary text.

/** What the subject reads aloud for the clone (about a minute in total). Neutral, no personal data. */
export const SAMPLE_TEXTS = [
  'Guten Morgen. Heute ist ein schöner Tag. Ich trinke meinen Kaffee am Fenster und schaue in den Garten.',
  'Wenn ich an früher denke, sehe ich das Haus, die Straße und die Menschen, die mir wichtig sind.',
  'Manchmal lese ich die Zeitung, manchmal höre ich Radio. Am Nachmittag gehe ich gern ein Stück spazieren.',
] as const

/** "Bin das ich?" — short everyday sentences the clone speaks for the subject to judge. */
export const GAME_PHRASES = [
  'Hallo, schön, dass du da bist.',
  'Weißt du noch, wer das ist? Schau dir das Foto in Ruhe an.',
  'Heute Nachmittag kommt Besuch. Wir trinken zusammen Kaffee.',
  'Du musst dich nicht beeilen. Wir haben Zeit.',
  'Erzähl mir doch ein bisschen von früher.',
] as const
