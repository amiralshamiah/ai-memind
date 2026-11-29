import { describe, expect, it } from 'vitest'
import { distance, matchDescriptors, MATCH_THRESHOLD } from './faces'

describe('face matching (Begleitmodus prototype)', () => {
  const julia = { personId: 'julia', descriptor: new Float32Array([0, 0, 0]) }
  const thomas = { personId: 'thomas', descriptor: new Float32Array([1, 1, 1]) }
  it('measures euclidean distance', () => {
    expect(distance([0, 0], [3, 4])).toBe(5)
  })
  it('recognises the closest known person below the threshold', () => {
    expect(matchDescriptors([[0.1, 0.1, 0]], [julia, thomas])).toEqual(['julia'])
    expect(matchDescriptors([[0.9, 1, 1], [0, 0.1, 0]], [julia, thomas]).sort()).toEqual(['julia', 'thomas'])
  })
  it('a stranger is not matched to anyone', () => {
    expect(matchDescriptors([[5, 5, 5]], [julia, thomas])).toEqual([])
    expect(MATCH_THRESHOLD).toBeLessThan(0.6)
  })
  it('each person once, even with two similar faces', () => {
    expect(matchDescriptors([[0, 0, 0], [0.05, 0, 0]], [julia])).toEqual(['julia'])
  })
})
