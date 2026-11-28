import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

interface Status {
  API_URL: string
  ANON_KEY: string
  SERVICE_ROLE_KEY: string
}

let status: Status | undefined
export function stack(): Status {
  if (!status) {
    status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) as Status
  }
  return status
}

const opts = { auth: { persistSession: false, autoRefreshToken: false } }

export function admin(): SupabaseClient {
  return createClient(stack().API_URL, stack().SERVICE_ROLE_KEY, opts)
}

/** A real session through the magic-link flow (generated server-side, verified like a click). */
export async function signIn(email: string): Promise<SupabaseClient> {
  const a = admin()
  const { data, error } = await a.auth.admin.generateLink({ type: 'magiclink', email })
  if (error) throw error
  const client = createClient(stack().API_URL, stack().ANON_KEY, opts)
  const { error: vErr } = await client.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: 'magiclink' })
  if (vErr) throw vErr
  return client
}

/** A fresh, fictitious user. */
export async function newUser(name = 'Test Person'): Promise<{ id: string; email: string }> {
  const email = `it-${randomUUID().slice(0, 8)}@test.memind.test`
  const { data, error } = await admin().auth.admin.createUser({ email, email_confirm: true, user_metadata: { display_name: name } })
  if (error) throw error
  return { id: data.user.id, email }
}

/** Calls an Edge Function and returns status + JSON body (also for 4xx). */
export async function callFn(client: SupabaseClient, name: string, body: unknown) {
  const { data } = await client.auth.getSession()
  const res = await fetch(`${stack().API_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${data.session?.access_token ?? stack().ANON_KEY}`,
      apikey: stack().ANON_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, unknown> | null }
}
