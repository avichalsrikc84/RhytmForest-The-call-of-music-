import { ambienceHub } from './Ambience'
import { CABIN_DOOR } from '../../world/layout'
import * as synth from './nightSynth'
import { soundCaption } from '../../world/voice'
/** Captions for the night's sounds. */
const SHOT_CAPTION: Record<string, string> = {
  howl: '[A howl in the dark]', heartbeat: '[Your heart is pounding]', whisper: '[Someone whispers]',
  scream: '[A scream]', thunder: '[Thunder]', creak: '[Something creaks]', growl: '[A low growl]', owl: '[An owl hoots]',
}

/**
 * Sounds for the Challava night, played through the forest's audio engine.
 * Short recordings are decoded once; long ones (drone, chant, wind) stream.
 * A missing file just stays silent.
 * Recordings: Wikimedia Commons — see public/audio/night/CREDITS.txt.
 */
const D = '/audio/night/'
const SHOTS = {
  knock: 'knock.ogg', howl: 'howl.ogg', heartbeat: 'heartbeat.ogg', whisper: 'whisper.ogg',
  scream: 'scream.mp3', thunder: 'thunder.mp3', creak: 'creak.mp3', growl: 'growl.mp3',
  // The forest's own owl recording: the Challava mimics it
  owl: '/audio/owl.mp3',
} as const
type Shot = keyof typeof SHOTS
type Where = 'creature' | 'door' | 'wall' | 'flat'
type Loop = 'drone' | 'wind' | 'heart' | 'growl'

class NightAudio {
  private ctx: AudioContext | null = null
  private bufs: Partial<Record<Shot, AudioBuffer>> = {}
  private out: Record<Where, AudioNode> | null = null
  private pan: Record<Exclude<Where, 'flat'>, PannerNode> | null = null
  private loops: Partial<Record<Loop, { g: GainNode; src?: AudioBufferSourceNode; el?: HTMLAudioElement }>> = {}
  private chantEl: HTMLAudioElement | null = null
  private chantG: GainNode | null = null

  /** Connects to the forest's audio engine once it exists. Returns false until then. */
  ready() {
    const hub = ambienceHub
    if (!hub.ctx || !hub.master || !hub.outdoor) { this.ctx = null; return false }
    if (this.ctx === hub.ctx) return true
    // (New engine: build everything again)
    const ctx = this.ctx = hub.ctx
    this.bufs = {}; this.loops = {}; this.chantG = null; this.chantEl = null
    const panner = (ref: number, roll: number) => {
      const p = ctx.createPanner()
      p.panningModel = 'HRTF'; p.distanceModel = 'inverse'
      p.refDistance = ref; p.rolloffFactor = roll; p.maxDistance = 90
      return p
    }
    // The creature is outside: its sounds go through the "outdoor" filter, so
    // they're muffled while you're in the cabin. Knocks and scrapes are on the
    // walls themselves, so they're heard clearly inside, a little dulled.
    const creature = panner(3, 1.1); creature.connect(hub.outdoor)
    const dull = (f: number) => { const b = ctx.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = f; b.connect(hub.master!); return b }
    const door = panner(1.4, 1.3); door.connect(dull(2600))
    door.positionX.value = CABIN_DOOR.x; door.positionY.value = 1.2; door.positionZ.value = CABIN_DOOR.z
    const wall = panner(1.4, 1.2); wall.connect(dull(1700))
    this.pan = { creature, door, wall }
    this.out = { creature, door, wall, flat: hub.master }

    for (const [k, file] of Object.entries(SHOTS) as [Shot, string][]) {
      fetch(file.startsWith('/') ? file : D + file).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .then((b) => {
          this.bufs[k] = b
          if (k === 'heartbeat') this.loops.heart = this.bufLoop(b, hub.master!)
          if (k === 'growl') this.loops.growl = this.bufLoop(b, creature, 0.5)   // throat singing, an octave down
        })
        .catch(() => {
          // Not downloaded: use a generated stand-in where there is one
          const gen = k === 'thunder' ? synth.thunder : k === 'creak' ? synth.scrape : k === 'growl' ? synth.growl : null
          if (!gen || this.ctx !== ctx) return
          const b = gen(ctx)
          this.bufs[k] = b
          if (k === 'growl') this.loops.growl = this.bufLoop(b, creature, 1)
        })
    }
    this.loops.drone = this.stream('drone.mp3', hub.master, () => synth.drone(ctx))
    this.loops.wind = this.stream('windhowl.ogg', hub.outdoor)
    return true
  }

  private bufLoop(b: AudioBuffer, to: AudioNode, rate = 1) {
    const ctx = this.ctx!
    const src = ctx.createBufferSource()
    src.buffer = b; src.loop = true; src.playbackRate.value = rate
    const g = ctx.createGain(); g.gain.value = 0
    src.connect(g).connect(to)
    src.start(0, Math.random() * b.duration * 0.5)
    return { g, src }
  }

  /** A long recording, streamed. If it's missing, `fallback` makes a looping stand-in. */
  private stream(file: string, to: AudioNode, fallback?: () => AudioBuffer) {
    const ctx = this.ctx!
    const el = new Audio(D + file)
    el.loop = true; el.preload = 'auto'
    const g = ctx.createGain(); g.gain.value = 0
    ctx.createMediaElementSource(el).connect(g)
    g.connect(to)
    const entry: { g: GainNode; el?: HTMLAudioElement; src?: AudioBufferSourceNode } = { g, el }
    if (fallback) el.addEventListener('error', () => {
      if (this.ctx !== ctx) return
      entry.el = undefined
      const src = ctx.createBufferSource()
      src.buffer = fallback(); src.loop = true
      src.connect(g); src.start()
      entry.src = src
    }, { once: true })
    return entry
  }

  /** Fade a background layer to a level (0 stops a streamed one once it's quiet). */
  loop(name: Loop, gain: number, rate?: number) {
    const l = this.loops[name]
    if (!l || !this.ctx) return
    const now = this.ctx.currentTime
    l.g.gain.setTargetAtTime(gain, now, gain > l.g.gain.value ? 0.6 : 1.2)
    if (rate && l.src) l.src.playbackRate.setTargetAtTime(rate, now, 0.5)
    if (l.el) {
      if (gain > 0.001 && l.el.paused) l.el.play().catch(() => {})
      else if (gain <= 0.001 && !l.el.paused && l.g.gain.value < 0.003) l.el.pause()
    }
  }

  /** Where the creature's sounds come from. */
  place(where: 'creature' | 'wall', x: number, y: number, z: number) {
    const p = this.pan?.[where]
    if (!p) return
    p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z
  }

  /** A one-off sound. */
  play(name: Shot, where: Where, opts: { gain?: number; rate?: number; offset?: number; dur?: number; quiet?: boolean } = {}): void {
    if (!opts.quiet) soundCaption(name === 'knock' ? (where === 'door' ? '[Knocking at the door]' : where === 'wall' ? '[Knocking on the wall]' : '[Knocking]') : SHOT_CAPTION[name] ?? '')
    // No scream recording: the howl, sped up into a shriek
    if (name === 'scream' && !this.bufs.scream && this.bufs.howl) {
      return this.play('howl', where, { gain: (opts.gain ?? 1) * 0.9, rate: (opts.rate ?? 1) * 2.4, offset: 2.2, dur: 1.5, quiet: true })
    }
    const b = this.bufs[name]
    if (!b || !this.ctx || !this.out) return
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = b
    src.playbackRate.value = opts.rate ?? 1
    const g = ctx.createGain()
    const t = ctx.currentTime
    const dur = Math.min(opts.dur ?? b.duration, b.duration - (opts.offset ?? 0))
    g.gain.setValueAtTime(opts.gain ?? 1, t)
    if (opts.dur) {               // fade the tail of a clipped sound
      g.gain.setValueAtTime(opts.gain ?? 1, t + Math.max(0, dur / src.playbackRate.value - 0.4))
      g.gain.linearRampToValueAtTime(0, t + dur / src.playbackRate.value)
    }
    src.connect(g).connect(this.out[where])
    src.start(t, opts.offset ?? 0, dur)
  }

  /**
   * Load and decode everything (and build any generated stand-ins) now, in a
   * quiet moment, so nothing has to be prepared while the night is happening.
   */
  prepare() {
    if (!this.ready()) return
    this.ensureChant()
    this.ensureFlute()
  }
  private fluteG: GainNode | null = null
  private fluteCtx: AudioContext | null = null
  /** Baba's flute (generated once, then looped quietly until you play). */
  private ensureFlute() {
    const hub = ambienceHub
    if (!hub.master || !this.ctx) return
    if (this.fluteG && this.fluteCtx === this.ctx) return
    const ctx = this.fluteCtx = this.ctx
    const g = this.fluteG = ctx.createGain()
    g.gain.value = 0
    g.connect(hub.master)
    const src = ctx.createBufferSource()
    src.buffer = synth.flute(ctx); src.loop = true
    src.connect(g); src.start()
  }
  fluteStart() {
    if (!this.ready()) return
    this.ensureFlute()
    this.fluteG?.gain.setTargetAtTime(0.9, this.ctx!.currentTime, 0.25)
  }
  fluteStop(fade = 0.6) {
    if (!this.fluteG || !this.ctx || this.fluteCtx !== this.ctx) return
    this.fluteG.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3)
  }

  chantStart() {
    if (!this.ready()) return
    this.ensureChant()
    const el = this.chantEl
    if (el && el.paused) {
      // Start somewhere in the steady middle of the recording
      if (isFinite(el.duration) && el.duration > 60) el.currentTime = 20 + Math.random() * (el.duration - 60)
      el.play().catch(() => {})
    }
    this.chantG!.gain.setTargetAtTime(1.0, this.ctx!.currentTime, 0.35)
  }

  private ensureChant() {
    const hub = ambienceHub
    if (!hub.master || this.chantG) return
    {
      const ctx = this.ctx!
      const g = this.chantG = ctx.createGain()
      g.gain.value = 0
      g.connect(hub.master)
      const el = this.chantEl = new Audio(D + 'chant.mp3')
      el.preload = 'auto'
      ctx.createMediaElementSource(el).connect(g)
      // No recording: a generated monks' hum instead
      el.addEventListener('error', () => {
        if (this.ctx !== ctx) return
        this.chantEl = null
        const src = ctx.createBufferSource()
        src.buffer = synth.chant(ctx); src.loop = true
        src.connect(g); src.start()
      }, { once: true })
    }
  }

  chantStop(fade = 0.8) {
    if (!this.chantG || !this.ctx) return
    this.chantG.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3)
    const el = this.chantEl
    window.setTimeout(() => { if (el && this.chantG && this.chantG.gain.value < 0.01) el.pause() }, fade * 1000 + 600)
  }

  /** Everything quiet (event over). */
  hush() {
    for (const k of Object.keys(this.loops) as Loop[]) this.loop(k, 0)
  }
}

export const nightSound = new NightAudio()
