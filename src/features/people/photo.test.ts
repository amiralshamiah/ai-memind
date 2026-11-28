import { describe, expect, it } from 'vitest'
import { fitSize } from './photo'

describe('fitSize', () => {
  it('shrinks the longest edge to 1024', () => {
    expect(fitSize(4000, 3000)).toEqual({ width: 1024, height: 768 })
    expect(fitSize(3000, 4000)).toEqual({ width: 768, height: 1024 })
  })
  it('never enlarges', () => {
    expect(fitSize(640, 480)).toEqual({ width: 640, height: 480 })
  })
})
