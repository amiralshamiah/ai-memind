import { createClient } from '@supabase/supabase-js'

const configured = import.meta.env.VITE_SUPABASE_URL as string | undefined

/**
 * Development on a phone in the same network: the app is opened as http://<computer>:5173, where
 * "127.0.0.1" would mean the phone itself. Then the local backend is reached on the computer's address.
 * Production builds always use the configured URL.
 */
export function resolveSupabaseUrl(value: string | undefined, pageHost: string, dev: boolean, pageOrigin = ''): string | undefined {
  if (!value || !dev) return value
  const local = /^(localhost|127\.0\.0\.1)$/
  // HTTPS on the phone (npm run dev:phone:https): the dev server proxies the backend on the same origin,
  // so the page stays secure and microphone and camera are allowed
  if (pageOrigin.startsWith('https://') && pageHost && !local.test(pageHost)) return pageOrigin
  try {
    const u = new URL(value)
    if (local.test(u.hostname) && pageHost && !local.test(pageHost)) {
      u.hostname = pageHost
      return u.toString().replace(/\/$/, '')
    }
  } catch {
    // keep the configured value
  }
  return value
}

const url = resolveSupabaseUrl(
  configured,
  typeof window === 'undefined' ? '' : window.location.hostname,
  import.meta.env.DEV,
  typeof window === 'undefined' ? '' : window.location.origin,
)
/** The backend address this page uses (also for Edge Functions, see lib/functions.ts). */
export const supabaseUrl = url || 'http://127.0.0.1:54321'
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isSupabaseConfigured = Boolean(url && anonKey)

// `||`, not `??`: an empty value in .env.local ("VITE_SUPABASE_ANON_KEY=") must not crash the app
// (createClient throws on an empty key); the login page then explains what is missing.
// Only the public anon/publishable key is used in the browser. RLS protects all data.
export const supabase = createClient(url || 'http://127.0.0.1:54321', anonKey || 'missing-anon-key', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  },
})
