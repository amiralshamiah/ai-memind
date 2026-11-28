# Processors (Auftragsverarbeiter)

Every third party that processes personal data for Memind. Required by docs/SPEC.md §9.1.
This list is also shown on the in-app privacy page (phase 1). Add a row **before** a new
processor is used, and ask first (CLAUDE.md "Stop and ask").

| Processor | Purpose | Data | Region | DPA (AVV) | Consent key | Since |
| --- | --- | --- | --- | --- | --- | --- |
| Supabase Inc. | Database, auth, file storage, server functions | All circle data | EU (Frankfurt, eu-central-1) | open — to sign before real users | `core_storage` | Phase 0 |
| AI provider (to be chosen, SPEC §14.1) | Chat, embeddings, speech-to-text | Interview text/audio, questions | EU only | open | `ai_processing`, `interviews_audio` | Phase 1/3 |
| ElevenLabs | Voice clone and text-to-speech | Voice samples, hint text | to be confirmed | open | `voice_clone` | Phase 8 |

No analytics, trackers, CDNs for fonts, or marketing services are used. The UI font
(Nunito Sans) is bundled with the app, not loaded from Google Fonts.

Local development uses the Supabase CLI stack on the developer's machine; no data leaves it.
