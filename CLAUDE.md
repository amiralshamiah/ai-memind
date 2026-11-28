# Memind — instructions for Claude Code

Memind is a memory companion for people with early dementia and their families.
While the person is still well, it documents who they are (life story, people,
values, voice). Later it helps them remember with graded hints in their own
voice, and keeps the family and doctor informed.

The full product specification is in `docs/SPEC.md`. Read it before starting
any phase. Build one phase at a time, in the order of `docs/SPEC.md` §12.

## Non-negotiable principles

1. **The person decides while they are well.** Every data use needs an explicit,
   separate, revocable consent, recorded with date and actor. Later decisions
   are made by the guardian they chose, never silently by the system.
2. **No invented memories.** The patient only ever hears content tagged
   `remember` or `told`. Never `guess` or `unknown`. AI output that is not
   grounded in stored memories must not be shown to the patient.
3. **Least help that works.** Hints go from vague to specific. The answer comes last.
4. **Privacy by default.** EU hosting only. Minimal data. Strangers are never
   stored. Raw audio is deleted after transcription unless consented.
   Self-messages are hidden from family by default.
5. **Everything is auditable and deletable.** Every read of sensitive data,
   every AI call (purpose + provider, never content), every export and every
   consent change goes into the append-only audit log. A full delete removes
   database rows, storage files and the cloned voice at the provider.
6. **Not a diagnostic tool (v1).** No wording that diagnoses, scores disease
   or recommends treatment. See `docs/SPEC.md` §10.

## Stack

- Frontend: React 19 + TypeScript + Vite, installable PWA, Tailwind CSS v4,
  shadcn/ui, react-router, i18next (German only for now; keep all strings in
  `src/locales/de/*.json`, no hard-coded UI text).
- Backend: Supabase project in an EU region (Frankfurt): Postgres with
  Row Level Security on every table, Auth (email magic link + passkeys),
  Storage (private buckets), Edge Functions for AI and provider calls,
  pg_cron for nightly jobs, pgvector for semantic search.
- AI: behind one provider interface in `supabase/functions/_shared/ai/`
  (chat, embeddings, speech-to-text). Configure an EU-hosted provider.
  Never call AI providers from the browser.
- Voice cloning: ElevenLabs, only server-side, only with consent `voice_clone`.
- Tests: Vitest (unit), Playwright (e2e), pgTAP or SQL tests for RLS policies.

## Conventions

- UI language: German. Informal "du" for the patient, formal "Sie" in the
  family and doctor areas.
- Every table has `circle_id` and an RLS policy based on `circle_members`.
  Write an RLS test for every new table (allowed role reads, other roles do not).
- Secrets only in Supabase secrets / `.env.local`. Never commit keys.
- Server-side input validation with zod in every Edge Function.
- Accessibility: WCAG 2.2 AA; patient screens: min font 20px, tap targets ≥ 56px.
- Keep functions small; one feature folder per phase under `src/features/`.
- Seed script `supabase/seed.sql` creates the demo circle "Peter Brandt" with
  fictitious data. Never use real personal data in seeds or tests.

## Workflow per phase

1. Re-read the phase in `docs/SPEC.md` §12 and its acceptance criteria.
2. Write the migration (tables + RLS + tests) first, then functions, then UI.
3. Run `npm run lint`, `npm test`, `npm run test:e2e`, `supabase test db`.
4. Check the acceptance criteria one by one and report what passed.
5. Stop and ask before: changing the data model of an earlier phase, adding a
   new third-party data processor, or anything touching consent logic.

## Commands

- `npm run dev` — frontend
- `supabase start` / `supabase db reset` — local backend with seed
- `npm test`, `npm run test:e2e`, `supabase test db`
