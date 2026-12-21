import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useForestStore } from '../../store/useForestStore'
import { daylight } from '../../world/timeOfDay'
import { CAMPFIRE_XZ } from '../../world/layout'
import { playerInCabin } from './Creatures'
import { night as nightEv } from '../../world/night'
import { useSettings } from '../../world/settings'
import { weather } from '../../world/rhythm'
import { thunder as makeThunder } from './nightSynth'
import { seasonNow, seasonLook } from '../../world/seasons'
import { soundCaption, useCaptions, VOICE_DUCK } from '../../world/voice'

let ENGINE: Engine | null = null

/** Distant thunder after a lightning flash (`delay` seconds later, `loud` 0–1). */
export function thunderClap(delay: number, loud: number) {
  const e = ENGINE
  if (!e || e.ctx.state !== 'running') return
  window.setTimeout(() => soundCaption('[Thunder]'), delay * 1000)
  e.thunderBuf ??= makeThunder(e.ctx)
  const src = e.ctx.createBufferSource()
  src.buffer = e.thunderBuf
  src.playbackRate.value = 0.75 + Math.random() * 0.35
  const g = e.ctx.createGain()
  g.gain.value = MIX.thunder * loud
  src.connect(g).connect(e.outdoor)
  src.start(e.ctx.currentTime + delay)
}

/** Rain: soft noise through a band-pass, with a slow swell. */
function rainNode(ctx: AudioContext, out: AudioNode) {
  const len = ctx.sampleRate * 4
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    for (let i = 0; i < len; i++) {
      // Pink-ish noise with tiny drop clicks mixed in
      d[i] = (Math.random() * 2 - 1) * 0.55 + (Math.random() < 0.0016 ? (Math.random() * 2 - 1) * 2.2 : 0)
    }
    for (let i = 0; i < 2000; i++) { const k = i / 2000; d[i] *= k; d[len - 1 - i] *= k }
  }
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.loop = true
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 3200
  bp.Q.value = 0.35
  const g = ctx.createGain()
  g.gain.value = 0
  src.connect(bp).connect(g).connect(out)
  src.start()
  return { g, bp }
}

/**
 * The running sound engine, for other parts of the scene (the night event)
 * to play through. `outdoor` is muffled while you're inside the cabin.
 */
export const ambienceHub: {
  ctx: AudioContext | null
  /** The Challava's sounds (its own volume) */
  master: GainNode | null
  /** …and those of them that are outside (muffled indoors) */
  outdoor: AudioNode | null
  /** Your own sounds in the forest, like footsteps (forest volume) */
  forest: GainNode | null
} = {
  ctx: null, master: null, outdoor: null, forest: null,
}

/**
 * Real forest sound around you, following the clock:
 *  - day: birdsong + a soft woodland bed (streamed, they're long recordings)
 *  - night: crickets, and a tawny owl calling now and then from the dark
 *  - always: wind in the leaves (generated), gusting with the music's energy
 *  - the campfire crackles where it is (3D), louder as you walk up to it
 * Everything outdoors is muffled when you're inside the cabin, and the whole
 * ambience steps back while a song is playing so it never covers the music.
 * Recordings: Wikimedia Commons — see public/audio/CREDITS.txt.
 */

const A = '/audio/'
const MIX = {
  birds: 0.55, bed: 0.3, crickets: 0.11, cricket2: 0.16, wind: 0.07, fire: 2.6, owl: 0.35, rain: 0.5, thunder: 0.9,
  master: 0.9, musicDuck: 0.45,
}

type Engine = ReturnType<typeof createEngine>

function streamed(ctx: AudioContext, url: string, out: AudioNode) {
  const el = new Audio(url)
  el.loop = true
  el.preload = 'auto'
  const g = ctx.createGain()
  g.gain.value = 0
  ctx.createMediaElementSource(el).connect(g).connect(out)
  el.addEventListener('loadedmetadata', () => {
    if (isFinite(el.duration)) el.currentTime = Math.random() * el.duration * 0.8
  }, { once: true })
  return { el, g }
}

async function decoded(ctx: AudioContext, url: string) {
  const r = await fetch(url)
  return ctx.decodeAudioData(await r.arrayBuffer())
}

function loopBuffer(ctx: AudioContext, buf: AudioBuffer, out: AudioNode, loopStart = 0, loopEnd = 0) {
  const s = ctx.createBufferSource()
  s.buffer = buf
  s.loop = true
  if (loopEnd > loopStart) { s.loopStart = loopStart; s.loopEnd = loopEnd }
  const g = ctx.createGain()
  g.gain.value = 0
  s.connect(g).connect(out)
  s.start(0, loopStart + Math.random() * Math.max(0.1, (loopEnd || buf.duration) - loopStart - 1))
  return g
}

/** Brown-ish noise through a moving low-pass: leaves in the wind. */
function windNode(ctx: AudioContext, out: AudioNode) {
  const len = ctx.sampleRate * 6
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    let last = 0
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02
      d[i] = last * 3.5
    }
    // smooth the loop seam
    for (let i = 0; i < 2000; i++) { const k = i / 2000; d[i] *= k; d[len - 1 - i] *= k }
  }
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.loop = true
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 600
  lp.Q.value = 0.4
  const hp = ctx.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = 90
  const g = ctx.createGain()
  g.gain.value = 0
  src.connect(hp).connect(lp).connect(g).connect(out)
  src.start()
  return { g, lp }
}

function createEngine() {
  const ctx = new AudioContext()
  const master = ctx.createGain()
  master.gain.value = 0
  master.connect(ctx.destination)

  // Outdoor sounds pass through a filter that closes when you're indoors
  const outdoor = ctx.createBiquadFilter()
  outdoor.type = 'lowpass'
  outdoor.frequency.value = 20000
  const outdoorGain = ctx.createGain()
  outdoor.connect(outdoorGain).connect(master)

  // The Challava has its own volume (Settings), with the same indoor muffling
  const nightBus = ctx.createGain()
  nightBus.connect(ctx.destination)
  const nightOutdoor = ctx.createBiquadFilter()
  nightOutdoor.type = 'lowpass'
  nightOutdoor.frequency.value = 20000
  const nightOutdoorGain = ctx.createGain()
  nightOutdoor.connect(nightOutdoorGain).connect(nightBus)

  const birds = streamed(ctx, A + 'day_birds.ogg', outdoor)
  const bed = streamed(ctx, A + 'day_ambience.ogg', outdoor)
  const wind = windNode(ctx, outdoor)
  const rain = rainNode(ctx, outdoor)

  const fireIn = ctx.createPanner()
  fireIn.panningModel = 'HRTF'
  fireIn.distanceModel = 'inverse'
  fireIn.refDistance = 1.6
  fireIn.rolloffFactor = 1.3
  fireIn.maxDistance = 60
  fireIn.positionX.value = CAMPFIRE_XZ.x
  fireIn.positionY.value = 0.4
  fireIn.positionZ.value = CAMPFIRE_XZ.z
  fireIn.connect(outdoor)

  const owlPan = ctx.createPanner()
  owlPan.panningModel = 'HRTF'
  owlPan.distanceModel = 'inverse'
  owlPan.refDistance = 12
  owlPan.rolloffFactor = 0.8
  owlPan.connect(outdoor)

  const eng = {
    rain,
    // Built now, behind the loading screen, not on the first lightning strike
    thunderBuf: makeThunder(ctx) as AudioBuffer | null,
    ctx, master, outdoor, outdoorGain, nightBus, nightOutdoor, nightOutdoorGain, birds, bed, wind, fireIn, owlPan,
    crickets: null as GainNode | null,
    cricket2: null as GainNode | null,
    fire: null as GainNode | null,
    owlBuf: null as AudioBuffer | null,
    nextOwl: 0,
    started: false,
  }

  // Short recordings are decoded once and looped seamlessly
  decoded(ctx, A + 'night_crickets.oga').then((b) => { eng.crickets = loopBuffer(ctx, b, outdoor) }).catch(() => {})
  decoded(ctx, A + 'night_cricket_field.ogg').then((b) => { eng.cricket2 = loopBuffer(ctx, b, outdoor) }).catch(() => {})
  // The campfire recording fades out at the end; loop its steady middle
  decoded(ctx, A + 'campfire.ogg').then((b) => { eng.fire = loopBuffer(ctx, b, fireIn, 10, Math.min(b.duration, 46)) }).catch(() => {})
  decoded(ctx, A + 'owl.mp3').then((b) => { eng.owlBuf = b }).catch(() => {})
  return eng
}

function start(e: Engine) {
  if (e.ctx.state === 'suspended') e.ctx.resume().catch(() => {})
  if (e.started) return
  e.started = true
  for (const s of [e.birds, e.bed]) s.el.play().catch(() => { e.started = false })
  e.master.gain.setTargetAtTime(MIX.master * useSettings.getState().forestVolume, e.ctx.currentTime, 1.2)   // gentle fade-in
}

function hoot(e: Engine, listener: THREE.Vector3) {
  if (!e.owlBuf) return
  const a = Math.random() * Math.PI * 2, d = 22 + Math.random() * 20
  e.owlPan.positionX.value = listener.x + Math.sin(a) * d
  e.owlPan.positionY.value = 9 + Math.random() * 5
  e.owlPan.positionZ.value = listener.z + Math.cos(a) * d
  const s = e.ctx.createBufferSource()
  s.buffer = e.owlBuf
  const g = e.ctx.createGain()
  g.gain.value = MIX.owl * (0.7 + Math.random() * 0.5)
  s.connect(g).connect(e.owlPan)
  // A few seconds of calling, faded in and out
  const off = Math.random() * Math.max(0, e.owlBuf.duration - 9)
  const t = e.ctx.currentTime, len = 6 + Math.random() * 3
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(MIX.owl, t + 0.4)
  g.gain.setValueAtTime(MIX.owl, t + len - 1)
  g.gain.linearRampToValueAtTime(0, t + len)
  s.start(t, off, len)
}

export default function Ambience() {
  const camera = useThree((s) => s.camera)
  const eng = useRef<Engine | null>(null)
  const fwd = useRef(new THREE.Vector3())

  useEffect(() => {
    const e = createEngine()
    eng.current = e
    ENGINE = e
    ambienceHub.ctx = e.ctx; ambienceHub.master = e.nightBus; ambienceHub.outdoor = e.nightOutdoor; ambienceHub.forest = e.master
    start(e)
    // Browsers only allow sound after a click or key press
    const kick = () => start(e)
    window.addEventListener('pointerdown', kick)
    window.addEventListener('keydown', kick)
    return () => {
      window.removeEventListener('pointerdown', kick)
      window.removeEventListener('keydown', kick)
      for (const s of [e.birds, e.bed]) { s.el.pause(); s.el.src = '' }
      e.ctx.close().catch(() => {})
      eng.current = null
      if (ENGINE === e) ENGINE = null
      ambienceHub.ctx = null; ambienceHub.master = null; ambienceHub.outdoor = null; ambienceHub.forest = null
    }
  }, [])

  useFrame((state) => {
    const e = eng.current
    if (!e || e.ctx.state !== 'running') return
    const now = e.ctx.currentTime
    const T = 1.5                              // seconds to settle any change
    const { isPlaying, energy } = useForestStore.getState()
    const set = useSettings.getState()
    const night = daylight.fireflies           // 1 at night, 0 by day
    const day = 1 - night

    // Listener follows the camera
    const L = e.ctx.listener
    const p = camera.position
    camera.getWorldDirection(fwd.current)
    if (L.positionX) {
      L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z
      L.forwardX.value = fwd.current.x; L.forwardY.value = fwd.current.y; L.forwardZ.value = fwd.current.z
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0
    } else {
      L.setPosition(p.x, p.y, p.z)
      L.setOrientation(fwd.current.x, fwd.current.y, fwd.current.z, 0, 1, 0)
    }

    // Day ↔ night layers. When the Challava is near, the forest goes silent.
    const hush = 1 - nightEv.dread
    // Seasons: winter is quiet (few birds, no crickets), spring birds sing loudest
    const sn = seasonNow.season, wint = seasonLook.snow.value
    const birdSeason = sn === 'spring' ? 1.25 : sn === 'autumn' ? 0.8 : 1
    e.birds.g.gain.setTargetAtTime(MIX.birds * day * hush * birdSeason * (1 - wint * 0.75), now, T)
    e.bed.g.gain.setTargetAtTime(MIX.bed * (0.35 + day * 0.65) * hush, now, T)
    const cricketSeason = (sn === 'summer' ? 1.3 : 1) * (1 - wint)
    e.crickets?.gain.setTargetAtTime(MIX.crickets * night * hush * cricketSeason, now, T)
    e.cricket2?.gain.setTargetAtTime(MIX.cricket2 * Math.max(0, night - 0.3) * hush * cricketSeason, now, T)
    e.fire?.gain.setTargetAtTime(MIX.fire, now, T)

    // Wind gusts: slow swell, a bit stronger when the music is lively
    const t = state.clock.elapsedTime
    const gust = 0.55 + 0.3 * Math.sin(t * 0.13) + 0.15 * Math.sin(t * 0.41 + 1.3)
    // (Stronger and brighter in the song's weather: a breeze, or a storm)
    const ww = 1 + weather.wind * 2.6
    e.wind.g.gain.setTargetAtTime(MIX.wind * gust * (0.8 + energy * 0.5) * (1 + night * 0.3) * ww, now, 0.8)
    e.wind.lp.frequency.setTargetAtTime((380 + gust * 520) * (1 + weather.wind * 0.6), now, 0.8)
    // Rain on the leaves; a duller patter on the roof when you're inside
    e.rain.g.gain.setTargetAtTime(MIX.rain * weather.rain * (0.6 + weather.rain * 0.4), now, 1.2)
    e.rain.bp.frequency.setTargetAtTime(playerInCabin() ? 1400 : 3200, now, 0.4)

    // The owl calls every so often at night
    if (night > 0.6 && nightEv.dread < 0.2 && now > e.nextOwl) {
      if (e.nextOwl > 0) hoot(e, p)
      e.nextOwl = now + 45 + Math.random() * 90
    }

    // Indoors: walls muffle the outside. Music playing: ambience steps back.
    const inside = playerInCabin()
    e.outdoor.frequency.setTargetAtTime(inside ? 650 : 20000, now, 0.35)
    e.outdoorGain.gain.setTargetAtTime(inside ? 0.55 : 1, now, 0.35)
    e.nightOutdoor.frequency.setTargetAtTime(inside ? 650 : 20000, now, 0.35)
    e.nightOutdoorGain.gain.setTargetAtTime(inside ? 0.55 : 1, now, 0.35)
    e.nightBus.gain.setTargetAtTime(set.nightVolume, now, 0.15)
    // (During the night event the song is turned down instead, so the knocking is heard)
    e.master.gain.setTargetAtTime(MIX.master * set.forestVolume * (isPlaying && nightEv.dread < 0.5 ? MIX.musicDuck : 1) * (useCaptions.getState().talking ? VOICE_DUCK.forest : 1), now, T)
  })

  return null
}
