// The two brains (design v10, "brain-kit"): one transparent artwork, animated by the original MeMind v10
// canvas engine (src/features/brain/brain-motion.js, unchanged). Positions stay fixed; light, signals,
// binary data and the electrical activity move. Mounted in an effect, phase set on every change, disposed
// on unmount (as the design guide prescribes for React).
import { useEffect, useRef, type RefObject } from 'react'
import { cn } from '@/lib/utils'
import brainArt from '@/assets/brain/brain-dual-fallback.webp'
import '@/features/brain/brain-motion.js'
import type { BrainMotion, BrainPhase } from '@/features/brain/brain-motion'
import type { AudioLevels } from './audioLevels'

/** idle, listening, thinking, speaking, answer, paused (the engine's phases) */
export type BrainState = BrainPhase

const SPEED: Record<BrainPhase, number> = { idle: 1.08, listening: 1.25, thinking: 1.8, speaking: 1.55, answer: 1.08, paused: 1 }

export function DualBrain({
  state,
  levelsRef,
  className,
}: {
  state: BrainState
  /** live microphone levels: while listening, the signals speed up with the voice */
  levelsRef?: RefObject<AudioLevels>
  className?: string
}) {
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engine = useRef<BrainMotion | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const img = imgRef.current
    if (!canvas || !img || !window.createBrainMotion) return
    engine.current = window.createBrainMotion(canvas, img)
    return () => {
      engine.current?.setRunning(false)
      engine.current = null
    }
  }, [])

  useEffect(() => {
    const e = engine.current
    if (!e) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let poll = 0
    const refresh = () => {
      const run = state !== 'paused' && !document.hidden && !reduce?.matches
      if (!run) e.setRunning(false)
      e.setPhase(state)
      e.setSignalLevel(SPEED[state])
      if (run) e.setRunning(true)
    }
    refresh()
    if (state === 'listening' && levelsRef) {
      poll = window.setInterval(() => {
        const level = levelsRef.current?.level ?? 0
        e.setSignalLevel(Math.min(2, SPEED.listening + level * 0.75))
      }, 150)
    }
    document.addEventListener('visibilitychange', refresh)
    reduce?.addEventListener?.('change', refresh)
    return () => {
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', refresh)
      reduce?.removeEventListener?.('change', refresh)
    }
  }, [state, levelsRef])

  return (
    <div className={cn('neural-zone', className)} aria-hidden data-testid="dual-brain" data-state={state}>
      <div className="neural-aura" />
      <img ref={imgRef} className="brain-art-fallback" src={brainArt} alt="" draggable={false} />
      <canvas ref={canvasRef} className="neural-brain" width={760} height={410} />
    </div>
  )
}
