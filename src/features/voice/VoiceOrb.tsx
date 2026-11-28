import { useEffect, useRef, type RefObject } from 'react'
import { cn } from '@/lib/utils'
import { SILENT, type AudioLevels } from './audioLevels'

export type OrbState = 'idle' | 'listening' | 'thinking'

interface Palette {
  deep: string
  mid: string
  light: string
  line: string
}

function readPalette(el: Element): Palette {
  const cs = getComputedStyle(el)
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback
  return {
    deep: v('--orb-deep', '#0f6b4f'),
    mid: v('--orb-mid', '#2e9c76'),
    light: v('--orb-light', '#8fdcbc'),
    line: v('--orb-line', '#ffffff'),
  }
}

function rgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = parseInt(full, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

interface Ripple {
  born: number
  strength: number
}

const POINTS = 120

/** Closed smooth blob whose edge is shaped by three harmonics driven by the voice bands. */
function blobPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  t: number,
  amps: [number, number, number],
  phase: number,
) {
  const pts: [number, number][] = []
  for (let i = 0; i < POINTS; i++) {
    const a = (i / POINTS) * Math.PI * 2
    const d =
      1 +
      amps[0] * Math.sin(2 * a + t * 0.9 + phase) +
      amps[1] * Math.sin(3 * a - t * 1.4 + phase * 2) +
      amps[2] * Math.sin(5 * a + t * 2.1 + phase * 3)
    pts.push([cx + Math.cos(a) * r * d, cy + Math.sin(a) * r * d])
  }
  ctx.beginPath()
  const last = pts[POINTS - 1] as [number, number]
  const first = pts[0] as [number, number]
  ctx.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2)
  for (let i = 0; i < POINTS; i++) {
    const p = pts[i] as [number, number]
    const q = pts[(i + 1) % POINTS] as [number, number]
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
  }
  ctx.closePath()
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  size: number,
  t: number,
  lv: AudioLevels,
  state: OrbState,
  pal: Palette,
  ripples: Ripple[],
) {
  const cx = size / 2
  const cy = size / 2
  const breath = state === 'idle' ? 0.025 * Math.sin(t * 0.9) : 0.012 * Math.sin(t * 1.6)
  const R = size * 0.27 * (1 + breath + lv.level * 0.14)

  ctx.clearRect(0, 0, size, size)

  // Halo
  const halo = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, size * 0.5)
  halo.addColorStop(0, rgba(pal.mid, 0.22 + lv.level * 0.25))
  halo.addColorStop(1, rgba(pal.mid, 0))
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, size, size)

  // Ripples spreading outwards on voice peaks
  for (const rp of ripples) {
    const age = t - rp.born
    const k = age / 1.8
    if (k >= 1) continue
    ctx.beginPath()
    ctx.arc(cx, cy, R * (1.05 + k * 0.75), 0, Math.PI * 2)
    ctx.strokeStyle = rgba(pal.mid, (1 - k) * 0.5 * rp.strength)
    ctx.lineWidth = 2 + (1 - k) * 2
    ctx.stroke()
  }

  // Thinking: a soft arc that travels around the orb
  if (state === 'thinking') {
    const start = t * 2.2
    ctx.beginPath()
    ctx.arc(cx, cy, R * 1.22, start, start + Math.PI * 0.7)
    ctx.strokeStyle = rgba(pal.mid, 0.7)
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    ctx.stroke()
  }

  const idleAmp = 0.018
  const bandAmps = (scale: number): [number, number, number] => [
    idleAmp + lv.low * 0.09 * scale,
    idleAmp * 0.7 + lv.mid * 0.08 * scale,
    idleAmp * 0.4 + lv.high * 0.06 * scale,
  ]

  // Back layers
  blobPath(ctx, cx, cy, R * 1.1, t * 0.8, bandAmps(1.4), 1.7)
  ctx.fillStyle = rgba(pal.light, 0.28)
  ctx.fill()
  blobPath(ctx, cx, cy, R * 1.04, t * 1.1, bandAmps(1.2), 3.1)
  ctx.fillStyle = rgba(pal.mid, 0.45)
  ctx.fill()

  // Front layer with depth gradient
  blobPath(ctx, cx, cy, R, t, bandAmps(1), 0)
  const body = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.1)
  body.addColorStop(0, pal.light)
  body.addColorStop(0.45, pal.mid)
  body.addColorStop(1, pal.deep)
  ctx.fillStyle = body
  ctx.fill()

  // Voice lines inside the orb
  ctx.save()
  ctx.clip()
  const lines = 5
  for (let i = 0; i < lines; i++) {
    const off = (i - (lines - 1) / 2) * R * 0.16
    const amp = R * (0.02 + lv.level * 0.22) * (1 - Math.abs(i - 2) * 0.22)
    ctx.beginPath()
    for (let x = -R; x <= R; x += 3) {
      const env = Math.cos((x / R) * (Math.PI / 2)) // fade towards the edges
      const y =
        cy + off + env * amp * Math.sin(x * 0.045 + t * (2.4 + i * 0.35) + i) +
        env * amp * 0.4 * lv.high * Math.sin(x * 0.12 - t * 3.1)
      if (x === -R) ctx.moveTo(cx + x, y)
      else ctx.lineTo(cx + x, y)
    }
    ctx.strokeStyle = rgba(pal.line, 0.18 + (i === 2 ? 0.35 : 0.12) + lv.level * 0.25)
    ctx.lineWidth = i === 2 ? 2.5 : 1.5
    ctx.stroke()
  }
  // Glossy highlight
  const gloss = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.5, 0, cx - R * 0.4, cy - R * 0.5, R * 0.7)
  gloss.addColorStop(0, 'rgba(255,255,255,0.35)')
  gloss.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = gloss
  ctx.fillRect(cx - R * 1.2, cy - R * 1.2, R * 2.4, R * 2.4)
  ctx.restore()
}

/**
 * Animated orb that reacts to the voice (loudness and frequency bands).
 * Decorative only: state is announced in text next to it.
 */
export function VoiceOrb({
  state,
  levelsRef,
  className,
}: {
  state: OrbState
  levelsRef?: RefObject<AudioLevels>
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const palette = readPalette(canvas)
    const ripples: Ripple[] = []
    let lastRipple = -10
    let size = 0
    let raf = 0
    const t0 = performance.now()

    const resize = () => {
      const css = canvas.clientWidth
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(css * dpr)
      canvas.height = Math.round(css * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      size = css
    }

    const render = (now: number) => {
      const t = (now - t0) / 1000
      const lv = state === 'listening' ? (levelsRef?.current ?? SILENT) : SILENT
      if (!reduceMotion && state === 'listening' && lv.level > 0.35 && t - lastRipple > 0.45) {
        ripples.push({ born: t, strength: Math.min(1, lv.level * 1.3) })
        lastRipple = t
      }
      while (ripples.length && t - (ripples[0] as Ripple).born > 1.8) ripples.shift()
      drawFrame(ctx, size, reduceMotion ? 0 : t, lv, state, palette, ripples)
    }

    resize()
    const ro = new ResizeObserver(() => {
      resize()
      if (reduceMotion) render(t0)
    })
    ro.observe(canvas)

    if (reduceMotion) {
      // Static picture; while listening redraw a few times a second so loudness is still visible.
      render(t0)
      const id = state === 'listening' ? window.setInterval(() => render(performance.now()), 250) : 0
      return () => {
        window.clearInterval(id)
        ro.disconnect()
      }
    }

    const loop = (now: number) => {
      render(now)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [state, levelsRef])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-testid="voice-orb"
      data-state={state}
      className={cn('aspect-square w-full max-w-[340px] select-none', className)}
    />
  )
}
