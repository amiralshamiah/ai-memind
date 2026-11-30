import { describe, expect, it } from 'vitest'
import { resolveSupabaseUrl } from './supabase'

describe('local backend address on a phone (development)', () => {
  it('uses the computer\'s address when the app is opened from another device', () => {
    expect(resolveSupabaseUrl('http://127.0.0.1:54321', '192.168.1.20', true)).toBe('http://192.168.1.20:54321')
  })
  it('over HTTPS on the phone, the backend comes through the dev server (same origin, secure)', () => {
    expect(resolveSupabaseUrl('http://127.0.0.1:54321', '192.168.1.20', true, 'https://192.168.1.20:5173')).toBe('https://192.168.1.20:5173')
    expect(resolveSupabaseUrl('http://127.0.0.1:54321', '192.168.1.20', false, 'https://192.168.1.20:5173')).toBe('http://127.0.0.1:54321')
  })
  it('keeps the configured address on the computer itself and in production', () => {
    expect(resolveSupabaseUrl('http://127.0.0.1:54321', 'localhost', true)).toBe('http://127.0.0.1:54321')
    expect(resolveSupabaseUrl('http://127.0.0.1:54321', '192.168.1.20', false)).toBe('http://127.0.0.1:54321')
    expect(resolveSupabaseUrl('https://abc.supabase.co', '192.168.1.20', true)).toBe('https://abc.supabase.co')
  })
})
