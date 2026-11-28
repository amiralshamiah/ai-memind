# Memind — product specification

Version 1.0 · 2026-11-28 · UI language: German · Target: web app (PWA), phone first

---

## 1. Product overview

**Problem.** People with dementia slowly lose their memories, and their families
lose the person with them. Today's reminders (alarms, notes) are cold, and they
hand over the answer at once, so the brain is not exercised.

**Solution.** Memind has two halves:

1. **Documentation while the person is well** (about two months, measured by
   coverage, not time): daily voice interviews about their life, a map of the
   people around them, a "personality constitution" of their values and habits,
   self-recorded messages, and a cloned voice.
2. **Support when memory fades**: the person taps one button and asks. Memind
   answers with graded hints, ideally in their own voice, from vague to
   specific, so that they remember by themselves. Family and doctor follow
   along in their own areas.

**One sentence for the team:** a memory that works like the brain, not the brain itself.

**v1 is a web app.** Smart glasses, face recognition, location tracking and
fall detection are out of scope (§13).

---

## 2. Users and roles

| Role | Who | Notes |
| --- | --- | --- |
| `subject` | The person Memind is about | Owner of the circle. While capable, full control. |
| `patient mode` | The same person, later | Not a separate account: a simplified UI mode of the subject's account, usually on a paired device. Settings locked behind a family PIN. |
| `family` | Relatives, close friends | Invited by the subject. One family member can be the guardian. |
| `guardian` | A family member chosen by the subject | Flag on a family membership. Takes over the subject's decisions once guardianship is activated (§6.3). |
| `doctor` | Treating physician | Invited by subject or guardian. Sees reports only. |

A **circle** = one subject + their members. A user can belong to several
circles (e.g. a daughter in her father's and her mother's circle).

---

## 3. Permission matrix

`R` read · `W` write · `—` none · `own` only own entries · `vis` only memories not hidden from family

| Data | subject | patient mode | family | guardian (active) | doctor |
| --- | --- | --- | --- | --- | --- |
| Circle settings, members, invites | R W | — | R | R W | — |
| Consents | R W | — | R | R W (flagged "on behalf") | — |
| Guardianship | R W | — | R | R | R W (confirm step only) |
| Sensitive topics | R W | — | R W | R W | R |
| Close people | R W | R (granted consent only) | R W | R W | — |
| Interviews + transcripts | R W | — | — | R | — |
| Memories | R W | via hints only | R vis, W own | R vis, W own | — |
| Self-messages | R W | via hints only | R if not hidden | R if not hidden | — |
| Constitution | R W | — | R | R | — |
| Hint requests | R | R W | R | R | — |
| Medications, appointments | R W | R | R W | R W | R |
| Reports | R | — | R | R | R + notes |
| Voice profile | R W (delete) | — | — | R W (delete) | — |
| Legacy will, sealed box | R W | — | sealed: only at open date | R | — |
| Audit log | R | — | R own actions | R | R own actions |
| Export / full delete | W | — | — | W | — |

Every row is enforced by RLS policies, not only by the UI.

---

## 4. Architecture

```
Browser (PWA, React)                 Supabase EU (Frankfurt)
 ├─ subject / family / doctor UI ──▶ Postgres + RLS (+ pgvector, pg_cron)
 ├─ patient mode UI                  Storage (private buckets: photos, audio)
 └─ MediaRecorder (audio)            Edge Functions
                                       ├─ ai/ (chat, embed, stt)  ──▶ EU AI provider
                                       ├─ voice/ (clone, tts)     ──▶ ElevenLabs (consent)
                                       ├─ jobs/nightly            (pg_cron 02:00 local)
                                       └─ export / delete
```

- The browser never holds provider keys and never talks to AI providers.
- Every Edge Function: verify JWT → load membership → check role + consent →
  do work → write audit row.
- Audio: record in browser (webm/opus or mp4/aac), upload to private bucket,
  transcribe in an Edge Function, then delete the audio unless consent
  `audio_keep` is granted.
- TTS for patient hints: cloned voice if `voice_clone` granted and voice exists,
  otherwise browser `speechSynthesis` (de-DE).

---

## 5. Data model (Postgres)

All tables: `id uuid pk default gen_random_uuid()`, `created_at timestamptz default now()`,
and `circle_id uuid not null references circles` unless stated. Soft delete is
not used: deletion is real.

```sql
-- identity
profiles(user_id uuid pk references auth.users, display_name text, locale text default 'de')

-- circles and members
circles(subject_user_id uuid, subject_name text, nickname text, birth_year int,
        disease_stage text check (disease_stage in ('well','early','moderate','advanced')) default 'well',
        patient_pin_hash text, is_demo bool default false)
circle_members(circle_id, user_id, role text check (role in ('subject','family','doctor')),
        is_guardian bool default false, invited_by uuid, joined_at timestamptz,
        unique(circle_id, user_id))
invites(circle_id, role text, is_guardian bool, token_hash text unique, email text null,
        expires_at timestamptz, accepted_by uuid null, created_by uuid)

-- consent (append-only events; current state = latest event per key)
consent_events(circle_id, key text, granted bool, actor_user_id uuid,
        on_behalf bool default false, note text)
-- view: consents_current(circle_id, key, granted, at, actor_user_id, on_behalf)

guardianship(circle_id pk, guardian_user_id uuid, active bool default false,
        activated_at timestamptz, doctor_confirmed_by uuid, doctor_confirmed_at timestamptz,
        family_confirmed_by uuid, family_confirmed_at timestamptz)

sensitive_topics(circle_id, topic text, mode text check (mode in ('never','gentle')),
        gentle_reply text, embedding vector(1024), created_by uuid)

-- people
close_people(circle_id, name text, relation text, photo_path text,
        consent_status text check (consent_status in ('pending','granted','declined')) default 'pending',
        consent_token_hash text, consent_at timestamptz, notes text,
        knowledge_strength real default 0, created_by uuid)

-- documentation
interviews(circle_id, life_area text, started_at timestamptz, ended_at timestamptz)
interview_turns(interview_id uuid references interviews on delete cascade, circle_id,
        speaker text check (speaker in ('ai','subject')), text text, audio_path text null)

memories(circle_id, title text, summary text, quote text, place text, when_text text,
        life_area text, feeling text, intensity real check (intensity between 0 and 1),
        source text check (source in ('interview','subject','family','self_message')),
        source_user_id uuid, interview_id uuid null,
        trust_tag text check (trust_tag in ('remember','told','guess','unknown')),
        hidden_from_family bool default false, pinned bool default false,
        repetitions int default 0, last_recalled_at timestamptz, strength real default 1,
        archived bool default false, embedding vector(1024))
memory_people(memory_id uuid references memories on delete cascade, person_id uuid references close_people on delete cascade)

self_messages(circle_id, title text, audio_path text, transcript text,
        hidden_from_family bool default true)

constitution_rules(circle_id, text text, evidence_memory_ids uuid[],
        status text check (status in ('proposed','confirmed','rejected','not_always')),
        reviewed_at timestamptz)

-- support
hint_requests(circle_id, kind text check (kind in ('question','person','evening')),
        question_text text, person_id uuid null, memory_id uuid null,
        level int default 0, max_level int, steps jsonb default '[]',
        status text check (status in ('thinking','open','gentle','unknown','error','closed')),
        remembered_at_level int null, closed_at timestamptz)
review_queue(circle_id, memory_id uuid null, person_id uuid null, due_at timestamptz, interval_days real)

medications(circle_id, name text, dose text, times time[], notes text, active bool default true)
medication_events(circle_id, medication_id uuid, due_at timestamptz, confirmed_at timestamptz null, confirmed_by uuid null)
appointments(circle_id, title text, kind text check (kind in ('visit','doctor','other')),
        person_id uuid null, starts_at timestamptz, notes text)

daily_summaries(circle_id, day date, people_met int, hints_used int, mood text, text text, unique(circle_id, day))
reports(circle_id, period text check (period in ('week','month')), period_start date,
        data jsonb, pdf_path text null)
doctor_notes(circle_id, report_id uuid, author_user_id uuid, text text)

-- voice and legacy
voice_profiles(circle_id pk, provider text default 'elevenlabs', provider_voice_id text,
        consent_event_id uuid references consent_events, sample_paths text[])
legacy_wills(circle_id pk, option text check (option in ('delete','archive','twin')),
        allowed_user_ids uuid[], twin_months int default 12, confirmed_at timestamptz)
sealed_messages(circle_id, recipient_user_id uuid null, recipient_name text, title text,
        open_on date null, occasion text null, text text null, audio_path text null, opened_at timestamptz null)

-- audit (append-only: no UPDATE/DELETE policy for anyone; deleted only by full circle delete)
audit_log(circle_id, actor_user_id uuid null, action text, target_table text null,
        target_id uuid null, details jsonb, at timestamptz default now())
```

Indexes: `memories using hnsw (embedding vector_cosine_ops)`, `(circle_id, created_at)`
on every list table, `audit_log (circle_id, at desc)`.

Embedding dimension depends on the chosen provider; keep it in one constant.

---

## 6. Consents and guardianship

### 6.1 Consent keys

Each is shown separately, in plain German, with what is stored, where, and by whom.

| key | Default | Required for | Third party |
| --- | --- | --- | --- |
| `core_storage` | off | everything (app unusable without) | Supabase (EU) |
| `ai_processing` | off | interviews, hints, constitution, summaries | AI provider (name it) |
| `interviews_audio` | off | voice interviews (otherwise typing only) | AI provider (speech-to-text) |
| `audio_keep` | off | keeping raw interview audio after transcription | — |
| `voice_clone` | off | cloned voice in hints | ElevenLabs (name country) |
| `family_access` | off | family sees memories (still filtered by `hidden_from_family`) | — |
| `doctor_reports` | off | doctor sees reports | — |
| `legacy` | off | legacy mode after death | — |

Rules:
- Granting and revoking are both one tap, and both write a `consent_events` row.
- Revoking stops the processing immediately. Revoking `voice_clone` deletes the
  voice at the provider and `voice_profiles`. Revoking `audio_keep` deletes kept audio.
- The consent page shows history per key: who, when, on behalf or not.
- Every Edge Function checks the required consent server-side before working.

### 6.2 Consent of close people

Adults added as close people get a link (token, 30-day expiry, single-use per
decision but changeable later via a new link). The page explains what is
stored and lets them grant or decline. Until `granted`:
- their photo is not shown in patient mode and not used in hints;
- declining deletes the photo immediately.
No voice samples of close people are collected in v1.

### 6.3 Guardianship

- While well, the subject picks a guardian from family members.
- Activation needs two confirmations: the doctor (in the doctor area) and one
  family member other than the guardian. Both are logged.
- After activation: the guardian can change consents (`on_behalf = true`),
  manage members and trigger export/delete. Consents may not be widened beyond
  what the subject granted, unless the subject explicitly allowed it in a
  "decisions for later" form (store as consent note).
- The subject's own consent screen stays readable to them.

Legal note for the team: German guardianship (Betreuung, Vorsorgevollmacht) has
formal rules. The app records confirmations, it does not create legal authority.
Show this in the UI and have it reviewed by a lawyer.

---

## 7. Core algorithms

### 7.1 Interview engine

- One session per day, about 10 minutes, voice first, typing as fallback.
- Life areas: Kindheit, Familie, Schule, Arbeit, Freundschaften, Wohnorte,
  Entscheidungen, Werte und Glaube, Gewohnheiten, Geschmack (Essen, Musik).
- Choose the area with the lowest coverage (number of memories), or follow up
  on a story from the previous session.
- After each subject answer, the AI asks one short follow-up (a scene, a
  person, a place, a feeling). If sadness is detected in the text, slow down,
  acknowledge, offer to change the subject, and offer to add a sensitive topic.
- At session end: extract memories (§8.3), link people, update coverage.

### 7.2 Memory strength

```
S = (1 + r) · (1 + e) · exp(-t / τ)
```
`r` = repetitions (successful self-recalls and confirmed re-tellings),
`e` = intensity 0–1, `t` = days since last recall, `τ` = 30 (tune later).
- `S < 0.2` → `archived = true` (not used in hints, still searchable).
- Archived for > 365 days and not pinned → deleted by the nightly job.
- Never auto-deleted: `source in ('interview','self_message')`, pinned items.

### 7.3 Hint ladder

Levels (max 5 for memories/questions, 4 for people):

| Level | Content | Example |
| --- | --- | --- |
| 1 | Distant context | "Das war in deiner Zeit an der Schule …" |
| 2 | Close context | "Er saß jeden Morgen neben dir …" |
| 3 | First sound | "Sein Name beginnt mit Mi …" |
| 4 | Picture or self-message | photo of the person / own recording |
| 5 | Full answer | "Das ist Michael, dein Schulfreund." |

- Start level per memory = (level that worked last time) − 1, minimum 1.
- Wait time between levels: default 8 s, configurable 5–20 s by family.
- "Ich erinnere mich" at level L → `remembered_at_level = L`.
  If L ≤ max−1: `repetitions += 1`, `last_recalled_at = now`.
  If the full answer was needed: no strength increase; add to `review_queue`.
- Hints only from `trust_tag in ('remember','told')` and people with consent `granted`.
- Sensitive topic match (§7.5): mode `never` → no hint, show `gentle_reply`;
  mode `gentle` → max level 3, softer wording, no full answer unless asked twice.

### 7.4 Evening review (spaced retrieval)

- Items from `review_queue` due today, max 5 per evening.
- Intervals after each review: 4 h → 1 d → 3 d → 7 d → 14 d; a failed review
  resets to 1 d.
- Same ladder as §7.3.

### 7.5 Sensitive topic matching

Semantic, not keyword: embed the topic once; for every hint candidate and every
question, compute cosine similarity against topic embeddings; ≥ 0.80 counts as
a match (tune with test cases). Also pass topics to the AI as a constraint.
Add test cases such as topic "Tod seiner Frau" vs. memory "Als Anna starb".

### 7.6 Nightly job ("digitales Schlafen", 02:00 Europe/Berlin)

Per circle: merge near-duplicate memories of the same day (similarity ≥ 0.92,
same people), link related memories, recompute strength and archive, propose
new constitution rules (never confirm them), write `daily_summaries`, prepare
hints for tomorrow's appointments (the visitor's person card), apply retention
rules, write audit rows.

### 7.7 Drift check (phase 11)

At constitution confirmation, store 20 fixed questions with the subject's own
answers. Monthly, the twin answers the same questions; compare with an AI judge
on a 0–1 similarity scale. Below 0.7 → alert family, show the diff.

---

## 8. AI rules

### 8.1 General

- All prompts in `supabase/functions/_shared/ai/prompts/`, versioned, with tests.
- Output language German; patient output: short sentences, max 20 words each,
  "du", warm, no medical advice, never "you forgot again".
- Structured outputs (JSON schema) for every extraction.
- Log every call to `audit_log` with purpose, provider, model, token counts.
  Never log content.
- Timeouts and fallbacks: on AI failure the patient sees a calm fixed text
  ("Ich finde gerade nichts dazu. Frag gern später noch einmal.").

### 8.2 Grounding for patient answers

Input to the model: the question, retrieved memories (only `remember`/`told`,
not archived, top 8 by similarity × strength), close people with consent,
today's appointments, sensitive topics. Instruction: answer only from the
given items, return `{ "found": false }` if they do not contain the answer,
and produce the ladder steps as JSON. The server validates that every step
references at least one given item id; otherwise discard.

### 8.3 Memory extraction (after an interview)

JSON array of `{title, summary, quote, place, when_text, life_area, feeling, intensity, people[]}`.
Quote must be a verbatim substring of the transcript (validate server-side).
`trust_tag = 'remember'`, `source = 'interview'`. People are matched to
`close_people` by name or proposed as new (subject confirms).

### 8.4 Constitution

Proposes rules like "Beginnt mit einem Witz, wenn er nervös ist" with evidence
ids. Only the subject (or guardian, flagged) can confirm. The twin uses only
confirmed rules.

### 8.5 Digital twin (phase 8)

Answers in the subject's style using confirmed rules + memories + verbatim
quotes. Every answer carries a trust label: "Ich erinnere mich" (remember),
"Man hat mir erzählt" (told), "Ich vermute" (guess, never shown in patient
mode), "Das weiß ich nicht". The UI always states that this is an AI copy.
The twin never makes decisions for the subject.

---

## 9. Privacy, security, compliance

### 9.1 Technical measures

- Hosting and processing in the EU only; list every processor in the app's
  privacy page and in `docs/processors.md` with region and DPA (AVV) status.
- RLS on every table; service role only in Edge Functions.
- Private storage buckets, signed URLs with ≤ 5 min lifetime.
- Encryption at rest (provider) + TLS; no sensitive data in logs, URLs or analytics.
- No third-party analytics or trackers. No marketing cookies.
- Auth: magic link + optional passkey; session timeout 30 days, re-auth for
  export, delete, consent changes on behalf.
- Rate limits on Edge Functions.
- Retention: raw audio deleted after transcription (unless `audio_keep`),
  hint request details after 180 days (keep aggregates), archived memories per §7.2.
- Export: one JSON + media zip for the circle (subject or active guardian).
- Full delete: rows, storage objects, provider voice; then a final audit entry
  stored outside the circle (who deleted, when, no content).

### 9.2 Documents to prepare (not code, but required before real users)

- Data protection impact assessment (DSFA, Art. 35 GDPR): health data +
  voice biometrics + vulnerable persons → required.
- Records of processing activities (Art. 30).
- Privacy notice in plain German, and an easy-language version for the subject.
- DPAs (AVV) with Supabase, the AI provider, ElevenLabs.
- Legal basis: explicit consent (Art. 9(2)(a) GDPR); review the guardianship
  flow with a lawyer.
- If doctors use the doctor area: § 203 StGB confidentiality obligations for
  all processors.
- Later, if sold through statutory health insurance or used in practices:
  BSI C5 Type 2 (§ 393 SGB V) and ISO 27001; plan the infrastructure for it.

### 9.3 Security tests

- RLS tests for every table and role (§3).
- E2E: a family member cannot read hidden memories, a doctor cannot read
  memories, patient mode cannot open settings without PIN.
- Token pages (invites, people consent) do not leak data beyond the minimum.

---

## 10. Medical device and AI Act boundaries (v1)

**Intended purpose (write exactly this into the app and docs):**
"Memind unterstützt Menschen und ihre Familien im Alltag beim Erinnern und
Dokumentieren der Lebensgeschichte. Memind stellt keine Diagnosen, misst keinen
Krankheitsverlauf und gibt keine Behandlungsempfehlungen."

Therefore in v1:
- No speech biomarkers, no cognitive scores, no "decline" charts.
- Reports describe use ("12 Hinweise genutzt, 3 Besuche"), not health status.
- No emotion recognition from voice or face. Mood in daily summaries is only
  what the subject or family entered, or text-based, labelled as such.
- AI transparency: twin, voice and chat surfaces always say they are AI.

Speech biomarkers and similar features belong to a later medical version with
MDR classification and conformity assessment; do not build them now.

---

## 11. Design system and UX

**Look:** calm forest green on soft paper, large bold type, generous spacing,
rounded cards, real photos of close people.

| Token | Light | Dark |
| --- | --- | --- |
| `--primary` | `#0F6B4F` | `#6FCFA8` |
| `--primary-foreground` | `#FFFFFF` | `#0F1A16` |
| `--background` | `#F6F7F5` | `#121A17` |
| `--card` | `#FFFFFF` | `#1A2420` |
| `--foreground` | `#1B2421` | `#EEF2F0` |
| `--muted-foreground` | `#5B6661` | `#A9B5AF` |
| `--secondary` (mint) | `#E3EFE8` | `#24352E` |
| `--warning` | `#B45309` | `#F0A85A` |
| `--destructive` | `#B42318` | `#F08A80` |

- Font: Nunito Sans (400–800). Radius 16 px (cards 24 px).
- Patient mode: base font 20 px, headings 32–40 px extra bold, tap targets
  ≥ 56 px, max 3 actions per screen, bottom tab bar (Heute · Erinnern · Abend),
  no settings, no lists longer than 6 items, no red, no countdown pressure.
- Patient home: date, "Guten Morgen, Peter.", big button "Hilf mir, mich zu
  erinnern" (mic), next visit card with photo, faces grid.
- Hint screen: pill "Hinweis 2 von 5", large photo, current hint 32 px+,
  earlier hints small above, buttons "Ich erinnere mich" (primary) and
  "Noch ein Hinweis" (outline).
- Family/doctor areas: normal app density, side navigation on desktop,
  bottom navigation on phone.
- Adaptive patient UI by `disease_stage`: well → full; early → larger;
  moderate → one button + faces; advanced → today screen only, audio first.
- Empty states and error states written for every screen.

---

## 12. Build phases

Each phase ends with a working app, green tests and the acceptance criteria met.

### Phase 0 — Project setup
- Vite + React + TS + Tailwind + shadcn/ui + i18next (de) + PWA manifest + icons.
- Supabase project (EU Frankfurt), local dev, migrations folder, seed, CI (lint, test).
- Design tokens (§11), layout shells for the three areas and patient mode.
- **Done when:** app installs as PWA on a phone, login by magic link works,
  `supabase db reset` seeds the demo circle, CI is green.

### Phase 1 — Foundation: circle, roles, consents, audit
- Create circle (subject), invite family/doctor by link, accept invite.
- Consent page (§6.1) with history; guardian selection; guardianship activation (§6.3).
- Sensitive topics CRUD (embedding computed server-side).
- Audit log page; export; full delete; privacy page with processors and intended purpose.
- Patient mode PIN set by subject.
- **Done when:** RLS tests cover every table in §3; revoking a consent blocks the
  matching Edge Function (tested); delete removes rows and storage (tested);
  an invited doctor sees only the doctor area.

### Phase 2 — Close people
- Add person: name, relation, photo, notes. Consent link for the person (§6.2).
- Relationship map (simple graph or grouped list by relation).
- **Done when:** pending/declined people never appear in patient mode or hints
  (tested); declining deletes the photo.

### Phase 3 — Biography interviews
- Daily session UI (voice + typing), interview engine (§7.1), STT, follow-ups,
  extraction (§8.3), coverage view per life area.
- **Done when:** a 5-turn interview creates memories with verbatim quotes and
  linked people; raw audio is deleted after transcription without `audio_keep`
  (tested); without `ai_processing` the interview cannot start.

### Phase 4 — Memory library
- List, search (semantic + text), filters, edit, pin, trust tags,
  "hidden from family" toggle, self-messages (record, transcript, hidden by default),
  manual entries by family (`trust_tag = 'told'`, source family).
- **Done when:** family never sees hidden items (RLS test); semantic search
  returns relevant items for 10 seeded test questions.

### Phase 5 — Patient mode and hint ladder
- Patient home, ask by voice or typing, person cards ("Wer ist das?"),
  hint ladder (§7.3), sensitive topics (§7.5), evening review (§7.4),
  browser TTS.
- **Done when:** only `remember`/`told` content reaches the patient (test with
  seeded `guess` items); `never` topics return the gentle reply; strength rules
  in §7.3 verified by unit tests; usable with one hand at 360 px width.

### Phase 6 — Family area
- Daily summary, medications with confirmation, appointments, manual entries,
  "what's missing" suggestions (e.g. no photo of brother), notification settings.
- **Done when:** the next visit appears on the patient home; a missed
  medication shows in the family summary.

### Phase 7 — Personality constitution
- Proposals from interviews, weekly review screen, evidence view, statuses.
- **Done when:** only confirmed rules are used by the twin (test).

### Phase 8 — Voice and digital twin
- Voice sample recording, ElevenLabs clone (consent), TTS in hints,
  "Bin das ich?" game, family "Was würde er sagen?" with trust labels.
- **Done when:** revoking `voice_clone` deletes the provider voice (tested with a
  mock); every twin answer shows a trust label and the AI notice.

### Phase 9 — Doctor area and reports
- Weekly/monthly usage reports (no health scores, §10), PDF export,
  doctor notes, guardianship confirmation step.
- **Done when:** the doctor sees no memory content; the report wording passes
  the §10 checklist.

### Phase 10 — Legacy and sealed box
- Digital will (delete / archive / twin with duration and allowed people),
  sealed messages by date or occasion, twin session limits and AI notice.
- **Done when:** sealed messages are unreadable before their date (RLS test);
  the will is applied by a guardian-triggered "after death" flow with two confirmations.

### Phase 11 — Adaptation and nightly jobs
- Disease stage settings and adaptive patient UI, nightly job (§7.6),
  archive/retention, drift check (§7.7).
- **Done when:** the nightly job is idempotent (run twice, same result) and
  covered by tests.

---

## 13. Out of scope for v1

Smart glasses and continuous capture, face recognition, "where did I put …",
location and wandering alerts, fall detection, scam-call detection, emotion
recognition, speech biomarkers, native apps, languages other than German.
The data model leaves room (e.g. `memories.source` can gain `camera`).

---

## 14. Open questions

1. Which EU AI provider (chat, embeddings, speech-to-text) — compare DPA,
   region, quality in German.
2. Patient voice: the subject's own cloned voice or a family voice — needs a
   small study with a care partner.
3. Legal review of guardianship flow and legacy mode.
4. Business model: direct to families first (outside statutory insurance),
   later DiGA/medical version?
