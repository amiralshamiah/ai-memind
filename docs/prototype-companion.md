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
