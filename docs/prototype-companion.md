# Begleitmodus – PROTOTYP, nur intern

Decision of the product owner (2026-11-29): build the "backup brain" as an **internal prototype** first,
ignoring the legal limits of SPEC §13 for now; a full evaluation (law, ethics, security) follows if the
idea proves itself. **Not for use with real people outside the team.** Design: "memind-pulse".

## What it does

While "Heute" is open in patient mode and the companion is switched on (Mehr → Erinnerungsmodus →
"Begleitmodus einschalten"; off by default, on in the demo seed):

| Part | How | Where it goes |
| --- | --- | --- |
| Speech → text | Browser speech recognition (`SpeechRecognition`, de-DE; Chrome and Safari send audio to their vendor) | `ambient_segments` kind `speech` (questions flagged) |
| Audio | `MediaRecorder`, 60-second chunks | bucket `audio`, `<circle>/ambient/…webm`, kind `audio` |
| Surroundings | rear camera, one photo every 15–300 s (setting) | bucket `photos`, `<circle>/ambient/…jpg`, kind `photo` |
| Known people | face matching **on the device** (`@vladmandic/face-api`, tiny models) against photos of close people | `people` on the photo; kind `presence` on arrival |
| Scene description | Claude vision, only with `AI_PROVIDER=anthropic` | `description` |
| Backup brain | `ambient` digest: visits, things said, described photos → memories (`source = 'ambient'`, `trust_tag = 'told'`) | `memories` |
| Answers | a question said aloud (or typed) runs the hint function; facts from today's protocol are answered directly, life-story memories keep the graded ladder | patient home card, read aloud |

## Automatic help in conversations (no button)

Everything heard is classified (`src/features/companion/logic.ts`, tested):

| Heard | Example | What MeMind does |
| --- | --- | --- |
| the patient's own question | "Wo ist meine Brille?", "Wie heißt nochmal mein Enkel?" | helps at once: facts from today directly, memories as a graded ladder |
| a question to the patient | "Erinnerst du dich an die Hochzeit?", "Peter, wann …?" | waits (setting: 2–10 s); if no answer comes, quiet hints in the patient's own (cloned) voice, one by one |
| "who am I?" | "Weißt du, wer ich bin?" | the person the camera recognised in the last 15 minutes: name ladder (relation → first sound → name) |
| searching sounds | "ähm", "weiß nicht", "wie heißt sie noch" | the hesitation ends at once: the first hint follows |
| recognition | "ach ja", "genau", "stimmt" | the help stops; counted as remembered |
| an answer | any statement | the help steps back quietly |

Every hint said aloud is written to the protocol ("MeMind hat geholfen"). Objects seen on photos (with
vision) are kept with their place ("Brille → auf dem Sideboard"); the newest place answers "Wo ist …?".
Speaker separation is a heuristic (grammar, names); with glasses, the wearer's own microphone channel and
the vendor's speaker detection make it reliable.

The family sees everything under **Protokoll** (day by day, photos, audio, recognised people, delete,
"Zu Erinnerungen zusammenfassen"). The nightly job digests leftovers and deletes entries older than the
retention setting (7/30/90 days).

## Not solved – required before any real use

- **§ 201 StGB:** recording other people's spoken words without consent is a criminal offence.
- **GDPR Art. 9:** face templates and voice are biometric data; bystanders cannot consent. Browser speech
  recognition sends audio to Google/Apple.
- **AI Act / MDR:** recognition and assistance for patients may be high-risk or a medical device.
- Consent model for the patient (capacity), the family and bystanders; visible indicator for others.
- DSFA, retention, encryption of the protocol, access logging of every view.

## Path to smart glasses

A web app cannot reach glasses. Next step: a small native companion app (iOS/Android) with the glasses
vendor's SDK (e.g. Meta Wearables Device Access Toolkit for Ray-Ban Meta) that sends the same segment kinds
(`speech`, `photo`, `presence`) into `ambient_segments`; everything after that (digest, answers, protocol)
stays as it is.
