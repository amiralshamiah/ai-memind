import { useCallback, useEffect, useRef, useState } from 'react'
import { SILENT, computeLevels, smoothLevels, type AudioLevels } from './audioLevels'

export type RecorderStatus = 'idle' | 'requesting' | 'recording' | 'denied' | 'unsupported' | 'error'

/** webm/opus where available, mp4/aac on Safari (§4). */
export function pickMimeType(isSupported: (t: string) => boolean): string | undefined {
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4'].find(isSupported)
}

/** Records an answer and exposes live levels for the brain animation. */
export function useVoiceRecorder() {
  const [status, setStatus] = useState<RecorderStatus>('idle')
  const levelsRef = useRef<AudioLevels>(SILENT)
  const session = useRef<{ recorder: MediaRecorder; chunks: Blob[]; cleanup: () => void } | null>(null)

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return setStatus('unsupported')
    setStatus('requesting')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch (err) {
      return setStatus((err as DOMException)?.name === 'NotAllowedError' ? 'denied' : 'error')
    }
    const mimeType = pickMimeType((t) => MediaRecorder.isTypeSupported(t))
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)

    const ctx = new AudioContext()
    const source = ctx.createMediaStreamSource(stream)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    source.connect(analyser)
    const time = new Uint8Array(analyser.fftSize)
    const freq = new Uint8Array(analyser.frequencyBinCount)
    let raf = 0
    const tick = () => {
      analyser.getByteTimeDomainData(time)
      analyser.getByteFrequencyData(freq)
      levelsRef.current = smoothLevels(levelsRef.current, computeLevels(time, freq))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    recorder.start(250)
    session.current = {
      recorder,
      chunks,
      cleanup: () => {
        cancelAnimationFrame(raf)
        source.disconnect()
        stream.getTracks().forEach((t) => t.stop())
        void ctx.close()
        levelsRef.current = SILENT
      },
    }
    setStatus('recording')
  }, [])

  const stop = useCallback(async (): Promise<Blob | null> => {
    const s = session.current
    if (!s) return null
    session.current = null
    const done = new Promise<void>((resolve) => (s.recorder.onstop = () => resolve()))
    s.recorder.stop()
    await done
    s.cleanup()
    setStatus('idle')
    return s.chunks.length ? new Blob(s.chunks, { type: s.recorder.mimeType || 'audio/webm' }) : null
  }, [])

  useEffect(() => () => session.current?.cleanup(), [])
  return { status, levelsRef, start, stop }
}
