import { useEffect } from 'react'
import { create } from 'zustand'
import { ambienceHub } from './Ambience'
import { useNight } from '../../world/night'
import { useNarration } from '../../world/narration'
import { useForestStore } from '../../store/useForestStore'
import { useSongTrees } from '../../world/songTrees'

/**
 * Baba's flute, played by you, any time (story or free play).
 *
 *  V      take the flute out / put it away
 *  1 - 8  play the notes of a soft pentatonic scale
 *  Shift  hold for the higher octave
 *
 * Each note is a breathy flute tone with a gentle echo through the trees.
 * While it's out, the song playing in the forest goes quiet so you can hear
 * yourself.
 */
interface InstrumentStore { out: boolean; last: number; lastAt: number; set: (p: Partial<Omit<InstrumentStore, 'set'>>) => void }
export const useInstrument = create<InstrumentStore>((set) => ({ out: false, last: -1, lastAt: 0, set: (p) => set(p) }))

// A minor pentatonic over two octaves: D E G A B D E G
const NOTES = [293.66, 329.63, 392.0, 440.0, 493.88, 587.33, 659.25, 783.99]
let bus: { ctx: AudioContext; in: GainNode } | null = null
function voiceBus() {
  const ctx = ambienceHub.ctx, out = ambienceHub.forest
  if (!ctx || !out) return null
  if (bus?.ctx === ctx) return bus
  const input = ctx.createGain(); input.gain.value = 0.9
  // A soft echo, as if from across a clearing
  const delay = ctx.createDelay(1); delay.delayTime.value = 0.32
  const fb = ctx.createGain(); fb.gain.value = 0.3
  const wet = ctx.createGain(); wet.gain.value = 0.35
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400
  input.connect(out); input.connect(delay); delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(wet); wet.connect(out)
  bus = { ctx, in: input }
  return bus
}
let noise: AudioBuffer | null = null
/** One flute note: a sine with a little breath noise and a slow vibrato. */
export function fluteNote(freq: number, len = 0.9) {
  const b = voiceBus()
  if (!b) return
  const { ctx } = b
  if (ctx.state === 'suspended') void ctx.resume()
  const t = ctx.currentTime + 0.005
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq
  const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = freq * 2
  const vib = ctx.createOscillator(); vib.frequency.value = 5.2
  const vg = ctx.createGain(); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(freq * 0.006, t + 0.35)
  vib.connect(vg); vg.connect(o.frequency); vg.connect(o2.frequency)
  if (!noise) { noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 }
  const n = ctx.createBufferSource(); n.buffer = noise
  const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = freq * 2; nf.Q.value = 2
  const ng = ctx.createGain(); ng.gain.value = 0.05
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(0.32, t + 0.06)
  g.gain.setValueAtTime(0.26, t + len * 0.6)
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  const g2 = ctx.createGain(); g2.gain.value = 0.12
  o.connect(g); o2.connect(g2); g2.connect(g); n.connect(nf); nf.connect(ng); ng.connect(g); g.connect(b.in)
  for (const s of [o, o2, vib, n]) { s.start(t); s.stop(t + len + 0.05) }
}

export default function Instrument() {
  useEffect(() => {
    const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') }
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.altKey || typing() || !useNight.getState().awake || useNarration.getState().now) return
      const st = useInstrument.getState()
      if (e.code === 'KeyV') {
        const out = !st.out
        st.set({ out })
        const fs = useForestStore.getState()
        if (out && fs.isPlaying) fs.setIsPlaying(false)
        useSongTrees.getState().showToast(out ? 'You take out Baba\'s flute. Play with 1 to 8 (hold Shift for higher). V to put it away.' : 'You put the flute away.')
        return
      }
      if (!st.out) return
      const m = /^Digit([1-8])$/.exec(e.code)
      if (!m) return
      e.preventDefault()
      const i = Number(m[1]) - 1
      fluteNote(NOTES[i] * (e.shiftKey ? 2 : 1))
      st.set({ last: i, lastAt: performance.now() })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return null
}
