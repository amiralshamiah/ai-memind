// PROTOTYP – nur intern: Begleitmodus (docs/prototype-companion.md).
//  digest   – turns unprocessed segments of the day's protocol into memories (source 'ambient', trust 'told')
//  describe – describes a photo of the surroundings with Claude (when connected); the mock has no vision
import { z } from 'zod'
import { handle, HttpError, json } from '../_shared/http.ts'
import { parseBody, requireConsents, requireMember, requireUser } from '../_shared/context.ts'
import { auditAiCall, getProvider } from '../_shared/ai/index.ts'
import { AiUnavailable } from '../_shared/ai/types.ts'
import { digest } from '../_shared/ambient/run.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('digest'), circle_id: z.string().uuid() }),
  z.object({ action: z.literal('describe'), segment_id: z.string().uuid() }),
])

const DESCRIBE = [
  'Beschreibe kurz und sachlich auf Deutsch, was auf diesem Foto aus dem Alltag eines Menschen zu sehen ist.',
  'Nenne den Ort und auffällige Gegenstände, besonders wo etwas liegt (z. B. Brille, Schlüssel, Telefon).',
  'Keine Namen, keine Vermutungen über Personen oder Gefühle. Höchstens zwei Sätze.',
].join(' ')

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`ambient:${ctx.userId}`, 60, 60_000)
    const body = await parseBody(req, Body)

    if (body.action === 'digest') {
      await requireMember(ctx, body.circle_id, ['subject', 'family'])
      await requireConsents(ctx, body.circle_id, ['core_storage'])
      return json(await digest(ctx.admin, body.circle_id, ctx.userId))
    }

    const { data: s } = await ctx.admin.from('ambient_segments').select('id, circle_id, kind, storage_path, description').eq('id', body.segment_id).maybeSingle()
    if (!s || s.kind !== 'photo' || !s.storage_path) throw new HttpError(404, 'not_found')
    await requireMember(ctx, s.circle_id, ['subject'])
    await requireConsents(ctx, s.circle_id, ['core_storage', 'ai_processing'])
    const provider = getProvider()
    if (!provider.describeImage) return json({ description: null, reason: 'no_vision' })
    if (s.description) return json({ description: s.description })
    const { data: file } = await ctx.admin.storage.from('photos').download(s.storage_path)
    if (!file) throw new HttpError(404, 'not_found')
    try {
      const res = await provider.describeImage(new Uint8Array(await file.arrayBuffer()), file.type || 'image/jpeg', DESCRIBE)
      const description = res.text.slice(0, 2000)
      await ctx.admin.from('ambient_segments').update({ description }).eq('id', s.id)
      await auditAiCall(ctx.admin, s.circle_id, ctx.userId, 'ambient.describe', res.provider, res.model, res.usage)
      return json({ description })
    } catch (err) {
      if (err instanceof AiUnavailable) return json({ description: null, reason: 'ai_unavailable' })
      throw err
    }
  }),
)
