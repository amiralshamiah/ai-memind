import { useEffect, useRef, type RefObject } from 'react'
import { cn } from '@/lib/utils'
import humanSrc from '@/assets/brain-human.webp'
import digitalSrc from '@/assets/brain-digital.webp'
import { SILENT, type AudioLevels } from './audioLevels'

/**
 * idle      – waiting: both brains breathe, a bit crosses now and then
 * listening – receiving: bits flow human → digital, driven by the voice
 * thinking  – recalling: bits flow digital → human
 */
/** speaking: signals flow to the human brain (an answer); paused: calm and dim (companion paused) */
export type BrainState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'paused'

// Scene coordinates (the layout is scaled to the element width).
const W = 760
const H = 300
const HUMAN = { x: 8, y: 24, w: 318, h: 251 }
const DIGITAL = { x: 444, y: 24, w: 311, h: 251 }

type Pt = [number, number]
interface Link {
  a: Pt
  c: Pt
  b: Pt
}
// Four data links between the brains (drawn under the images, so their ends disappear into the brains).
const LINKS: Link[] = [
  { a: [290, 92], c: [380, 66], b: [472, 96] },
  { a: [302, 148], c: [380, 138], b: [466, 150] },
  { a: [288, 196], c: [380, 214], b: [470, 192] },
  { a: [270, 222], c: [380, 246], b: [480, 220] },
]
// Circuit nodes / neural spots that light up (image coordinates).
const DIGITAL_NODES: Pt[] = [
  [95, 62], [150, 102], [220, 92], [240, 128], [50, 131], [100, 165], [165, 85], [115, 50], [262, 70], [200, 150],
]
const HUMAN_NODES: Pt[] = [
  [120, 52], [172, 45], [180, 114], [235, 106], [127, 187], [252, 197], [80, 120], [210, 160],
]

interface Bit {
  link: number
  born: number
  dur: number
  glyph: '0' | '1'
  reverse: boolean
}
interface Spark {
  x: number
  y: number
  born: number
  life: number
  color: 'human' | 'digital'
  size: number
}
interface Palette {
  human: string
  digital: string
  spark: string
}

function readPalette(el: Element): Palette {
  const cs = getComputedStyle(el)
  const v = (n: string, f: string) => cs.getPropertyValue(n).trim() || f
  return { human: v('--brain-human', '#ee7650'), digital: v('--brain-digital', '#12a86a'), spark: v('--brain-spark', '#ffffff') }
}

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = parseInt(f, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const rgba = ([r, g, b]: [number, number, number], a: number) => `rgba(${r},${g},${b},${a})`
const mix = (p: [number, number, number], q: [number, number, number], t: number): [number, number, number] => [
  Math.round(p[0] + (q[0] - p[0]) * t),
  Math.round(p[1] + (q[1] - p[1]) * t),
  Math.round(p[2] + (q[2] - p[2]) * t),
]
function onLink(l: Link, t: number): Pt {
  const u = 1 - t
  return [u * u * l.a[0] + 2 * u * t * l.c[0] + t * t * l.b[0], u * u * l.a[1] + 2 * u * t * l.c[1] + t * t * l.b[1]]
}

function setupCanvas(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d')
  if (!ctx) return null
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const cssW = c.clientWidth
  c.width = Math.round(cssW * dpr)
  c.height = Math.round(cssW * (H / W) * dpr)
  const s = (cssW / W) * dpr
  ctx.setTransform(s, 0, 0, s, 0, 0)
  return { ctx, scale: cssW / W }
}

export function DualBrain({
  state,
  levelsRef,
  className,
}: {
  state: BrainState
  levelsRef?: RefObject<AudioLevels>
  className?: string
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const backRef = useRef<HTMLCanvasElement>(null)
  const frontRef = useRef<HTMLCanvasElement>(null)
  const humanRef = useRef<HTMLImageElement>(null)
  const digitalRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const root = rootRef.current
    const back = backRef.current
    const front = frontRef.current
    if (!root || !back || !front) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const pal = readPalette(root)
    const cH = hexRgb(pal.human)
    const cD = hexRgb(pal.digital)
    const cS = hexRgb(pal.spark)
    let b = setupCanvas(back)
    let f = setupCanvas(front)
    const bits: Bit[] = []
    const sparks: Spark[] = []
    let spawnAcc = 0
    let flash = 0 // digital brain glow after arrivals
    let warm = 0 // human brain glow while speaking
    let last = performance.now()
    const t0 = last
    let raf = 0

    const spawn = (t: number, lv: AudioLevels) => {
      const w = [0.15 + lv.high, 0.35 + lv.mid, 0.15 + lv.low, 0.15 + lv.low * 0.8]
      let r = Math.random() * w.reduce((x, y) => x + y, 0)
      let link = 0
      while (link < w.length - 1 && (r -= w[link] as number) > 0) link++
      const dur = state === 'listening' ? 2.1 - lv.level * 0.9 : state === 'thinking' ? 1.5 : state === 'speaking' ? 1.8 : state === 'paused' ? 5 : 3.4
      // thinking: both directions (connecting memories); speaking: the answer flows to the human brain
      const reverse = state === 'speaking' ? true : state === 'thinking' ? Math.random() < 0.5 : false
      bits.push({ link, born: t, dur, glyph: Math.random() < 0.5 ? '0' : '1', reverse })
      if (bits.length > 40) bits.shift()
    }

    const addSpark = (t: number, color: Spark['color'], nodes: Pt[], origin: { x: number; y: number }, size: number) => {
      const n = nodes[Math.floor(Math.random() * nodes.length)] as Pt
      sparks.push({ x: origin.x + n[0], y: origin.y + n[1], born: t, life: 0.9 + Math.random() * 0.8, color, size })
      if (sparks.length > 60) sparks.shift()
    }

    const draw = (t: number, lv: AudioLevels, animate: boolean) => {
      if (!b || !f) return
      const bc = b.ctx
      const fc = f.ctx
      bc.clearRect(0, 0, W, H)
      fc.clearRect(0, 0, W, H)

      // Halos behind the brains
      const halo = (cx: number, cy: number, col: [number, number, number], a: number) => {
        // radius < half the scene height, so the glow fades out before the canvas edge (no visible box)
        const R = 138
        const g = bc.createRadialGradient(cx, cy, 10, cx, cy, R)
        g.addColorStop(0, rgba(col, a))
        g.addColorStop(0.6, rgba(col, a * 0.35))
        g.addColorStop(1, rgba(col, 0))
        bc.fillStyle = g
        bc.beginPath()
        bc.arc(cx, cy, R, 0, Math.PI * 2)
        bc.fill()
      }
      const breath = animate ? Math.sin(t * 0.9) * 0.5 + 0.5 : 0.5
      halo(HUMAN.x + HUMAN.w / 2, HUMAN.y + HUMAN.h / 2, cH, 0.08 + breath * 0.05 + warm * 0.28)
      halo(DIGITAL.x + DIGITAL.w / 2, DIGITAL.y + DIGITAL.h / 2, cD, 0.08 + (1 - breath) * 0.05 + flash * 0.3)

      // Links
      LINKS.forEach((l, i) => {
        const g = bc.createLinearGradient(l.a[0], 0, l.b[0], 0)
        const a = 0.28 + (state === 'listening' ? lv.level * 0.4 : 0)
        g.addColorStop(0, rgba(cH, a))
        g.addColorStop(1, rgba(cD, a))
        bc.beginPath()
        bc.moveTo(l.a[0], l.a[1])
        bc.quadraticCurveTo(l.c[0], l.c[1], l.b[0], l.b[1])
        bc.strokeStyle = g
        bc.lineWidth = 1.6
        bc.stroke()
        // small fixed dots on the links, like the design
        for (const p of [0.3, 0.72]) {
          const [x, y] = onLink(l, (p + i * 0.07) % 1)
          bc.beginPath()
          bc.arc(x, y, 2.2, 0, Math.PI * 2)
          bc.fillStyle = rgba(mix(cH, cD, p), 0.55)
          bc.fill()
        }
      })

      // Bits travelling along the links
      const font = Math.max(18, 13 / (f.scale || 1)) // never smaller than ~13px on screen
      fc.font = `800 ${font}px 'Nunito Sans Variable', system-ui, sans-serif`
      fc.textAlign = 'center'
      fc.textBaseline = 'middle'
      const staticBits: Bit[] = [
        { link: 0, born: 0, dur: 1, glyph: '1', reverse: false },
        { link: 1, born: 0, dur: 1, glyph: '1', reverse: false },
        { link: 2, born: 0, dur: 1, glyph: '0', reverse: false },
        { link: 3, born: 0, dur: 1, glyph: '1', reverse: false },
      ]
      const list = animate ? bits : staticBits
      list.forEach((bit, i) => {
        const p = animate ? Math.min(1, (t - bit.born) / bit.dur) : [0.45, 0.35, 0.3, 0.55][i] ?? 0.5
        const along = bit.reverse ? 1 - p : p
        // ease in/out so bits leave and arrive softly
        const e = along < 0.5 ? 2 * along * along : 1 - Math.pow(-2 * along + 2, 2) / 2
        const [x, y] = onLink(LINKS[bit.link] as Link, e)
        const col = mix(cH, cD, e)
        const fade = animate ? Math.min(1, p * 6, (1 - p) * 6) : 1
        fc.shadowColor = rgba(col, 0.9)
        fc.shadowBlur = 10
        fc.fillStyle = rgba(col, fade)
        fc.fillText(bit.glyph, x, y)
      })
      fc.shadowBlur = 0

      // Sparks on circuit nodes / neurons
      for (const s of sparks) {
        const k = (t - s.born) / s.life
        if (k < 0 || k > 1) continue
        const a = Math.sin(k * Math.PI)
        const col = s.color === 'digital' ? cD : cH
        const g = fc.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.size)
        g.addColorStop(0, rgba(cS, a * 0.95))
        g.addColorStop(0.35, rgba(col, a * 0.7))
        g.addColorStop(1, rgba(col, 0))
        fc.fillStyle = g
        fc.fillRect(s.x - s.size, s.y - s.size, s.size * 2, s.size * 2)
      }

      // Gentle scale pulse on the brains themselves
      const hs = 1 + (animate ? Math.sin(t * 0.9) * 0.008 : 0) + warm * 0.045
      const ds = 1 + (animate ? Math.sin(t * 0.9 + Math.PI) * 0.008 : 0) + flash * 0.035
      if (humanRef.current) humanRef.current.style.transform = `scale(${hs.toFixed(4)})`
      if (digitalRef.current) digitalRef.current.style.transform = `scale(${ds.toFixed(4)})`
    }

    const step = (now: number) => {
      const t = (now - t0) / 1000
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const lv = state === 'listening' ? (levelsRef?.current ?? SILENT) : SILENT

      const rate = state === 'listening' ? 0.8 + lv.level * 14 : state === 'thinking' ? 6 : state === 'speaking' ? 4 : state === 'paused' ? 0.15 : 0.45
      spawnAcc += rate * dt
      while (spawnAcc >= 1) {
        spawnAcc -= 1
        spawn(t, lv)
      }
      // arrivals light up the receiving brain
      for (let i = bits.length - 1; i >= 0; i--) {
        const bit = bits[i] as Bit
        if (t - bit.born >= bit.dur) {
          if (bit.reverse) {
            warm = Math.min(1, warm + 0.25)
            addSpark(t, 'human', HUMAN_NODES, HUMAN, 16)
          } else {
            flash = Math.min(1, flash + 0.22)
            addSpark(t, 'digital', DIGITAL_NODES, DIGITAL, 18)
          }
          bits.splice(i, 1)
        }
      }
      // idle twinkles: the digital brain is always quietly "on"
      if (Math.random() < dt * (state === 'idle' ? 1.2 : state === 'paused' ? 0.3 : 2.5)) addSpark(t, 'digital', DIGITAL_NODES, DIGITAL, 12)
      if (state === 'listening' && Math.random() < dt * lv.level * 10) addSpark(t, 'human', HUMAN_NODES, HUMAN, 14)

      const targetWarm = state === 'listening' ? lv.level : state === 'speaking' ? 0.55 : 0
      warm += (targetWarm - warm) * Math.min(1, dt * (targetWarm > warm ? 8 : 1.5))
      flash *= Math.exp(-dt * 2.2)

      draw(t, lv, true)
      raf = requestAnimationFrame(step)
    }

    const onResize = () => {
      b = setupCanvas(back)
      f = setupCanvas(front)
      if (reduce) draw(0, SILENT, false)
    }
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize)
    ro?.observe(root)

    if (reduce) {
      draw(0, SILENT, false)
      // Still show that it hears the voice, without motion: the human brain glows with loudness.
      const id =
        state === 'listening'
          ? window.setInterval(() => {
              warm = levelsRef?.current?.level ?? 0
              draw(0, SILENT, false)
            }, 250)
          : 0
      return () => {
        window.clearInterval(id)
        ro?.disconnect()
      }
    }
    raf = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(raf)
      ro?.disconnect()
    }
  }, [state, levelsRef])

  const pct = (v: number, total: number) => `${(v / total) * 100}%`
  return (
    <div
      ref={rootRef}
      aria-hidden
      data-testid="dual-brain"
      data-state={state}
      className={cn('relative aspect-[760/300] w-full select-none transition-[filter,opacity] duration-700', state === 'paused' && 'opacity-60 saturate-50', className)}
    >
      <canvas ref={backRef} className="absolute inset-0 size-full" />
      <img
        ref={humanRef}
        src={humanSrc}
        alt=""
        draggable={false}
        className="absolute will-change-transform"
        style={{ left: pct(HUMAN.x, W), top: pct(HUMAN.y, H), width: pct(HUMAN.w, W) }}
      />
      <img
        ref={digitalRef}
        src={digitalSrc}
        alt=""
        draggable={false}
        className="absolute will-change-transform"
        style={{ left: pct(DIGITAL.x, W), top: pct(DIGITAL.y, H), width: pct(DIGITAL.w, W) }}
      />
      <canvas ref={frontRef} className="absolute inset-0 size-full" />
    </div>
  )
}
