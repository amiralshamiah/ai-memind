import { describe, expect, it } from 'vitest'
import { currentState, guardianMayGrant, type ConsentEvent } from './consentLogic'

const ev = (key: string, granted: boolean, on_behalf = false): ConsentEvent => ({
  id: Math.random().toString(),
  key,
  granted,
  on_behalf,
  note: null,
  actor_user_id: null,
  created_at: '',
})

describe('consent logic', () => {
  it('uses the newest event', () => {
    expect(currentState([ev('legacy', false), ev('legacy', true)], 'legacy')).toBe(false)
    expect(currentState([], 'legacy')).toBe(false)
  })
  it('lets the guardian re-grant what the subject granted', () => {
    expect(guardianMayGrant([ev('family_access', false, true), ev('family_access', true)], 'family_access')).toBe(true)
  })
  it('does not let the guardian widen beyond the subject', () => {
    expect(guardianMayGrant([], 'legacy')).toBe(false)
    expect(guardianMayGrant([ev('legacy', true, true)], 'legacy')).toBe(false)
  })
  it('respects decisions for later', () => {
    expect(guardianMayGrant([ev('guardian_may_grant.voice_clone', true)], 'voice_clone')).toBe(true)
    expect(guardianMayGrant([ev('guardian_may_grant.voice_clone', false), ev('guardian_may_grant.voice_clone', true)], 'voice_clone')).toBe(false)
  })
})
