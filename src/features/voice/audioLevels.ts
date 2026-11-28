export interface AudioLevels {
  /** Overall loudness 0–1 */
  level: number
  /** Energy per frequency band 0–1 (voice range) */
  low: number
  mid: number
  high: number
}

export const SILENT: AudioLevels = { level: 0, low: 0, mid: 0, high: 0 }

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

function bandAverage(freq: Uint8Array, from: number, to: number): number {
  const end = Math.min(to, freq.length)
  if (end <= from) return 0
  let sum = 0
  for (let i = from; i < end; i++) sum += freq[i] ?? 0
  return sum / (end - from) / 255
}

/**
 * Turns analyser data into normalized levels.
 * `time` is byte time-domain data (128 = silence), `freq` byte frequency data.
 * Only amplitude and spectrum shape are used — no speech or emotion analysis (SPEC §10).
 */
export function computeLevels(time: Uint8Array, freq: Uint8Array): AudioLevels {
  let sumSquares = 0
  for (let i = 0; i < time.length; i++) {
    const v = ((time[i] ?? 128) - 128) / 128
    sumSquares += v * v
  }
  const rms = time.length ? Math.sqrt(sumSquares / time.length) : 0
  // Speech RMS rarely exceeds ~0.3; map with a soft knee so quiet voices still show.
  const level = clamp01(Math.pow(rms / 0.3, 0.7))

  const n = freq.length
  return {
    level,
    low: clamp01(bandAverage(freq, 1, Math.round(n * 0.08)) * 1.3),
    mid: clamp01(bandAverage(freq, Math.round(n * 0.08), Math.round(n * 0.3)) * 1.5),
    high: clamp01(bandAverage(freq, Math.round(n * 0.3), Math.round(n * 0.7)) * 2.2),
  }
}

/** Fast attack, slow release, so the animation follows the voice without flicker. */
export function smoothLevels(prev: AudioLevels, next: AudioLevels, attack = 0.45, release = 0.08): AudioLevels {
  const s = (a: number, b: number) => a + (b - a) * (b > a ? attack : release)
  return {
    level: s(prev.level, next.level),
    low: s(prev.low, next.low),
    mid: s(prev.mid, next.mid),
    high: s(prev.high, next.high),
  }
}
