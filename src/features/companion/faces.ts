// PROTOTYP Begleitmodus: recognises close people on camera photos, on the device (no face data leaves it).
// Reference: the photos of close people (only those with consent have photos in patient mode).
import type * as FaceApi from '@vladmandic/face-api'

export interface Reference {
  personId: string
  descriptor: Float32Array
}

/** Euclidean distance below this counts as the same person (face-api's usual 0.6, stricter for fewer mix-ups). */
export const MATCH_THRESHOLD = 0.5

export function distance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0
  for (let i = 0; i < a.length; i++) {
    const d = a[i]! - (b[i] ?? 0)
    s += d * d
  }
  return Math.sqrt(s)
}

/** The closest reference per face, if close enough; each person at most once. */
export function matchDescriptors(faces: ArrayLike<number>[], refs: Reference[], threshold = MATCH_THRESHOLD): string[] {
  const found = new Set<string>()
  for (const f of faces) {
    let best: { id: string; d: number } | null = null
    for (const r of refs) {
      const d = distance(f, r.descriptor)
      if (d < threshold && (!best || d < best.d)) best = { id: r.personId, d }
    }
    if (best) found.add(best.id)
  }
  return [...found]
}

let api: typeof FaceApi | null = null
let loading: Promise<typeof FaceApi> | null = null

/** Loads the library and the three small models lazily, only when the companion mode runs. */
export function loadFaceApi(base = '/face-models'): Promise<typeof FaceApi> {
  if (api) return Promise.resolve(api)
  loading ??= (async () => {
    const m = await import('@vladmandic/face-api')
    await (m.tf as unknown as { ready?: () => Promise<void> }).ready?.()
    await Promise.all([
      m.nets.tinyFaceDetector.loadFromUri(base),
      m.nets.faceLandmark68TinyNet.loadFromUri(base),
      m.nets.faceRecognitionNet.loadFromUri(base),
    ])
    api = m
    return m
  })()
  return loading
}

const detectorOptions = (m: typeof FaceApi) => new m.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 })

export async function descriptorsOf(input: HTMLImageElement | HTMLCanvasElement): Promise<Float32Array[]> {
  const m = await loadFaceApi()
  const res = await m.detectAllFaces(input, detectorOptions(m)).withFaceLandmarks(true).withFaceDescriptors()
  return res.map((r) => r.descriptor)
}

export async function buildReferences(people: { id: string; photoUrl: string }[]): Promise<Reference[]> {
  const refs: Reference[] = []
  for (const p of people) {
    try {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.src = p.photoUrl
      await img.decode()
      const [d] = await descriptorsOf(img)
      if (d) refs.push({ personId: p.id, descriptor: d })
    } catch {
      // a photo without a clear face is simply not used
    }
  }
  return refs
}
