# Memind · Brillen-Test (Ray-Ban Meta)

Proof of concept, internal only. An iPhone app that tests whether Ray-Ban Meta glasses can be Memind's
eyes, ears and voice. It is Meta's official `CameraAccess` sample (Wearables Device Access Toolkit 1.2.0,
from `github.com/meta/meta-wearables-dat-ios`, commit 0b53e63) plus a Memind test screen in
`CameraAccess/Memind/`. It talks to the same Memind backend as the web app.

Memind stays silent unless asked: nothing in this app runs by itself.

## What it tests

| Test | What happens | What we learn |
| --- | --- | --- |
| 1 · „Wer ist das?“ | A photo from the glasses on request → the face is compared on the iPhone with the photos of close people who consented → the first graded hint is spoken into the glasses | Photo latency, whether faces from the glasses camera are recognised, end-to-end time |
| 2 · Frag Memind | A question through the glasses' microphones (German speech recognition on the iPhone) → `hints` → the answer is spoken into the glasses (own cloned voice when allowed, else the device voice) | Microphone quality, answer time, whether the voice is clear and private enough |
| 3 · Ton | A test sentence into the glasses' speakers, and the current audio route | Whether output goes to the glasses |
| 4 · Protokoll | Times of every step, stream duration, iPhone battery every 5 min, errors from the glasses (battery low, too warm, …) | Endurance; the log can be shared from the app |

Face matching uses Apple Vision image feature prints on the cropped face. That is a general image
descriptor, not a face-recognition model: good enough to test the pipeline, not for production. The
threshold can be changed in the app; an unknown face is said to be unknown (never a guess).

## What you need

- A Mac with **Xcode 26.4 or newer** (the toolkit needs Swift 6.3, iOS 17.2+)
- An iPhone with iOS 17.2+ and the **Meta AI app**, paired with the Ray-Ban Meta glasses (Gen 1 or Gen 2)
- **Developer Mode** on in the Meta AI app: Settings → your glasses → Developer Mode
  (then no app ID or token from the Wearables Developer Center is needed)
- Your Apple developer account (for signing)
- The Memind backend running on the Mac: `npx supabase start` (and the demo data: `npx supabase db reset`)
- iPhone and Mac in the same Wi-Fi

## Run it

1. Open `apps/glasses-poc/CameraAccess.xcodeproj` in Xcode. Xcode fetches the Meta package itself.
2. Target `CameraAccess` → Signing & Capabilities: choose your **Team**. If the bundle identifier
   `de.memind.glassespoc` is taken, change it to your own.
3. Connect the iPhone, choose it as the run destination, press Run.
4. In the app: connect the glasses through the Meta AI app (the sample's registration screen), then on the
   camera screen start the **session** and the **preview**.
5. Tap **Memind** (top left):
   - Server: `http://<IP of your Mac>:54321` (shown by `npm run dev:phone:https`, e.g. `192.168.178.123`)
   - E-mail `peter.brandt@demo.memind.test` → **Code senden** → the 6-digit code is in Mailpit on the Mac
     (`http://127.0.0.1:54324`) → **Anmelden**
6. Run the four tests. **Protokoll teilen** sends the log (e.g. by AirDrop or mail).

For „Wer ist das?“ the comparison needs photos: the demo data has none. First add a photo to a close person
in the web app (family area → Menschen), e.g. a photo of yourself or of someone who agrees to it, as Julia
(consent already granted in the demo data). Then look at that person through the glasses. The app reloads
the photos after each sign-in.

## Limits

- Camera use is on request only, as Meta's acceptable-use guidance asks ("deliberate, not ambient").
- Audio streaming through the toolkit is experimental; the glasses are used as a Bluetooth headset (HFP)
  instead, like in Meta's sample.
- Plain `http` to the Mac is allowed in this development build only (`NSAllowsArbitraryLoads`).
- Meta may collect information about how the glasses talk to the app (see `LICENSE-Meta-DAT.txt`).
- Not for real patients: internal tests with fictitious or consenting people only.

## Files

- `CameraAccess/Memind/MemindAPI.swift`: calls to the Memind backend (sign-in, circles, people, photos, hints, voice)
- `CameraAccess/Memind/FaceMatcher.swift`: face crop + comparison on the iPhone
- `CameraAccess/Memind/VoiceIO.swift`: speech recognition from the glasses' microphones, speaking into the glasses
- `CameraAccess/Memind/MemindHub.swift`: the four tests and the log
- `CameraAccess/Memind/MemindView.swift`: the test screen
- Changed sample files (marked "Memind proof of concept"): `CameraAccessApp.swift` (Memind button),
  `ViewModels/CameraViewModel.swift` (hands requested photos and glasses errors to Memind),
  `Info.plist` (name, URL scheme `memindglasses`, speech recognition, local http),
  `project.pbxproj` (bundle identifier)
