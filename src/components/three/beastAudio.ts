import { ambienceHub } from './Ambience'
import { soundCaption } from '../../world/voice'
/** Captions for the sounds that matter (ambient ones like the owl or rustling get none). */
const CAPTION: Partial<Record<Sfx, string>> = {
  growl: '[Growling]', snarl: '[Snarling]', bark: '[A bark]', howl: '[Wolves howling]', roar: '[A bear roars]',
  grunt: '[A boar grunts]', squeal: '[A squeal]', rattle: '[A rattle in the leaves]', hiss: '[Hissing]',
  crack: '[A branch snaps]', steps: '[Footsteps in the leaves]', thud: '[A heavy thud]', buzz: '[Bees buzzing]',
}

/**
 * Short sounds that come from a place in the forest: a wolf's snarl, the
 * bear's roar, a boar's grunt, a snake's rattle, a branch snapping, footsteps
 * in the leaves. Each one gets its own panner, so several can sound at once
 * from different directions (the Chalawa uses these to fool you).
 * Real recordings where we have them (howl, owl), the rest made on the fly.
 */
export type Sfx = 'growl' | 'snarl' | 'bark' | 'howl' | 'roar' | 'grunt' | 'squeal' | 'rattle' | 'hiss' | 'crack' | 'creak' | 'steps' | 'owl' | 'thud' | 'sting' | 'bite' | 'chime' | 'drum' | 'buzz' | 'splash' | 'rustle'

const FILES: Partial<Record<Sfx, string>> = { howl: '/audio/night/howl.ogg', owl: '/audio/owl.mp3' }
const buffers = new Map<string, AudioBuffer | 'loading' | 'failed'>()

function ctxOut() {
  const ctx = ambienceHub.ctx
  const out = ambienceHub.outdoor ?? ambienceHub.forest
  if (!ctx || !out || ctx.state !== 'running') return null
  return { ctx, out }
}
function load(ctx: AudioContext, url: string) {
  if (buffers.has(url)) return
  buffers.set(url, 'loading')
  fetch(url).then((r) => r.arrayBuffer()).then((a) => ctx.decodeAudioData(a))
    .then((b) => buffers.set(url, b)).catch(() => buffers.set(url, 'failed'))
}
/** Fetch the recordings ahead of time (call once audio is running). */
export function prepareBeastSounds() {
  const ctx = ambienceHub.ctx
  if (!ctx) return
  for (const u of Object.values(FILES)) if (u) load(ctx, u)
}

let noiseBuf: AudioBuffer | null = null
function noise(ctx: AudioContext) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true
  return s
}

/** Plays a sound at (x, y, z). `flat`: right in your ears (no position). */
export function spatialSound(name: Sfx, x: number, y: number, z: number, opt: { gain?: number; rate?: number; flat?: boolean } = {}) {
  const io = ctxOut()
  if (!io) return
  if (CAPTION[name] && (opt.gain ?? 1) > 0.15) soundCaption(CAPTION[name]!)
  const { ctx, out } = io
  const t0 = ctx.currentTime + 0.01
  const rate = opt.rate ?? 1
  const vol = ctx.createGain(); vol.gain.value = opt.gain ?? 1
  let dest: AudioNode = vol
  if (!opt.flat) {
    const p = ctx.createPanner()
    p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 3; p.rolloffFactor = 1.1; p.maxDistance = 200
    p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z
    vol.connect(p); p.connect(out)
    dest = vol
  } else vol.connect(out)

  const file = FILES[name]
  if (file) {
    const b = buffers.get(file)
    if (b instanceof AudioBuffer) {
      const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate
      s.connect(dest); s.start(t0); s.onended = () => vol.disconnect()
      return
    }
    load(ctx, file)
    if (name === 'owl') return
  }

  const env = (g: GainNode, a: number, peak: number, hold: number, r: number, at = t0) => {
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(peak, at + a)
    g.gain.setValueAtTime(peak, at + a + hold)
    g.gain.exponentialRampToValueAtTime(0.0001, at + a + hold + r)
    return at + a + hold + r
  }
  const stopAll: AudioScheduledSourceNode[] = []
  let end = t0 + 1
  /** Throat noise: low buzz through a resonant filter, with a tremble. */
  const voice = (f0: number, f1: number, dur: number, peak: number, q = 6, rough = 30) => {
    const o = ctx.createOscillator(); o.type = 'sawtooth'
    o.frequency.setValueAtTime(f0 * rate, t0); o.frequency.linearRampToValueAtTime(f1 * rate, t0 + dur)
    const n = noise(ctx)
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f0 * 3 * rate; bp.Q.value = q
    const g = ctx.createGain()
    const trem = ctx.createOscillator(); trem.frequency.value = rough
    const tg = ctx.createGain(); tg.gain.value = peak * 0.45
    trem.connect(tg); tg.connect(g.gain)
    const ng = ctx.createGain(); ng.gain.value = 0.6
    o.connect(bp); n.connect(ng); ng.connect(bp); bp.connect(g); g.connect(dest)
    end = Math.max(end, env(g, 0.04, peak, dur * 0.6, dur * 0.4))
    stopAll.push(o, n, trem)
  }
  /** A burst of filtered noise (leaves, snaps, rattles). */
  const burst = (at: number, dur: number, freq: number, peak: number, type: BiquadFilterType = 'bandpass', q = 1.2) => {
    const n = noise(ctx)
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq * rate; f.Q.value = q
    const g = ctx.createGain()
    n.connect(f); f.connect(g); g.connect(dest)
    end = Math.max(end, env(g, 0.004, peak, dur * 0.2, dur * 0.8, at))
    n.start(at); n.stop(at + dur + 0.05)
  }
  switch (name) {
    case 'growl': voice(70, 62, 1.4, 0.7, 5, 28); break
    case 'snarl': voice(140, 110, 0.7, 0.8, 4, 45); break
    case 'bark': voice(380, 240, 0.18, 0.9, 3, 60); voice(360, 220, 0.16, 0.7, 3, 60); break
    case 'roar': voice(95, 55, 2.2, 1, 3, 22); break
    case 'grunt': for (let k = 0; k < 3; k++) burst(t0 + k * 0.32, 0.16, 260, 0.9, 'lowpass', 2); voice(90, 80, 0.25, 0.5, 4, 40); break
    case 'squeal': voice(900, 1300, 0.45, 0.6, 8, 70); break
    case 'howl': voice(420, 600, 2.6, 0.5, 14, 6); break
    case 'hiss': burst(t0, 1.1, 5200, 0.6, 'highpass', 0.7); break
    case 'rattle': {
      // A dry buzzing rattle, about 40 clicks a second
      for (let k = 0; k < 70; k++) burst(t0 + k * 0.025, 0.012, 6500, 0.55 * (1 - k / 90), 'highpass', 0.8)
      break
    }
    case 'crack': burst(t0, 0.09, 1800, 1, 'bandpass', 0.8); burst(t0 + 0.07, 0.2, 700, 0.5, 'bandpass', 1); break
    case 'thud': burst(t0, 0.25, 120, 1, 'lowpass', 1); break
    case 'bite': burst(t0, 0.07, 2600, 1, 'bandpass', 2); voice(180, 120, 0.25, 0.8, 4, 50); break
    case 'creak': {
      const o = ctx.createOscillator(); o.type = 'sawtooth'
      o.frequency.setValueAtTime(55 * rate, t0); o.frequency.linearRampToValueAtTime(38 * rate, t0 + 1.4)
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 600; bp.Q.value = 9
      const g = ctx.createGain(); o.connect(bp); bp.connect(g); g.connect(dest)
      end = env(g, 0.15, 0.5, 0.9, 0.4); stopAll.push(o)
      break
    }
    case 'steps': {
      // Slow, heavy footsteps in dry leaves
      for (let k = 0; k < 6; k++) { burst(t0 + k * 0.62, 0.22, 1400, 0.7, 'bandpass', 0.7); burst(t0 + k * 0.62 + 0.02, 0.12, 180, 0.5, 'lowpass', 1) }
      break
    }
    case 'sting': {
      // A low, uneasy swell (the danger warning)
      for (const f of [55, 58.3, 110]) {
        const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f
        const g = ctx.createGain(); o.connect(g); g.connect(dest)
        end = Math.max(end, env(g, 0.3, 0.22, 0.5, 1.2)); stopAll.push(o)
      }
      break
    }
    case 'chime': {
      // A little glassy bell: a note and two soft overtones, ringing out. `rate` is the pitch.
      for (const [m, g, d] of [[1, 0.5, 2.6], [2.76, 0.16, 1.5], [5.4, 0.07, 0.8]] as [number, number, number][]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 523.25 * rate * m
        const gg = ctx.createGain(); o.connect(gg); gg.connect(dest)
        end = Math.max(end, env(gg, 0.004, g, 0.02, d)); stopAll.push(o)
      }
      break
    }
    case 'drum': {
      // A hollow log: a low thump that drops in pitch, with a woody knock on top
      const o = ctx.createOscillator(); o.type = 'sine'
      o.frequency.setValueAtTime(190 * rate, t0); o.frequency.exponentialRampToValueAtTime(70 * rate, t0 + 0.18)
      const g = ctx.createGain(); o.connect(g); g.connect(dest)
      end = Math.max(end, env(g, 0.003, 0.9, 0.04, 0.45)); stopAll.push(o)
      burst(t0, 0.05, 1400, 0.5, 'bandpass', 2)
      break
    }
    case 'buzz': {
      // Bees: a soft, wavering hum
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 190
      const lfo = ctx.createOscillator(); lfo.frequency.value = 7
      const lg = ctx.createGain(); lg.gain.value = 24; lfo.connect(lg); lg.connect(o.frequency)
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 3
      const g = ctx.createGain(); o.connect(f); f.connect(g); g.connect(dest)
      end = Math.max(end, env(g, 0.3, 0.16, 1.4, 0.8)); stopAll.push(o, lfo)
      break
    }
    case 'splash': burst(t0, 0.5, 900, 0.7, 'bandpass', 0.8); burst(t0 + 0.12, 0.35, 2400, 0.35, 'highpass', 0.8); break
    case 'rustle': for (let k = 0; k < 5; k++) burst(t0 + k * 0.07, 0.1, 3000 + k * 300, 0.4, 'bandpass', 0.6); break
    default: break
  }
  for (const s of stopAll) { s.start(t0); s.stop(end + 0.05) }
  window.setTimeout(() => vol.disconnect(), (end - ctx.currentTime + 0.3) * 1000)
}
