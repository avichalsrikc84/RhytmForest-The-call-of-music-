import { ambienceHub } from './Ambience'

/**
 * A vehicle going by: a rising and falling roar of tyres and engine, panned across.
 * `deep` is for a truck (low engine), 0 for a car (a lighter whoosh).
 */
export function vehicleSound(x: number, z: number, deep = 1) {
  const ctx = ambienceHub.ctx, out = ambienceHub.forest
  if (!ctx || !out) return null
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const n = ctx.createBufferSource(); n.buffer = b; n.loop = true
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500
  const eng = ctx.createOscillator(); eng.type = 'sawtooth'; eng.frequency.value = 48 + (1 - deep) * 40
  const eg = ctx.createGain(); eg.gain.value = 0.25 * (0.3 + 0.7 * deep)
  const g = ctx.createGain(); g.gain.value = 0
  const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.refDistance = 6; p.rolloffFactor = 1.2
  p.positionX.value = x; p.positionY.value = 1; p.positionZ.value = z
  n.connect(f); eng.connect(eg); eg.connect(f); f.connect(g); g.connect(p); p.connect(out)
  n.start(); eng.start()
  return {
    at: (px: number, pz: number, near: number) => {
      p.positionX.value = px; p.positionZ.value = pz
      g.gain.setTargetAtTime((0.5 + 0.4 * deep) * near, ctx.currentTime, 0.1)
      f.frequency.setTargetAtTime(300 + near * 1500, ctx.currentTime, 0.1)
    },
    stop: () => { g.gain.setTargetAtTime(0, ctx.currentTime, 0.5); window.setTimeout(() => { try { n.stop(); eng.stop(); p.disconnect() } catch { /* gone */ } }, 3000) },
  }
}
export type VehicleSound = NonNullable<ReturnType<typeof vehicleSound>>
