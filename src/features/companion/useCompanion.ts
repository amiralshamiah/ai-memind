// PROTOTYP – nur intern: Begleitmodus. While patient mode is open: microphone (levels, audio chunks,
// live speech-to-text in the browser), camera photos of the surroundings, recognition of close people,
// and automatic answers to questions said aloud. See docs/prototype-companion.md.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { callFunction } from '@/lib/functions'
import { SILENT, computeLevels, smoothLevels, type AudioLevels } from '@/features/voice/audioLevels'
import { isSpeaking, speak, speakHint } from '@/features/hints/speech'
import type { HintView } from '@/features/hints/types'
import { buildReferences, descriptorsOf, matchDescriptors, type Reference } from './faces'
import { assistStep, classifyUtterance, readingMs, shouldAnnounce, type Stage } from './logic'

export interface CompanionPerson {
  id: string
  name: string
  relation: string | null
  photoUrl?: string
}

export interface Exchange {
  question: string
  view: HintView | null
  at: number
  /** self: the patient asked; other: someone asked the patient (help only after hesitation) */
  mode: 'self' | 'other'
  /** the current hint has been said aloud and is shown */
  revealed: boolean
}

interface Assist {
  view: HintView
  question: string
  mode: 'self' | 'other'
  since: number
  lastHintAt: number | null
}

export interface HistoryItem {
  question: string
  answer: string
  at: number
  kind: 'protocol' | 'memory' | 'person'
}

export interface Sighting {
  personId: string
  at: string
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onend: (() => void) | null
  onstart: (() => void) | null
  onerror: ((e: { error: string }) => void) | null
  start(): void
  stop(): void
  abort(): void
}

const AUDIO_CHUNK_MS = 60_000

function speechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function useCompanion(opts: {
  circleId: string
  enabled: boolean
  photoSeconds: number
  people: CompanionPerson[]
  /** seconds the patient gets to answer a question before the quiet help starts */
  hesitationSeconds?: number
  /** seconds between two automatic hints */
  hintEverySeconds?: number
  /** how others address the patient ("Peter, weißt du …") */
  patientNames?: string[]
}) {
  const { circleId, enabled, photoSeconds, people, hesitationSeconds = 4, hintEverySeconds = 8, patientNames = [] } = opts
  const namesRef = useRef(patientNames)
  useEffect(() => {
    namesRef.current = patientNames
  }, [patientNames])
  const [stage, setStage] = useState<Stage>('ambient')
  const [paused, setPaused] = useState(false)
  const [interim, setInterim] = useState('')
  /** the last phrase heard that was not a question: shown briefly, so one can see Memind listens */
  const [heard, setHeard] = useState<string | null>(null)
  const heardTimer = useRef<number | undefined>(undefined)
  const [exchange, setExchange] = useState<Exchange | null>(null)
  const [sightings, setSightings] = useState<Sighting[]>([])
  const [announced, setAnnounced] = useState<Sighting | null>(null)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [status, setStatus] = useState({ mic: 'off', camera: 'off', speech: 'off', faces: 'off' })
  const levelsRef = useRef<AudioLevels>(SILENT)
  const busy = useRef(false) // a question is being looked up
  const pending = useRef<{ question: string; mode: 'self' | 'other'; personId?: string } | null>(null)
  const helpRef = useRef<((q: string, m: 'self' | 'other', p?: string) => Promise<void>) | null>(null)
  const lastSeen = useRef(new Map<string, number>())
  const refs = useRef<Reference[]>([])
  const peopleRef = useRef(people)
  useEffect(() => {
    peopleRef.current = people
  }, [people])
  const stageTimer = useRef<number | undefined>(undefined)

  // today's sightings (also those before this screen was opened)
  useEffect(() => {
    if (!enabled) return
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    void supabase
      .from('ambient_segments')
      .select('people, at')
      .eq('circle_id', circleId)
      .eq('kind', 'presence')
      .gte('at', start.toISOString())
      .order('at')
      .then(({ data }) => {
        const list = ((data ?? []) as { people: string[]; at: string }[]).flatMap((r) => r.people.map((personId) => ({ personId, at: r.at })))
        for (const s of list) lastSeen.current.set(s.personId, Date.parse(s.at))
        setSightings(list)
      })
  }, [circleId, enabled])

  const later = useCallback((ms: number, next: Stage) => {
    window.clearTimeout(stageTimer.current)
    stageTimer.current = window.setTimeout(() => setStage((s) => (s === 'paused' || s === 'off' ? s : next)), ms)
  }, [])

  const saveSegment = useCallback(
    async (row: { kind: 'speech' | 'audio' | 'photo' | 'presence' | 'assist'; transcript?: string; is_question?: boolean; storage_path?: string; people?: string[] }) => {
      const { data } = await supabase.from('ambient_segments').insert({ circle_id: circleId, at: new Date().toISOString(), ...row }).select('id').single()
      return (data?.id as string | undefined) ?? null
    },
    [circleId],
  )

  const assist = useRef<Assist | null>(null)
  const sightingsRef = useRef<Sighting[]>([])
  useEffect(() => {
    sightingsRef.current = sightings
  }, [sightings])

  /** Says the current hint in the patient's own voice (cloned, if allowed) and logs it for the family. */
  const sayStep = useCallback(
    (view: HintView) => {
      const step = view.steps[view.steps.length - 1]
      if (!step) return
      void speakHint({ requestId: view.request_id, level: step.level, text: step.text, cloned: Boolean(view.cloned_voice) })
      void saveSegment({ kind: 'assist', transcript: `${view.max_level > 1 ? `Hinweis ${step.level} von ${view.max_level}: ` : ''}${step.text}` })
    },
    [saveSegment],
  )

  const finish = useCallback(
    (how: 'remembered' | 'close' | 'keep') => {
      const a = assist.current
      assist.current = null
      if (a && how !== 'keep') void callFunction('hints', { action: how, request_id: a.view.request_id }).catch(() => undefined)
      if (how === 'remembered') setExchange(null)
      setStage('answer')
      later(4000, 'ambient')
    },
    [later],
  )

  const reveal = useCallback(() => {
    const a = assist.current
    if (!a) return
    a.lastHintAt = Date.now()
    const shown = a.view.steps[a.view.steps.length - 1]?.text
    if (shown) {
      const kind: HistoryItem['kind'] = (a.view as { from_protocol?: boolean }).from_protocol ? 'protocol' : a.view.kind === 'person' ? 'person' : 'memory'
      setHistory((h) => [{ question: a.question, answer: shown, at: Date.now(), kind }, ...h].slice(0, 20))
    }
    setExchange((e) => (e ? { ...e, view: a.view, revealed: true } : e))
    const single = a.view.max_level <= 1
    setStage(single || a.mode === 'self' ? 'speaking' : 'assisting')
    sayStep(a.view)
    if (single) {
      // a fact from today's protocol: said once, then calm again
      assist.current = null
      later(readingMs(a.view.steps[a.view.steps.length - 1]?.text ?? ''), 'answer')
    }
  }, [later, sayStep])

  const nextHint = useCallback(async () => {
    const a = assist.current
    if (!a) return
    a.lastHintAt = Date.now() // no double step while the request runs
    try {
      const view = await callFunction<HintView>('hints', { action: 'next', request_id: a.view.request_id })
      if (assist.current !== a) return
      a.view = view
      a.lastHintAt = Date.now()
      setExchange((e) => (e ? { ...e, view, revealed: true } : e))
      setStage('assisting')
      sayStep(view)
    } catch {
      finish('keep')
    }
  }, [finish, sayStep])

  /**
   * Help with a question, fully automatic. The patient's own question is helped at once; a question someone
   * asked the patient first gives the patient time (hesitation), then hints follow one by one, in the
   * patient's voice, until the patient answers or recognises it.
   */
  const help = useCallback(
    async (question: string, mode: 'self' | 'other', personId?: string) => {
      if (busy.current) {
        // still answering the last one: keep the newest question and answer it right after
        pending.current = { question, mode, personId }
        return
      }
      busy.current = true
      if (assist.current) finish('close')
      setExchange({ question, view: null, at: Date.now(), mode, revealed: false })
      setStage(mode === 'self' ? 'hearing' : 'waiting')
      const since = Date.now()
      if (mode === 'self') {
        await new Promise((r) => setTimeout(r, 600))
        setStage('thinking')
      }
      let view: HintView | null
      try {
        // the digest helps with things said earlier; never wait for it longer than 4 s
        await Promise.race([callFunction('ambient', { action: 'digest', circle_id: circleId }).catch(() => undefined), new Promise((r) => setTimeout(r, 4000))])
        view = personId
          ? await callFunction<HintView>('hints', { action: 'person', circle_id: circleId, person_id: personId })
          : await callFunction<HintView>('hints', { action: 'ask', circle_id: circleId, question })
      } catch {
        view = null
      }
      busy.current = false
      const queued = pending.current
      pending.current = null
      if (queued) {
        void helpRef.current?.(queued.question, queued.mode, queued.personId)
        return
      }
      if (!view || view.status !== 'open') {
        if (mode === 'other') {
          // nothing to help with: stay quiet, the conversation goes on
          setExchange(null)
          setStage('ambient')
          return
        }
        const text = view?.steps[0]?.text ?? 'Ich finde gerade nichts dazu. Frag gern später noch einmal.'
        setExchange({ question, view, at: Date.now(), mode, revealed: true })
        setStage('speaking')
        speak(text)
        later(readingMs(text), 'answer')
        return
      }
      assist.current = { view, question, mode, since, lastHintAt: null }
      if (mode === 'self') reveal()
    },
    [circleId, finish, later, reveal],
  )
  useEffect(() => {
    helpRef.current = help
  }, [help])

  // the automatic clock: first hint after the hesitation, then the next ones while the patient searches
  useEffect(() => {
    if (!enabled || paused) return
    const id = window.setInterval(() => {
      const a = assist.current
      if (!a) return
      const step = assistStep({
        waitingSince: a.since,
        now: Date.now(),
        hesitationMs: a.mode === 'self' ? 0 : hesitationSeconds * 1000,
        lastHintAt: a.lastHintAt,
        hintEveryMs: hintEverySeconds * 1000,
        level: a.lastHintAt === null ? 0 : a.view.level,
        maxLevel: a.view.max_level,
      })
      if (step === 'first_hint') reveal()
      else if (step === 'next_hint') void nextHint()
      else if (step === 'done' && a.lastHintAt && Date.now() - a.lastHintAt > hintEverySeconds * 1000) finish('close')
    }, 400)
    return () => window.clearInterval(id)
  }, [enabled, paused, hesitationSeconds, hintEverySeconds, reveal, nextHint, finish])

  /** Everything heard (or typed) goes through here: the system decides by itself whether to help. */
  const hear = useCallback(
    async (text: string) => {
      const t = text.trim()
      if (!t) return
      const kind = classifyUtterance(t, namesRef.current)
      await saveSegment({ kind: 'speech', transcript: t, is_question: kind.endsWith('question') || kind === 'who_am_i' || kind === 'who_is_that' })
      const a = assist.current
      if (kind === 'recognised') {
        if (a) finish('remembered')
        return
      }
      if (kind === 'filler') {
        // searching for the word: help now instead of waiting the full hesitation
        if (a && a.lastHintAt === null) a.since = Date.now() - hesitationSeconds * 1000
        return
      }
      if (kind === 'statement') {
        // an answer (from the patient or the others): the help steps back quietly
        if (a) finish('close')
        setHeard(t)
        window.clearTimeout(heardTimer.current)
        heardTimer.current = window.setTimeout(() => setHeard(null), 7000)
        return
      }
      setHeard(null)
      if (kind === 'who_is_that') {
        // the person asked: the one recognised most recently (last 10 minutes) is meant
        const recent = [...sightingsRef.current].reverse().find((x) => Date.now() - Date.parse(x.at) < 10 * 60_000)
        await help(t, 'self', recent?.personId)
        return
      }
      if (kind === 'who_am_i') {
        const recent = [...sightingsRef.current].reverse().find((x) => Date.now() - Date.parse(x.at) < 15 * 60_000)
        await help(t, 'other', recent?.personId)
        return
      }
      await help(t, kind === 'self_question' ? 'self' : 'other')
    },
    [finish, help, hesitationSeconds, saveSegment],
  )

  /** Manual buttons on the card (optional; everything also happens by itself). */
  const hintAction = useCallback(
    async (action: 'next' | 'remembered' | 'close') => {
      if (action === 'next') return void nextHint()
      if (assist.current) return finish(action)
      const req = exchange?.view?.request_id
      if (req) void callFunction('hints', { action, request_id: req }).catch(() => undefined)
      setExchange(null)
    },
    [exchange, finish, nextHint],
  )

  // references of close people for recognition (on the device)
  useEffect(() => {
    if (!enabled || paused) return
    const withPhotos = people.filter((p) => p.photoUrl) as Required<CompanionPerson>[]
    if (!withPhotos.length || refs.current.length) return
    let active = true
    setStatus((s) => ({ ...s, faces: 'loading' }))
    buildReferences(withPhotos.map((p) => ({ id: p.id, photoUrl: p.photoUrl })))
      .then((r) => {
        if (!active) return
        refs.current = r
        setStatus((s) => ({ ...s, faces: r.length ? 'ready' : 'none' }))
      })
      .catch(() => active && setStatus((s) => ({ ...s, faces: 'error' })))
    return () => {
      active = false
    }
  }, [enabled, paused, people])

  // capture: microphone, speech recognition, camera
  useEffect(() => {
    if (!enabled || paused) {
      levelsRef.current = SILENT
      return
    }
    let stopped = false
    const cleanups: (() => void)[] = []

    // 1. microphone: levels for the brain + audio chunks
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setStatus((s) => ({ ...s, mic: 'unsupported' }))
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
        if (stopped) return stream.getTracks().forEach((t) => t.stop())
        setStatus((s) => ({ ...s, mic: 'on' }))
        const ctx = new AudioContext()
        const src = ctx.createMediaStreamSource(stream)
        const an = ctx.createAnalyser()
        an.fftSize = 512
        src.connect(an)
        const time = new Uint8Array(an.fftSize)
        const freq = new Uint8Array(an.frequencyBinCount)
        let raf = 0
        const tick = () => {
          an.getByteTimeDomainData(time)
          an.getByteFrequencyData(freq)
          levelsRef.current = smoothLevels(levelsRef.current, computeLevels(time, freq))
          raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
        let recorder: MediaRecorder | null = null
        let chunkTimer = 0
        const record = () => {
          if (stopped || typeof MediaRecorder === 'undefined') return
          const parts: Blob[] = []
          recorder = new MediaRecorder(stream)
          recorder.ondataavailable = (e) => e.data.size && parts.push(e.data)
          recorder.onstop = () => {
            const blob = new Blob(parts, { type: recorder?.mimeType || 'audio/webm' })
            if (blob.size > 2000) {
              const path = `${circleId}/ambient/${crypto.randomUUID()}.webm`
              void supabase.storage.from('audio').upload(path, blob, { contentType: blob.type }).then(({ error }) => {
                if (!error) void saveSegment({ kind: 'audio', storage_path: path })
              })
            }
            if (!stopped) record()
          }
          recorder.start()
          chunkTimer = window.setTimeout(() => recorder?.state === 'recording' && recorder.stop(), AUDIO_CHUNK_MS)
        }
        record()
        cleanups.push(() => {
          cancelAnimationFrame(raf)
          window.clearTimeout(chunkTimer)
          if (recorder?.state === 'recording') recorder.stop()
          stream.getTracks().forEach((t) => t.stop())
          void ctx.close()
          levelsRef.current = SILENT
        })
      } catch {
        setStatus((s) => ({ ...s, mic: 'denied' }))
      }
    })()

    // 2. speech → text in the browser (Chrome, Safari)
    const Ctor = speechRecognitionCtor()
    if (Ctor) {
      // Browsers end recognition often (silence, own audio, Safari after each phrase). Exactly one session runs
      // at a time: every session carries its own generation, events of an older one are ignored, and a new
      // one starts only after the current one has ended. A watchdog revives a session that hangs.
      let rec: InstanceType<typeof Ctor> | null = null
      let gen = 0
      let state: 'idle' | 'starting' | 'running' | 'ending' = 'idle'
      let lastEvent = Date.now()
      let retry = 0
      const schedule = (ms: number) => {
        window.clearTimeout(retry)
        retry = window.setTimeout(start, ms)
      }
      const start = () => {
        if (stopped || state !== 'idle') return
        const my = ++gen
        const r = new Ctor()
        rec = r
        r.lang = 'de-DE'
        r.continuous = true
        r.interimResults = true
        r.onstart = () => {
          if (my !== gen) return
          state = 'running'
          lastEvent = Date.now()
          setStatus((s) => ({ ...s, speech: 'on' }))
        }
        r.onresult = (e) => {
          if (my !== gen) return
          lastEvent = Date.now()
          // what Memind says itself is not heard as the patient
          if (isSpeaking()) return setInterim('')
          let partial = ''
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const x = e.results[i]!
            if (x.isFinal) void hear(x[0].transcript)
            else partial += x[0].transcript
          }
          setInterim(partial)
          if (partial && !busy.current) setStage('hearing')
          else if (!partial && !busy.current) setStage((st) => (st === 'hearing' ? 'ambient' : st))
        }
        r.onerror = (e) => {
          if (my !== gen) return
          if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setStatus((st) => ({ ...st, speech: 'denied' }))
        }
        r.onend = () => {
          if (my !== gen) return
          state = 'idle'
          setInterim('')
          if (!stopped) schedule(300)
        }
        state = 'starting'
        lastEvent = Date.now()
        try {
          r.start()
        } catch {
          state = 'idle'
          schedule(1500)
        }
      }
      start()
      const watchdog = window.setInterval(() => {
        if (stopped) return
        const quiet = Date.now() - lastEvent
        if (state === 'idle') return start()
        // a session that never started, or has been silent for a long time without ending: replace it
        if ((state === 'starting' && quiet > 8000) || (state === 'running' && quiet > 45_000)) {
          const old = rec
          gen++ // ignore everything the old session still sends
          state = 'idle'
          try {
            old?.abort()
          } catch {
            /* already ended */
          }
          schedule(500)
        }
      }, 4000)
      cleanups.push(() => {
        window.clearInterval(watchdog)
        window.clearTimeout(retry)
        gen++
        try {
          rec?.abort()
        } catch {
          /* already ended */
        }
      })
    } else queueMicrotask(() => setStatus((s) => ({ ...s, speech: 'unsupported' })))

    // 3. camera: a photo of the surroundings every photoSeconds; recognise close people
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } })
        if (stopped) return stream.getTracks().forEach((t) => t.stop())
        const video = document.createElement('video')
        video.muted = true
        video.playsInline = true
        video.srcObject = stream
        await video.play()
        setStatus((s) => ({ ...s, camera: 'on' }))
        const snap = async () => {
          if (stopped || !video.videoWidth) return
          const scale = Math.min(1, 1024 / Math.max(video.videoWidth, video.videoHeight))
          const canvas = document.createElement('canvas')
          canvas.width = Math.round(video.videoWidth * scale)
          canvas.height = Math.round(video.videoHeight * scale)
          canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
          let found: string[] = []
          if (refs.current.length) {
            try {
              found = matchDescriptors(await descriptorsOf(canvas), refs.current)
            } catch {
              found = []
            }
          }
          const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.8))
          if (blob) {
            const path = `${circleId}/ambient/${crypto.randomUUID()}.jpg`
            const { error } = await supabase.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' })
            if (!error) {
              const id = await saveSegment({ kind: 'photo', storage_path: path, people: found })
              if (id) void callFunction('ambient', { action: 'describe', segment_id: id }).catch(() => undefined)
            }
          }
          const now = Date.now()
          const fresh = found.filter((id) => shouldAnnounce(lastSeen.current.get(id), now))
          for (const id of found) lastSeen.current.set(id, now)
          if (fresh.length) {
            await saveSegment({ kind: 'presence', people: fresh })
            const at = new Date().toISOString()
            setSightings((list) => [...list, ...fresh.map((personId) => ({ personId, at }))])
            const p = peopleRef.current.find((x) => x.id === fresh[0])
            if (p) {
              // silent by default: the name is shown on the screen; Memind says it only when asked
              // ("Wer ist das?") or when the person hesitates after being asked (see hear())
              setAnnounced({ personId: p.id, at })
            }
          }
        }
        const first = window.setTimeout(() => void snap(), 4000)
        const every = window.setInterval(() => void snap(), photoSeconds * 1000)
        cleanups.push(() => {
          window.clearTimeout(first)
          window.clearInterval(every)
          stream.getTracks().forEach((t) => t.stop())
        })
      } catch {
        setStatus((s) => ({ ...s, camera: 'denied' }))
      }
    })()

    return () => {
      stopped = true
      cleanups.forEach((c) => c())
      setStage('ambient') // the next start begins calm
      setStatus({ mic: 'off', camera: 'off', speech: 'off', faces: refs.current.length ? 'ready' : 'off' })
    }
  }, [enabled, paused, circleId, photoSeconds, hear, saveSegment])

  // the screen is hidden: pause (the browser would cut the microphone anyway)
  useEffect(() => {
    const onVis = () => document.hidden && setPaused(true)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => () => window.clearTimeout(stageTimer.current), [])

  // what the screen shows: off and paused come from the switches, the rest from the conversation
  const shown: Stage = !enabled ? 'off' : paused ? 'paused' : stage
  return { heard, history, stage: shown, paused, setPaused, levelsRef, interim, exchange, hintAction, sightings, announced, status, hear }
}
