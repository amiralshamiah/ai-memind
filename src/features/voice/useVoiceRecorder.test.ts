import { describe, expect, it } from 'vitest'
import { pickMimeType } from './useVoiceRecorder'

describe('pickMimeType', () => {
  it('prefers webm/opus, falls back to mp4 on Safari', () => {
    expect(pickMimeType(() => true)).toBe('audio/webm;codecs=opus')
    expect(pickMimeType((t) => t.startsWith('audio/mp4'))).toBe('audio/mp4;codecs=mp4a.40.2')
    expect(pickMimeType(() => false)).toBeUndefined()
  })
})
