import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"
import { HttpError } from './http.ts'

export type Role = 'subject' | 'family' | 'doctor'

export interface Ctx {
  userId: string
  /** Acts as the user: RLS applies. */
  user: SupabaseClient
  /** Service role: only inside Edge Functions (§9.1). */
  admin: SupabaseClient
}

const url = () => Deno.env.get('SUPABASE_URL')!
const anonKey = () => Deno.env.get('SUPABASE_ANON_KEY')!
const serviceKey = () => Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

/** Step 1 of every function (§4): verify the JWT. */
export async function requireUser(req: Request): Promise<Ctx> {
  const auth = req.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) throw new HttpError(401, 'not_authenticated')
  const user = createClient(url(), anonKey(), {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await user.auth.getUser(auth.slice(7))
  if (error || !data.user) throw new HttpError(401, 'not_authenticated')
  const admin = createClient(url(), serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } })
  return { userId: data.user.id, user, admin }
}

export async function parseBody<T extends z.ZodTypeAny>(req: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    throw new HttpError(400, 'invalid_json')
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) throw new HttpError(400, 'invalid_input')
  return parsed.data
}

export interface Membership {
  role: Role
  isGuardian: boolean
  guardianActive: boolean
}

/** Step 2: load the membership. */
export async function requireMember(ctx: Ctx, circleId: string, roles?: Role[]): Promise<Membership> {
  const { data } = await ctx.admin
    .from('circle_members')
    .select('role, is_guardian')
    .eq('circle_id', circleId)
    .eq('user_id', ctx.userId)
    .maybeSingle()
  if (!data) throw new HttpError(403, 'not_a_member')
  const { data: g } = await ctx.admin.from('guardianship').select('active, guardian_user_id').eq('circle_id', circleId).maybeSingle()
  const m: Membership = {
    role: data.role as Role,
    isGuardian: Boolean(data.is_guardian),
    guardianActive: Boolean(g?.active && g.guardian_user_id === ctx.userId),
  }
  if (roles && !roles.includes(m.role)) throw new HttpError(403, 'not_allowed')
  return m
}

/** Subject, or the active guardian (§6.3). */
export function requireManager(m: Membership): 'subject' | 'guardian' {
  if (m.role === 'subject') return 'subject'
  if (m.guardianActive) return 'guardian'
  throw new HttpError(403, 'not_allowed')
}

/** Step 3: check the consents server-side (§6.1). */
export async function requireConsents(ctx: Ctx, circleId: string, keys: string[]) {
  const { data, error } = await ctx.admin.from('consents_current').select('key, granted').eq('circle_id', circleId).in('key', keys)
  if (error) throw new HttpError(500, 'internal')
  for (const key of keys) {
    if (!data?.find((r) => r.key === key && r.granted)) throw new HttpError(403, 'consent_required', { consent: key })
  }
}

/** Export, delete and decisions on behalf need a fresh sign-in (§9.1). */
export async function requireRecentAuth(ctx: Ctx) {
  const { data, error } = await ctx.user.rpc('auth_recent', { p_minutes: 10 })
  if (error || data !== true) throw new HttpError(401, 'reauth_required')
}
