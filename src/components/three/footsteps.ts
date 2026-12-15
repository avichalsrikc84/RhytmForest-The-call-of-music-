import { ambienceHub } from './Ambience'

/**
 * Footsteps, built from noise: a dry crunch on the leaf litter, a hollow knock
 * on the porch and cabin planks. Six takes of each, so no two steps in a row
 * sound the same. Played through the forest volume.
 */
export type Surface = 'leaves' | 'wood'

const TAKES = 6
let ctxFor: AudioContext | null = null
let bufs: Record<Surface, AudioBuffer[]> | null = null
let last = -1

function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}

/** One step on dry leaves: a soft heel thud, then a crackle of breaking leaves. */
function leafStep(ctx: BaseAudioContext, seed: number) {
  const r = rng(seed)
  const sr = ctx.sampleRate, n = Math.floor(sr * 0.42)
  const b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0)
  // Crackle: many tiny clicks, densest just after the foot lands
  for (let k = 0; k < 340; k++) {
    const t = Math.pow(r(), 1.8) * 0.33 + 0.012
    const i0 = Math.floor(t * sr)
    const amp = (0.25 + r() * 0.75) * Math.exp(-t / 0.13)
    const len = 18 + Math.floor(r() * 60)
    for (let i = 0; i < len && i0 + i < n; i++) d[i0 + i] += (r() * 2 - 1) * amp * Math.exp(-i / (len * 0.3))
  }
  // Brighten: a simple high-pass (leaves are crisp)
  let px = 0, py = 0
  for (let i = 0; i < n; i++) { const y = 0.93 * (py + d[i] - px); px = d[i]; py = y; d[i] = y }
  // The heel: a low, soft thump under the crackle
  for (let i = 0; i < Math.floor(sr * 0.09); i++) {
    const t = i / sr
    d[i] += Math.sin(2 * Math.PI * (70 + r() * 20) * t) * Math.exp(-t / 0.025) * 0.35
  }
  normalise(d, 0.85)
  return b
}

/** One step on wooden planks: a hollow knock that rings briefly, plus a little creak. */
function woodStep(ctx: BaseAudioContext, seed: number) {
  const r = rng(seed)
  const sr = ctx.sampleRate, n = Math.floor(sr * 0.3)
  const b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0)
  const f1 = 110 + r() * 35, f2 = 230 + r() * 60, f3 = 610 + r() * 120
  for (let i = 0; i < n; i++) {
    const t = i / sr
    d[i] = Math.sin(2 * Math.PI * f1 * t) * Math.exp(-t / 0.045) * 0.9 +
      Math.sin(2 * Math.PI * f2 * t) * Math.exp(-t / 0.03) * 0.45 +
      Math.sin(2 * Math.PI * f3 * t) * Math.exp(-t / 0.012) * 0.25 +
      (t < 0.006 ? (r() * 2 - 1) * 0.7 * (1 - t / 0.006) : 0)          // the impact itself
  }
  // A faint board creak on some steps
  if (r() < 0.45) {
    const c0 = Math.floor(sr * 0.05), f = 420 + r() * 200
    for (let i = 0; i < Math.floor(sr * 0.14) && c0 + i < n; i++) {
      const t = i / sr
      const saw = ((t * (f + 90 * Math.sin(t * 40))) % 1) * 2 - 1
      d[c0 + i] += saw * 0.08 * Math.sin(Math.PI * t / 0.14)
    }
  }
  normalise(d, 0.85)
  return b
}

function normalise(d: Float32Array, peak: number) {
  let m = 0
  for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]))
  if (m > 0) for (let i = 0; i < d.length; i++) d[i] *= peak / m
}

/** Builds the takes ahead of time (call once the sound engine is running). */
export function prepareFootsteps() {
  const ctx = ambienceHub.ctx
  if (!ctx || ctx === ctxFor) return
  ctxFor = ctx
  bufs = {
    leaves: Array.from({ length: TAKES }, (_, i) => leafStep(ctx, 11 + i * 97)),
    wood: Array.from({ length: TAKES }, (_, i) => woodStep(ctx, 7 + i * 131)),
  }
}

/** Picking something up: a quick rustle of leaves, a little higher and softer. */
export function playPickup() {
  const ctx = ambienceHub.ctx, out = ambienceHub.forest
  if (!ctx || !out || ctx.state !== 'running') return
  if (ctx !== ctxFor) prepareFootsteps()
  if (!bufs) return
  const src = ctx.createBufferSource()
  src.buffer = bufs.leaves[Math.floor(Math.random() * TAKES)]
  src.playbackRate.value = 1.45
  const g = ctx.createGain()
  g.gain.value = 0.3
  src.connect(g).connect(out)
  src.start()
}

/** One footstep. `run` makes it heavier and quicker. */
export function playFootstep(surface: Surface, run: boolean) {
  const ctx = ambienceHub.ctx, out = ambienceHub.forest
  if (!ctx || !out || ctx.state !== 'running') return
  if (ctx !== ctxFor) prepareFootsteps()
  if (!bufs) return
  let k = Math.floor(Math.random() * TAKES)
  if (k === last) k = (k + 1) % TAKES
  last = k
  const src = ctx.createBufferSource()
  src.buffer = bufs[surface][k]
  src.playbackRate.value = (run ? 1.08 : 1) * (0.94 + Math.random() * 0.12)
  const g = ctx.createGain()
  g.gain.value = (surface === 'wood' ? 0.32 : 0.26) * (run ? 1.35 : 1) * (0.85 + Math.random() * 0.3)
  src.connect(g).connect(out)
  src.start()
}
