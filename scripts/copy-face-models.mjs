// PROTOTYP Begleitmodus: the face models run on the device. They come from the npm package and are copied
// into public/face-models (not committed) before dev and build.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const from = 'node_modules/@vladmandic/face-api/model'
const to = 'public/face-models'
const files = ['tiny_face_detector_model', 'face_landmark_68_tiny_model', 'face_recognition_model'].flatMap((m) => [`${m}-weights_manifest.json`, `${m}.bin`])
if (!existsSync(from)) {
  console.warn('face models: @vladmandic/face-api not installed, skipped')
  process.exit(0)
}
mkdirSync(to, { recursive: true })
for (const f of files) copyFileSync(join(from, f), join(to, f))
console.log(`face models: ${files.length} files → ${to}`)
