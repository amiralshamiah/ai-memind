// A close person (or a minor's parent) grants or declines via their link (§6.2). No login: the token is the key.
// Declining deletes the photo immediately (storage objects can only be removed through the Storage API).
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { handle, HttpError, json } from '../_shared/http.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.object({
  token: z.string().min(20).max(100),
  granted: z.boolean(),
  decider_name: z.string().max(120).optional(),
})

const KNOWN = new Set(['link_not_found', 'link_expired', 'guardian_name_required'])

Deno.serve(
  handle(async (req) => {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
    rateLimit(`person-consent:${ip}`, 10, 60_000)
    let raw: unknown
    try {
      raw = await req.json()
    } catch {
      throw new HttpError(400, 'invalid_json')
    }
    const parsed = Body.safeParse(raw)
    if (!parsed.success) throw new HttpError(400, 'invalid_input')
    const { token, granted, decider_name } = parsed.data

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await admin.rpc('apply_person_consent', {
      p_token: token,
      p_granted: granted,
      p_decider_name: decider_name ?? null,
    })
    if (error) {
      if (KNOWN.has(error.message)) throw new HttpError(400, error.message)
      throw error
    }
    const row = (data as { person_id: string; circle_id: string; photo_path: string | null }[])[0]
    if (!row) throw new HttpError(400, 'link_not_found')

    if (!granted) {
      // remove everything in the person's photo folder, not only the current file
      const prefix = `${row.circle_id}/people/${row.person_id}`
      const bucket = admin.storage.from('photos')
      const { data: files } = await bucket.list(prefix, { limit: 1000 })
      const paths = (files ?? []).map((f) => `${prefix}/${f.name}`)
      if (row.photo_path && !paths.includes(row.photo_path)) paths.push(row.photo_path)
      if (paths.length) {
        const { error: rmError } = await bucket.remove(paths)
        if (rmError) throw rmError
      }
    }
    return json({ status: granted ? 'granted' : 'declined' })
  }),
)
