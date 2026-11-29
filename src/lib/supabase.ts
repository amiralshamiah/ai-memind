import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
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
