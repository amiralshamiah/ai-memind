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
  'Dieses Foto stammt aus dem Alltag eines Menschen mit Gedächtnisproblemen. Antworte nur mit JSON:',
  '{"description": "höchstens zwei sachliche Sätze: Ort und was zu sehen ist", "objects": [{"name": "Brille", "place": "auf dem Sideboard neben dem grünen Buch"}]}.',
  'In "objects" alle beweglichen Alltagsgegenstände, die man verlegen oder suchen könnte (z. B. Brille, Schlüssel, Telefon, Portemonnaie, Fernbedienung, Hörgerät, Tabletten, Zigaretten, Feuerzeug, Tasche, Jacke, Buch, Tasse), mit genauer Stelle. "name" ist das einfache Alltagswort, wie die Person es sagen würde ("Zigaretten", nicht "Tabakerzeugnis").',
  'Keine Namen, keine Vermutungen über Personen oder Gefühle. Deutsch.',
].join(' ')

function parseDescription(text: string): { description: string; objects: { name: string; place: string }[] } {
  try {
    const j = JSON.parse(text.replace(/^```(json)?|```$/g, '').trim()) as { description?: unknown; objects?: unknown }
    const objects = Array.isArray(j.objects)
      ? (j.objects as { name?: unknown; place?: unknown }[])
          .filter((o) => typeof o.name === 'string' && typeof o.place === 'string')
          .map((o) => ({ name: String(o.name).slice(0, 60), place: String(o.place).slice(0, 160) }))
          .slice(0, 8)
      : []
    return { description: typeof j.description === 'string' ? j.description.slice(0, 2000) : '', objects }
  } catch {
    return { description: text.slice(0, 2000), objects: [] }
  }
}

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
      const { description, objects } = parseDescription(res.text)
      await ctx.admin.from('ambient_segments').update({ description, objects }).eq('id', s.id)
      await auditAiCall(ctx.admin, s.circle_id, ctx.userId, 'ambient.describe', res.provider, res.model, res.usage)
      return json({ description, objects })
    } catch (err) {
      if (err instanceof AiUnavailable) return json({ description: null, reason: 'ai_unavailable' })
      throw err
    }
  }),
)
