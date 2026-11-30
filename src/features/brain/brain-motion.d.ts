// Types for the unmodified MeMind v10 canvas engine (brain-motion.js, design package v10).
export type BrainPhase = 'idle' | 'listening' | 'thinking' | 'speaking' | 'answer' | 'paused'

export interface BrainMotion {
  setRunning(on: boolean): void
  setPhase(phase: BrainPhase): void
  /** speed multiplier of the signals, 0.5–2 */
  setSignalLevel(level: number): void
  getTime(): number
  isRunning(): boolean
  isReady(): boolean
}

declare global {
  interface Window {
    createBrainMotion?: (canvas: HTMLCanvasElement, fallback: HTMLImageElement) => BrainMotion
  }
}
