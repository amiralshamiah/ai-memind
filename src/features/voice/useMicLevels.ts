import { useCallback, useEffect, useRef, useState } from 'react'
import { SILENT, computeLevels, smoothLevels, type AudioLevels } from './audioLevels'

export type MicStatus = 'idle' | 'requesting' | 'listening' | 'denied' | 'unsupported' | 'error'

/**
 * Live microphone levels for visualisation only.
 * Audio is analysed in the browser and never recorded, stored or sent.
 */
export function useMicLevels() {
  const [status, setStatus] = useState<MicStatus>('idle')
  const levelsRef = useRef<AudioLevels>(SILENT)
  const cleanupRef = useRef<(() => void) | null>(null)

  const stop = useCallback(() => {
    cleanupRef.current?.()
    cleanupRef.current = null
    levelsRef.current = SILENT
    setStatus((s) => (s === 'listening' || s === 'requesting' ? 'idle' : s))
  }, [])

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
      setStatus('unsupported')
      return
    }
    cleanupRef.current?.()
    setStatus('requesting')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
    } catch (err) {
      const name = (err as DOMException)?.name
      setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error')
      return
    }

    const ctx = new AudioContext()
    const source = ctx.createMediaStreamSource(stream)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    analyser.smoothingTimeConstant = 0.6
    source.connect(analyser) // not connected to the speakers: no echo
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

    cleanupRef.current = () => {
      cancelAnimationFrame(raf)
      source.disconnect()
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
    }
    setStatus('listening')
  }, [])

  useEffect(() => () => cleanupRef.current?.(), [])

  return { status, levelsRef, start, stop }
}
