# Processors (Auftragsverarbeiter)

Every third party that processes personal data for Memind. Required by docs/SPEC.md §9.1.
This list is also shown on the in-app privacy page (phase 1). Add a row **before** a new
processor is used, and ask first (CLAUDE.md "Stop and ask").

| Processor | Purpose | Data | Region | DPA (AVV) | Consent key | Since |
| --- | --- | --- | --- | --- | --- | --- |
| Supabase Inc. | Database, auth, file storage, server functions | All circle data | EU (Frankfurt, eu-central-1) | open — to sign before real users | `core_storage` | Phase 0 |
| Anthropic PBC (Claude Opus 5.5, Anthropic API) | Interview follow-ups, memory extraction, hints, constitution proposals | Interview text, questions, memories visible to family (for constitution proposals), sensitive topics, names of close people | **USA / global — not EU-only** (see below) | open — to sign before real users (SCCs) | `ai_processing` | Phase 3 |
| Embeddings and speech-to-text (to be chosen) | Semantic search, voice → text | Memory text, interview audio | to be decided | open | `ai_processing`, `interviews_audio` | not active (mock) |
| ElevenLabs Inc. (approved 2026-11-28) | Voice clone and text-to-speech | Voice samples (biometric, deleted at Memind after cloning unless `audio_keep`), hint steps and fixed game phrases; a pseudonymous label, never the name | **USA**; EU data residency (`api.eu.residency.elevenlabs.io`) under an enterprise contract | open — to sign before real users (SCCs) | `voice_clone` | Phase 8 (mock locally) |

No analytics, trackers, CDNs for fonts, or marketing services are used. The UI font
(Nunito Sans) is bundled with the app, not loaded from Google Fonts.

Local development uses the Supabase CLI stack on the developer's machine; no data leaves it.

## Deviation from SPEC §9.1 "EU only" (decision 2026-11-28)

The product owner chose Claude through the **Anthropic API directly** over the EU routes that were offered
(Amazon Bedrock EU inference profile, Google Vertex AI "eu" multi-region). The Anthropic API serves
`inference_geo` only as "us" or "global", so AI processing is **not limited to the EU**. Consequences:

- The consent text for `ai_processing` and the privacy page say so in plain German.
- Before real users: sign Anthropic's DPA with EU Standard Contractual Clauses, document a transfer
  impact assessment in the DSFA (health data of vulnerable persons), check data retention / request
  Zero Data Retention, and have the legal review confirm the choice.
- Switching to an EU route later is a configuration change in `_shared/ai/` (same Messages API via
  `@anthropic-ai/bedrock-sdk` or `@anthropic-ai/vertex-sdk`), not a rewrite.

## Current AI setup

- Chat: `AI_PROVIDER=anthropic` uses Claude Opus 5.5 (`_shared/ai/anthropic.ts`) with the secret
  `ANTHROPIC_API_KEY` set in Supabase (`supabase secrets set AI_PROVIDER=anthropic ANTHROPIC_API_KEY=...`).
  Local development and CI use `AI_PROVIDER=mock` (rules, nothing leaves the system).
- Embeddings and speech-to-text: still mock (`EMBED_PROVIDER`, `STT_PROVIDER`); Claude offers neither.
- Adding a provider means: a row above, an implementation behind the interface in `_shared/ai/`, the
  secret in Supabase, and the product owner's approval (CLAUDE.md "Stop and ask").

## Voice (phase 8)

- `VOICE_PROVIDER=elevenlabs` with the secret `ELEVENLABS_API_KEY` (and optionally `ELEVENLABS_BASE_URL`
  for EU data residency) set in Supabase. Local development and CI use `VOICE_PROVIDER=mock`, which keeps
  its "voices" in a local storage bucket so tests can prove deletion at the provider.
- The clone only ever speaks hint steps the server wrote, or the fixed "Bin das ich?" phrases. No
  endpoint speaks free text (deepfake risk).
- Revoking `voice_clone` blocks use in the same database transaction and deletes the voice at the
  provider through the `voice` function (also on full delete). A failed provider delete is audited and
  retried; the voice is never used again in between.
- Live check (opt-in, costs a few hundred characters): `NODE_USE_ENV_PROXY=1 ELEVENLABS_LIVE=1
  ELEVENLABS_API_KEY=... npx vitest run -c vitest.live.config.ts tests/live/elevenlabs.test.ts` clones a
  synthetic voice (an ElevenLabs premade voice reads the sample texts), speaks one phrase and deletes it.
  First run 2026-11-29: passed. It found that ElevenLabs answers 400 `voice_not_found` (not 404) for a
  voice that is already gone; the client now counts that as deleted, so retried deletions finish.
- Before real users: ElevenLabs DPA with SCCs, decide on EU data residency, and cover voice biometrics
  in the DSFA (§9.2).
