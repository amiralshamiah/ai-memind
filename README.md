# Memind

A memory companion for people with early dementia and their families.
Product specification: [`docs/SPEC.md`](docs/SPEC.md). Rules for contributors and Claude Code: [`CLAUDE.md`](CLAUDE.md).

> Memind unterstützt Menschen und ihre Familien im Alltag beim Erinnern und Dokumentieren der
> Lebensgeschichte. Memind stellt keine Diagnosen, misst keinen Krankheitsverlauf und gibt keine
> Behandlungsempfehlungen.

## Stack

React 19 · TypeScript · Vite (PWA) · Tailwind CSS v4 · shadcn/ui · react-router · i18next (de) ·
Supabase (Postgres + RLS, Auth, Storage, Edge Functions) · Vitest · Playwright · pgTAP

## Getting started

Requirements: Node 22+, Docker.

```bash
npm install
npm run functions:install   # Edge Function dependencies (supabase/functions/node_modules)
npx supabase start          # local Postgres, Auth, Storage, Edge Functions, Mailpit (first run pulls images)
npx supabase db reset       # applies migrations and seeds the demo circle "Peter Brandt"
cp .env.example .env.local  # then paste API URL and anon/publishable key from `npx supabase status`
npm run dev                 # http://localhost:5173
```

### On a phone (same Wi-Fi)

`npm run dev:phone` prints a `Network:` address such as `http://192.168.1.20:5173`. Open it on the phone,
request the sign-in mail, and type the 6-digit code from the mail (Mailpit: `http://192.168.1.20:54324`).
In development the app reaches the local backend on the computer's address by itself.

Microphone and camera (Begleitmodus) need a secure page on the phone: `npm run dev:phone:https` serves
`https://<computer>:5173` with a local certificate (created once with `openssl`, kept in `.cert/`, not
committed) and passes the backend through the same address. Accept the certificate warning once on the phone.

### Demo logins (fictitious, local only)

Sign in with one of these addresses, then open the mail in Mailpit at http://127.0.0.1:54324 and use the link or the 6-digit code.

| E-mail | Role | Lands in |
| --- | --- | --- |
| `peter.brandt@demo.memind.test` | subject | Mein Memind (+ Erinnerungsmodus) |
| `julia.brandt@demo.memind.test` | family, guardian | Familie |
| `thomas.brandt@demo.memind.test` | family | Familie |
| `dr.keller@demo.memind.test` | doctor | Ärztlicher Bereich |

Patient-mode PIN for Peter's device: `2468`. Julia is the chosen guardian (not yet active:
it needs the doctor's and Thomas's confirmation).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Frontend dev server |
| `npm run lint` | ESLint + TypeScript |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | E2E tests (Playwright) against a production build + local Supabase |
| `npx supabase test db` | RLS tests (pgTAP) in `supabase/tests/database` |
| `npm run test:integration` | Edge Functions and RPCs against the local stack (`tests/integration`) |
| `npm run icons` | Regenerate PWA icons from `scripts/generate-icons.mjs` |

E2E resets the local database to the seed before each run (skip with `E2E_SKIP_DB_RESET=1`).
It needs a Playwright Chromium (`npx playwright install chromium`), or point
`PW_CHROMIUM_PATH` at an existing Chromium binary.

## AI (Claude)

Memind uses **Claude Opus 5.5 through the Anthropic API** for interview follow-ups and memory
extraction (`supabase/functions/_shared/ai/anthropic.ts`). Locally and in CI the Edge Functions run with
`AI_PROVIDER=mock` (rules, nothing leaves the machine). On the hosted project:

```bash
npx supabase secrets set AI_PROVIDER=anthropic ANTHROPIC_API_KEY=sk-ant-...
```

The key lives only in Supabase secrets, never in the browser or the repository. Processing by the
Anthropic API is not limited to the EU; see `docs/processors.md` for what this means before real users.

## Layout

```
src/
  components/ui/     shadcn/ui primitives
  features/          one folder per feature/area (auth, circles, shell, subject, family, doctor, patient)
  locales/de/        all UI text (no hard-coded strings)
supabase/
  migrations/        schema + RLS
  seed.sql           demo circle (fictitious)
  functions/         Edge Functions (_shared/ai: provider interface, mock provider)
  tests/database/    pgTAP RLS tests
e2e/                 Playwright tests
docs/                SPEC.md, processors.md
```

## Status

- [x] Phase 0 — project setup (local Supabase; hosted EU project still to be created)
- [x] Phase 1 — circle, roles, consents, audit (AI provider: mock until an EU provider is chosen)
- [x] Phase 2 — close people (consent links incl. minors via parent, late people without link)
- [x] Phase 3 — biography interviews (rules-based test mode until an EU AI provider is chosen)
- [x] Phase 4 — memory library (search: test-mode embeddings until an embedding provider is chosen)
- [x] Phase 5 — patient mode and hint ladder (questions typed until speech-to-text is chosen)
- [x] Phase 6 — family area (notifications in-app; email/push need a provider)
- [x] Phase 7 — personality constitution (proposals with evidence, weekly review, the twin reads confirmed rules only)
- [x] Phase 8 — voice and digital twin (ElevenLabs behind one interface, mock locally; twin answers always labelled)
- [x] Phase 9 — doctor area and reports (counts only, §10 wording checklist tested, PDF on request, not stored)
- [x] Phase 10 — legacy and sealed box (will confirmed while well; death reported by the guardian, two confirmations; sealed messages enforced by RLS)
- [x] Prototype (internal only) — Begleitmodus: recording, recognition of close people, day protocol, automatic answers (docs/prototype-companion.md)
- [x] Phase 11 — adaptive patient mode, nightly job (idempotent, tested), archive/retention, drift check

## Nightly job (phase 11)

`pg_cron` calls `public.nightly_tick()` every hour; at 02:00 Europe/Berlin it calls the Edge Function
`nightly` with the service role key. It reads the URL and key from Supabase Vault — set them once in the
hosted project (SQL editor), never in a migration or the repository:

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1', 'memind_functions_url');
select vault.create_secret('<service role key>', 'memind_service_role_key');
```

Without these secrets (local development) the tick does nothing. To run the night by hand for one circle:
`POST /functions/v1/nightly {"circle_id": "...", "day": "YYYY-MM-DD"}` as the subject or active guardian.
Per circle and day it is idempotent: a second run leaves everything as it was (tested).
