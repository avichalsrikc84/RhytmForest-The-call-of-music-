/**
 * Generated stand-ins for night sounds whose recordings aren't there.
 * Each returns an AudioBuffer; loops are built to repeat seamlessly.
 */

function onePoleLP(d: Float32Array, cut: number, sr: number) {
  const a = Math.exp(-2 * Math.PI * cut / sr)
  let y = 0
  for (let i = 0; i < d.length; i++) { y = (1 - a) * d[i] + a * y; d[i] = y }
}
/** Two-pole resonant band-pass (RBJ), in place. */
function bandPass(d: Float32Array, f: (i: number) => number, q: number, sr: number) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < d.length; i++) {
    const w = 2 * Math.PI * f(i) / sr, al = Math.sin(w) / (2 * q), c = Math.cos(w)
    const a0 = 1 + al
    const b0 = al / a0, b2 = -al / a0, a1 = -2 * c / a0, a2 = (1 - al) / a0
    const x = d[i]
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x; y2 = y1; y1 = y
    d[i] = y
  }
}
function normalise(d: Float32Array, peak = 0.9) {
  let m = 0
  for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]))
  if (m > 0) for (let i = 0; i < d.length; i++) d[i] *= peak / m
}
function seamless(d: Float32Array, n: number) {
  for (let i = 0; i < n; i++) { const k = i / n; d[i] *= k; d[d.length - 1 - i] *= k }
}

/** Distant thunder: a crack, then a long rolling rumble. */
export function thunder(ctx: BaseAudioContext) {
  const sr = ctx.sampleRate, n = Math.floor(sr * 5)
  const b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0)
  let br = 0
  for (let i = 0; i < n; i++) {
    const t = i / sr
    br = (br + 0.02 * (Math.random() * 2 - 1)) / 1.02
    const swell = 0.6 + 0.4 * Math.sin(t * 3.1) * Math.sin(t * 1.3 + 1)
    const crack = t < 0.18 ? (Math.random() * 2 - 1) * (1 - t / 0.18) * 0.5 : 0
    d[i] = br * 9 * Math.exp(-t / 1.7) * Math.min(1, t / 0.05) * swell + crack
  }
  onePoleLP(d, 420, sr)
  normalise(d)
  return b
}

/** Claws dragged slowly along the logs. */
export function scrape(ctx: BaseAudioContext) {
  const sr = ctx.sampleRate, n = Math.floor(sr * 1.4)
  const b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const grain = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (17 + 6 * Math.sin(t * 5)) * t), 3)
    d[i] = (Math.random() * 2 - 1) * grain * Math.sin(Math.PI * t / 1.4)
  }
  bandPass(d, (i) => 900 - 350 * (i / n), 6, sr)
  normalise(d)
  return b
}

/** A low, wet growl (irregular vocal-fry pulses through throat resonances). Loops. */
export function growl(ctx: BaseAudioContext) {
  const sr = ctx.sampleRate, n = Math.floor(sr * 4)
  const b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0)
  let next = 0
  for (let i = 0; i < n; i++) {
    if (i >= next) {
      const amp = 0.6 + Math.random() * 0.4
      for (let k = 0; k < 220 && i + k < n; k++) d[i + k] += amp * Math.exp(-k / 40) * (Math.random() * 0.6 + 0.7)
      next = i + Math.floor(sr / (38 + Math.random() * 22))
    }
  }
  const a = new Float32Array(d), c = new Float32Array(d)
  bandPass(a, () => 260, 3, sr)
  bandPass(c, () => 780, 4, sr)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    d[i] = (a[i] + c[i] * 0.6) * (0.65 + 0.35 * Math.sin(2 * Math.PI * t * 0.5))
  }
  seamless(d, 2000)
  normalise(d, 0.8)
  return b
}

/** A deep, dark drone with slow beating. Loops every 10 s. */
export function drone(ctx: BaseAudioContext) {
  const sr = ctx.sampleRate, n = sr * 10
  const b = ctx.createBuffer(2, n, sr)
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch)
    let br = 0
    const off = ch * 0.3
    for (let i = 0; i < n; i++) {
      const t = i / sr
      br = (br + 0.02 * (Math.random() * 2 - 1)) / 1.02
      d[i] = 0.5 * Math.sin(2 * Math.PI * 36.7 * t + off) + 0.35 * Math.sin(2 * Math.PI * 55.1 * t) +
        0.22 * Math.sin(2 * Math.PI * 73.3 * t + off) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.2 * t)) +
        br * 4 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.1 * t + ch))
    }
    seamless(d, 3000)
    normalise(d, 0.7)
  }
  return b
}

/**
 * Deep monks' chant (an "om" hum): low voices built from harmonics shaped by
 * the formants of an "o" vowel. Loops every 12 s, swelling like breath.
 */
export function chant(ctx: BaseAudioContext) {
  const sr = ctx.sampleRate, n = sr * 12
  const b = ctx.createBuffer(2, n, sr)
  const formant = (f: number) =>
    Math.exp(-(((f - 430) / 160) ** 2)) + 0.6 * Math.exp(-(((f - 820) / 200) ** 2)) + 0.12 * Math.exp(-(((f - 2700) / 400) ** 2))
  const voices = [{ f0: 65.25, a: 1 }, { f0: 98.0, a: 0.55 }, { f0: 130.5, a: 0.35 }]   // whole cycles in 12 s
  const TABLE = 4096
  const tables = voices.map(({ f0 }) => {
    const tb = new Float32Array(TABLE)
    for (let h = 1; h * f0 < 4000; h++) {
      const amp = formant(h * f0) / Math.sqrt(h)
      const ph = Math.random() * Math.PI * 2
      for (let i = 0; i < TABLE; i++) tb[i] += amp * Math.sin(2 * Math.PI * h * i / TABLE + ph)
    }
    return tb
  })
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch)
    for (let i = 0; i < n; i++) {
      const t = i / sr
      let s = 0
      voices.forEach((v, k) => {
        const p = ((v.f0 * (1 + (ch ? 0.0015 : -0.0015) * k) * t) % 1) * TABLE
        s += tables[k][p | 0] * v.a
      })
      d[i] = s * (0.55 + 0.45 * Math.sin(2 * Math.PI * t / 6 - Math.PI / 2) ** 2)
    }
    seamless(d, 1500)
    normalise(d, 0.75)
  }
  return b
}

/**
 * Baba's bamboo flute: a slow, sad tune in a minor pentatonic scale (D), a
 * breathy sine with vibrato and a little air. Loops every 16 s.
 */
export function flute(ctx: BaseAudioContext) {
  const sr = ctx.sampleRate, LEN = 16, n = sr * LEN
  const b = ctx.createBuffer(2, n, sr)
  const D4 = 293.66
  const st = (k: number) => D4 * 2 ** (k / 12)
  // [semitones above D4, beats]; 1 beat = 0.5 s, 32 beats in all
  const tune: [number, number][] = [
    [0, 2], [3, 1], [5, 1], [7, 3], [5, 1], [3, 2], [0, 2],
    [10, 2], [7, 1], [5, 1], [7, 4], [3, 1], [5, 1], [3, 1], [0, 1], [-2, 2], [0, 6],
  ]
  const mono = new Float32Array(n)
  let t0 = 0
  let phase = 0
  for (const [k, beats] of tune) {
    const dur = beats * 0.5
    const f = st(k)
    const i0 = Math.floor(t0 * sr), i1 = Math.min(n, Math.floor((t0 + dur) * sr))
    for (let i = i0; i < i1; i++) {
      const t = (i - i0) / sr
      const vib = 1 + 0.006 * Math.sin(2 * Math.PI * 5.2 * t) * Math.min(1, t / 0.4)
      phase += 2 * Math.PI * f * vib / sr
      const env = Math.min(1, t / 0.08) * Math.min(1, (dur - t) / 0.12) * (0.85 + 0.15 * Math.sin(Math.PI * t / dur))
      const tone = Math.sin(phase) + 0.18 * Math.sin(2 * phase) + 0.05 * Math.sin(3 * phase)
      mono[i] = tone * env * 0.8 + (Math.random() * 2 - 1) * env * 0.06
    }
    t0 += dur
  }
  // A soft hall: a few quiet echoes
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch)
    d.set(mono)
    for (const [delay, g] of [[0.19 + ch * 0.03, 0.3], [0.41 + ch * 0.05, 0.18], [0.73, 0.1]] as [number, number][]) {
      const off = Math.floor(delay * sr)
      for (let i = 0; i < n; i++) d[(i + off) % n] += mono[i] * g
    }
    onePoleLP(d, 5200, sr)
    normalise(d, 0.6)
  }
  return b
}
