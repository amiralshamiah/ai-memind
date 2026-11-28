import { describe, expect, it } from 'vitest'
import { SILENT, computeLevels, smoothLevels } from './audioLevels'

const silence = () => new Uint8Array(512).fill(128)
const sine = (amp: number) => Uint8Array.from({ length: 512 }, (_, i) => Math.round(128 + amp * 127 * Math.sin(i / 4)))

describe('computeLevels', () => {
  it('is silent for silence', () => {
    expect(computeLevels(silence(), new Uint8Array(256))).toEqual(SILENT)
  })
  it('grows with loudness and stays within 0–1', () => {
    const quiet = computeLevels(sine(0.05), new Uint8Array(256)).level
    const loud = computeLevels(sine(0.4), new Uint8Array(256)).level
    const clipped = computeLevels(sine(1), new Uint8Array(256)).level
    expect(quiet).toBeGreaterThan(0)
    expect(loud).toBeGreaterThan(quiet)
    expect(clipped).toBeLessThanOrEqual(1)
  })
  it('splits energy into bands', () => {
    const freq = new Uint8Array(256)
    freq.fill(255, 1, 20) // low frequencies only
    const lv = computeLevels(silence(), freq)
    expect(lv.low).toBeGreaterThan(0.5)
    expect(lv.high).toBe(0)
  })
})

describe('smoothLevels', () => {
  it('rises fast and falls slowly', () => {
    const up = smoothLevels(SILENT, { level: 1, low: 1, mid: 1, high: 1 })
    expect(up.level).toBeCloseTo(0.45)
    const down = smoothLevels({ level: 1, low: 1, mid: 1, high: 1 }, SILENT)
    expect(down.level).toBeCloseTo(0.92)
  })
})
