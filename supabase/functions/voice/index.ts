// Voice profile (§6.1 voice_clone, §12 phase 8): clone from the subject's samples, speak hint steps and the
// "Bin das ich?" phrases, delete at the provider. No action speaks free text.
import { z } from 'zod'
import { corsHeaders, handle, HttpError, json } from '../_shared/http.ts'
import { parseBody, requireConsents, requireManager, requireMember, requireUser, type Ctx } from '../_shared/context.ts'
import { writeAudit } from '../_shared/audit.ts'
import { auditAiCall } from '../_shared/ai/index.ts'
import { getVoiceProvider, purgeVoice, VOICE_PROVIDER } from '../_shared/voice/index.ts'
import { GAME_PHRASES } from '../_shared/voice/phrases.ts'
import { VoiceProviderError } from '../_shared/voice/types.ts'
import { rateLimit } from '../_shared/ratelimit.ts'

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('clone'), circle_id: z.string().uuid(), sample_paths: z.array(z.string().min(1).max(300)).min(1).max(5) }),
  z.object({ action: z.literal('speak_hint'), request_id: z.string().uuid(), level: z.number().int().min(1).max(10) }),
  z.object({ action: z.literal('speak_game'), circle_id: z.string().uuid(), phrase: z.number().int().min(0).max(GAME_PHRASES.length - 1) }),
  z.object({ action: z.literal('delete'), circle_id: z.string().uuid() }),
  z.object({ action: z.literal('purge'), circle_id: z.string().uuid() }),
])

const MAX_SAMPLE_BYTES = 10 * 1024 * 1024
const NO_USAGE = { inputTokens: 0, outputTokens: 0 }

function audio(bytes: Uint8Array, mimeType: string) {
  return new Response(bytes, {
    headers: { ...corsHeaders, 'Content-Type': mimeType, 'Cache-Control': 'no-store', 'X-Memind-AI-Voice': '1' },
  })
}

async function requireSubject(ctx: Ctx, circleId: string) {
  const m = await requireMember(ctx, circleId)
  if (m.role !== 'subject') throw new HttpError(403, 'not_allowed')
}

async function speak(ctx: Ctx, circleId: string, text: string, purpose: string) {
  const { data: v } = await ctx.admin.from('voice_profiles').select('provider, provider_voice_id, status').eq('circle_id', circleId).maybeSingle()
  if (!v || v.status !== 'ready' || !v.provider_voice_id) throw new HttpError(404, 'no_voice')
  const provider = getVoiceProvider(ctx.admin, v.provider)
  try {
    const out = await provider.speak(v.provider_voice_id, text)
    await auditAiCall(ctx.admin, circleId, ctx.userId, purpose, provider.name, provider.model, NO_USAGE, { characters: text.length })
    return audio(out.audio, out.mimeType)
  } catch {
    // the caller falls back to the device voice (§4)
    throw new HttpError(503, 'voice_unavailable')
  }
}

Deno.serve(
  handle(async (req) => {
    const ctx = await requireUser(req)
    rateLimit(`voice:${ctx.userId}`, 40, 60_000)
    const body = await parseBody(req, Body)

    switch (body.action) {
      case 'clone': {
        await requireSubject(ctx, body.circle_id) // biometric: only the person, while well
        await requireConsents(ctx, body.circle_id, ['core_storage', 'voice_clone'])
        const prefix = `${body.circle_id}/voice/`
        if (!body.sample_paths.every((p) => p.startsWith(prefix) && !p.includes('..'))) throw new HttpError(400, 'invalid_input')
        rateLimit(`voice-clone:${ctx.userId}`, 5, 60 * 60_000) // only real attempts count

        const samples = []
        for (const [i, path] of body.sample_paths.entries()) {
          const { data, error } = await ctx.admin.storage.from('audio').download(path)
          if (error || !data) throw new HttpError(400, 'sample_missing')
          if (data.size > MAX_SAMPLE_BYTES) throw new HttpError(400, 'sample_too_large')
          samples.push({ data: new Uint8Array(await data.arrayBuffer()), mimeType: data.type || 'audio/webm', filename: `sample-${i + 1}.${(data.type || 'audio/webm').includes('mp4') ? 'm4a' : 'webm'}` })
        }

        // a new recording replaces the old voice: delete that one at the provider first
        await purgeVoice(ctx.admin, body.circle_id, ctx.userId)

        const provider = getVoiceProvider(ctx.admin, VOICE_PROVIDER())
        let voiceId: string
        try {
          // pseudonymous label: the provider never gets the person's name
          ;({ voiceId } = await provider.cloneVoice(`memind-${body.circle_id.slice(0, 8)}`, samples))
        } catch (err) {
          if (err instanceof VoiceProviderError || err instanceof Error) throw new HttpError(503, 'voice_unavailable')
          throw err
        }
        const { data: consent } = await ctx.admin
          .from('consent_events')
          .select('id')
          .eq('circle_id', body.circle_id)
          .eq('key', 'voice_clone')
          .eq('granted', true)
          .order('created_at', { ascending: false })
          .limit(1)
          .single()
        const { data: keep } = await ctx.admin.from('consents_current').select('granted').eq('circle_id', body.circle_id).eq('key', 'audio_keep').maybeSingle()
        const keepSamples = Boolean(keep?.granted)
        // raw audio is deleted once it has served its purpose, unless audio_keep (§1 principle 4)
        if (!keepSamples) await ctx.admin.storage.from('audio').remove(body.sample_paths)
        const { error } = await ctx.admin.from('voice_profiles').insert({
          circle_id: body.circle_id,
          provider: provider.name,
          provider_voice_id: voiceId,
          consent_event_id: consent?.id ?? null,
          sample_paths: keepSamples ? body.sample_paths : [],
        })
        if (error) {
          await provider.deleteVoice(voiceId).catch(() => undefined)
          throw new HttpError(500, 'internal')
        }
        await auditAiCall(ctx.admin, body.circle_id, ctx.userId, 'voice.clone', provider.name, provider.model, NO_USAGE, { samples: samples.length })
        return json({ status: 'ready', samples_kept: keepSamples })
      }

      case 'speak_hint': {
        const { data: r } = await ctx.admin.from('hint_requests').select('circle_id, level, steps').eq('id', body.request_id).maybeSingle()
        if (!r) throw new HttpError(404, 'not_found')
        await requireSubject(ctx, r.circle_id) // patient mode runs in the subject's session
        await requireConsents(ctx, r.circle_id, ['core_storage', 'voice_clone'])
        const { data: usable } = await ctx.admin.rpc('voice_usable', { p_circle_id: r.circle_id })
        if (!usable) throw new HttpError(403, 'voice_not_usable')
        const steps = (r.steps ?? []) as { level: number; text: string }[]
        // only a step the patient has already reached
        const step = steps.find((s) => s.level === body.level)
        if (!step || body.level > r.level) throw new HttpError(400, 'invalid_input')
        return await speak(ctx, r.circle_id, step.text, 'voice.tts.hint')
      }

      case 'speak_game': {
        await requireSubject(ctx, body.circle_id)
        await requireConsents(ctx, body.circle_id, ['core_storage', 'voice_clone'])
        return await speak(ctx, body.circle_id, GAME_PHRASES[body.phrase]!, 'voice.tts.game')
      }

      case 'delete':
      case 'purge': {
        // subject or active guardian (§3 "R W (delete)"); "purge" runs after revoking voice_clone and only deletes then
        requireManager(await requireMember(ctx, body.circle_id))
        if (body.action === 'purge') {
          const [{ data: v }, { data: c }] = await Promise.all([
            ctx.admin.from('voice_profiles').select('status').eq('circle_id', body.circle_id).maybeSingle(),
            ctx.admin.from('consents_current').select('granted').eq('circle_id', body.circle_id).eq('key', 'voice_clone').maybeSingle(),
          ])
          if (!v || (v.status !== 'deleting' && c?.granted)) return json({ deleted: false })
        }
        try {
          return json({ deleted: await purgeVoice(ctx.admin, body.circle_id, ctx.userId) })
        } catch {
          await writeAudit(ctx.admin, { circle_id: body.circle_id, actor_user_id: ctx.userId, action: 'voice.delete_failed', details: {} })
          throw new HttpError(503, 'voice_unavailable')
        }
      }
    }
  }),
)
