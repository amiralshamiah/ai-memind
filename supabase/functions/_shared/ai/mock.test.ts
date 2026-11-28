// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mockEmbedding } from './mock.ts'

const cos = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0)

describe('mock embedding', () => {
  it('is normalised and deterministic', () => {
    const v = mockEmbedding('Michael saß neben mir')
    expect(Math.abs(cos(v, v) - 1)).toBeLessThan(1e-9)
    expect(mockEmbedding('Michael saß neben mir')).toEqual(v)
  })
  it('brings inflections and compounds closer than unrelated text', () => {
    const q = mockEmbedding('Wie war die Schule?')
    expect(cos(q, mockEmbedding('In der Volksschule in Bremen'))).toBeGreaterThan(cos(q, mockEmbedding('Braten mit Rotkohl')))
    expect(cos(mockEmbedding('Hochzeit'), mockEmbedding('Hochzeitstag mit Anna'))).toBeGreaterThan(0.3)
  })
  it('ignores stop words', () => {
    expect(cos(mockEmbedding('der die das und'), mockEmbedding('Werft'))).toBe(0)
  })
})
