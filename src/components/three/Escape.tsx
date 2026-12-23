import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { create } from 'zustand'
import { cinematic } from '../../world/cinematic'
import { routePoint, ROUTE_LEN, ROAD_AT, ROAD } from '../../world/escapeRoute'
import { Highway, ROAD_HALF } from './Highway'
import { vehicleSound } from './roadAudio'
import { getColliders, terrainHeight, MYSTIC_TREE_XZ } from '../../world/layout'
import { deepColliders } from '../../world/deepForest'
import { escapeReady } from '../../world/objectives'
import { useSurvival } from '../../world/survival'
import { CLUES } from '../../world/survival'
import { useCraft } from '../../world/crafting'
import { addSpot } from '../../world/interact'
import { useNarration } from '../../world/narration'
import { useNight, night } from '../../world/night'
import { clockRules } from '../../world/timeOfDay'
import { useStory } from '../../world/story'
import { isFree } from '../../world/mode'
import { useForestStore } from '../../store/useForestStore'
import { playerPos } from '../../world/shared'
import { ambienceHub } from './Ambience'
import { useSongTrees } from '../../world/songTrees'

/**
 * The way out, at sunset on the sixth day.
 *
 *  1. Once you have everything (compass, map, rope, lantern), lights appear
 *     between the trees by Dadi's tree, waiting.
 *  2. Go to them and press E: they set off, and you follow. The camera is
 *     theirs now: a slow walk south, through the old trees, into a part of
 *     the forest you've never seen, deeper, mistier, quieter, with more
 *     lights waiting along the path the further you go.
 *  3. The trees thin. The mist lifts. The sunset opens up over a highway.
 *  4. A truck goes by. The lights rise and fade. You look back at the
 *     forest one last time, and the story ends.
 */
type Stage = 'idle' | 'spirits' | 'walk' | 'road' | 'done'
interface EscapeStore { stage: Stage; fade: number; bars: number; caption: string; set: (p: Partial<Omit<EscapeStore, 'set'>>) => void }
export const useEscape = create<EscapeStore>((set) => ({ stage: 'idle', fade: 0, bars: 0, caption: '', set: (p) => set(p) }))

const WALK_SPEED = 2.25
const EYE = 1.62
/** Where the lights wait for you before you set off. */
const MEET = routePoint(0)

// ── Soft glowing sprites (no real lights: adding lights would make every material recompile) ──
function glowTexture(inner: string, outer: string) {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grd.addColorStop(0, inner); grd.addColorStop(0.18, inner); grd.addColorStop(0.45, outer); grd.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}
const SPIRITS = 13                // 3 guides + 10 waiting along the path
const MOTES = 6                   // little lights trailing each one

/** The path, nudged clear of every trunk and smoothed, a point per metre. */
function relaxedPath() {
  const pts: { x: number; z: number }[] = []
  for (let s = 0; s <= ROAD_AT + 8; s += 1) pts.push(routePoint(s))
  const cols = getColliders()
  const deep: { x: number; z: number; r: number }[] = []
  for (let pass = 0; pass < 4; pass++) {
    for (const p of pts) {
      for (const c of cols) {
        const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), min = c.r + 1.1
        if (d < min && d > 1e-4) { p.x = c.x + (dx / d) * min; p.z = c.z + (dz / d) * min }
      }
      for (const c of deepColliders(p.x, p.z, deep)) {
        const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), min = c.r + 1.1
        if (d < min && d > 1e-4) { p.x = c.x + (dx / d) * min; p.z = c.z + (dz / d) * min }
      }
    }
    // Smooth it so the walk never jerks round a trunk
    for (let k = 0; k < 3; k++) for (let i = 1; i < pts.length - 1; i++) {
      pts[i].x = (pts[i - 1].x + pts[i].x * 2 + pts[i + 1].x) / 4
      pts[i].z = (pts[i - 1].z + pts[i].z * 2 + pts[i + 1].z) / 4
    }
  }
  return pts
}
function sample(path: { x: number; z: number }[], s: number, out: { x: number; z: number }) {
  const i = Math.max(0, Math.min(path.length - 2, Math.floor(s)))
  const f = Math.max(0, Math.min(1, s - i))
  out.x = path[i].x + (path[i + 1].x - path[i].x) * f
  out.z = path[i].z + (path[i + 1].z - path[i].z) * f
  return out
}

// ── Music for the walk: slow warm chords, made on the fly ──
function startMusic() {
  const ctx = ambienceHub.ctx, out = ambienceHub.forest
  if (!ctx || !out) return null
  const master = ctx.createGain(); master.gain.value = 0
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400
  const delay = ctx.createDelay(1.5); delay.delayTime.value = 0.42
  const fb = ctx.createGain(); fb.gain.value = 0.38
  master.connect(lp); lp.connect(out); lp.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(out)
  // A minor, F, C, G: three voices each, a little detuned
  const chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [196, 261.6, 329.6], [196, 246.9, 293.7]]
  const voices = [0, 1, 2].map(() => {
    const o1 = ctx.createOscillator(); o1.type = 'triangle'
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.detune.value = 7
    const g = ctx.createGain(); g.gain.value = 0.12
    o1.connect(g); o2.connect(g); g.connect(master); o1.start(); o2.start()
    return { o1, o2 }
  })
  // A high, slow melody (a flute-like sine) over the chords
  const mel = ctx.createOscillator(); mel.type = 'sine'
  const mg = ctx.createGain(); mg.gain.value = 0
  mel.connect(mg); mg.connect(master); mel.start()
  const tune = [659.3, 587.3, 523.3, 587.3, 659.3, 784, 659.3, 587.3]
  let step = 0
  const next = () => {
    const now = ctx.currentTime
    const ch = chords[step % chords.length]
    voices.forEach((v, i) => { v.o1.frequency.setTargetAtTime(ch[i], now, 0.6); v.o2.frequency.setTargetAtTime(ch[i] / 2, now, 0.6) })
    for (let k = 0; k < 2; k++) {
      const n = tune[(step * 2 + k) % tune.length], at = now + k * 2.6
      mel.frequency.setTargetAtTime(n, at, 0.08)
      mg.gain.setTargetAtTime(0.06, at, 0.2); mg.gain.setTargetAtTime(0.0, at + 1.9, 0.5)
    }
    step++
  }
  next()
  const iv = window.setInterval(next, 5200)
  master.gain.setTargetAtTime(0.9, ctx.currentTime, 3)
  return {
    swell: (v: number) => master.gain.setTargetAtTime(v, ctx.currentTime, 2),
    stop: () => {
      clearInterval(iv)
      master.gain.setTargetAtTime(0, ctx.currentTime, 2.5)
      window.setTimeout(() => { for (const v of voices) { v.o1.stop(); v.o2.stop() } mel.stop(); master.disconnect(); delay.disconnect() }, 9000)
    },
  }
}
/** A truck going by (the shared vehicle sound). */
const truckSound = (x: number, z: number) => vehicleSound(x, z, 1)

export default function Escape() {
  const scene = useThree((s) => s.scene)
  const stage = useEscape((s) => s.stage)
  // (Free play: the road is a real place; it's drawn once you're within reach of it)
  const [nearRoad, setNearRoad] = useState(false)
  const freeT = useRef({ check: 0, truckT: -1, gap: 8, dir: 1, snd: null as ReturnType<typeof truckSound> })
  const E = useRef({ t: 0, s: 0, path: null as { x: number; z: number }[] | null, music: null as ReturnType<typeof startMusic>, truck: null as ReturnType<typeof truckSound>, truckT: -1, look: 0, fogC: new THREE.Color(), checkT: 0 })
  const spirits = useRef<THREE.Group>(null)
  const truck = useRef<THREE.Group | null>(null)
  const tmp = useMemo(() => ({ a: { x: 0, z: 0 }, b: { x: 0, z: 0 } }), [])
  const tex = useMemo(() => ({
    soft: glowTexture('rgba(235,250,255,1)', 'rgba(140,210,255,0.28)'),
    core: glowTexture('rgba(255,255,255,1)', 'rgba(220,245,255,0.6)'),
  }), [])
  const mats = useMemo(() => Array.from({ length: SPIRITS }, () => {
    const soft = new THREE.SpriteMaterial({ map: tex.soft, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0 })
    const core = new THREE.SpriteMaterial({ map: tex.core, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0 })
    soft.userData.rfNoLift = core.userData.rfNoLift = true
    return { soft, core }
  }), [tex])
  const moteMat = useMemo(() => { const m = new THREE.SpriteMaterial({ map: tex.core, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0.6 }); m.userData.rfNoLift = true; return m }, [tex])
  /** Each spirit's state: where it is, where it's going, how bright. */
  const sp = useMemo(() => Array.from({ length: SPIRITS }, (_, i) => ({ x: MEET.x, y: 1.4, z: MEET.z, a: 0, ph: i * 1.7, trail: Array.from({ length: MOTES }, () => new THREE.Vector3(MEET.x, 1.4, MEET.z)) })), [])

  // The roadside (free play): search the abandoned car, read the bus timetable
  useEffect(() => {
    const at = (lx: number, lz: number) => {
      const c = Math.cos(ROAD.yaw), s = Math.sin(ROAD.yaw)
      return { x: ROAD.x + lx * c + lz * s, z: ROAD.z - lx * s + lz * c }
    }
    const car = at(-8.7, -26), stop = at(-12.8, 14)
    let searched = false
    const offs = [
      addSpot({
        id: 'roadcar', x: car.x, z: car.z, r: 3.2,
        label: () => (isFree() ? (searched ? 'Look into the abandoned car' : 'Search the abandoned car') : null),
        act: () => {
          if (!searched) {
            searched = true
            useCraft.getState().add('berries', 3)
            useSurvival.getState().setFlask(3)
            useNarration.getState().tell({ title: 'The abandoned car', tone: 'story', lines: [
              'The doors aren\'t locked. On the passenger seat: a road map with the forest circled in red pen, a thermos (still full), and a bag of dried fruit.',
              'On the dashboard, a photo of a girl with a fox cub in her arms. On the back, in pencil: "Meera, first spring." The keys are still in the ignition. The battery is long dead.',
            ] })
          } else useNarration.getState().tell({ title: 'The abandoned car', tone: 'story', lines: ['The hazard lights tick on and off. They\'ve been doing it, somehow, for years.'] })
        },
      }),
      addSpot({
        id: 'busstop', x: stop.x, z: stop.z, r: 3,
        label: () => (isFree() ? 'Read the bus timetable' : null),
        act: () => useNarration.getState().tell({ title: 'Forest Road · Stop 14', tone: 'story', lines: [
          'Weekdays: 7:10, 12:40, 18:05. Sundays: no service.',
          'Someone has scratched underneath, small: "the 18:05 never comes after the sixth day. Walk."',
        ] }),
      }),
    ]
    return () => offs.forEach((o) => o())
  }, [])

  // The lights wait by Dadi's tree: E (near them) to follow
  useEffect(() => addSpot({
    id: 'spirits', x: MEET.x, z: MEET.z, r: 5,
    label: () => (useEscape.getState().stage === 'spirits' && !night.active ? 'Follow the lights' : null),
    act: () => begin(),
  }), [])

  const begin = () => {
    const e = E.current
    if (!e.path) e.path = relaxedPath()
    e.s = 0; e.t = 0; e.truckT = -1
    clockRules.frozen = true
    cinematic.active = true
    // The song stops; their music begins
    const fs = useForestStore.getState()
    fs.setIsPlaying(false)
    e.music = startMusic()
    useEscape.getState().set({ stage: 'walk', bars: 0, fade: 0, caption: '' })
    useSurvival.getState().flag('escaped')
    window.setTimeout(() => useEscape.getState().set({ caption: 'The sixth evening' }), 2500)
    window.setTimeout(() => useEscape.getState().set({ caption: '' }), 7500)
  }

  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as Record<string, unknown>
    w.__rfEscape = { begin, show: () => useEscape.getState().set({ stage: 'spirits' }), state: E.current, skipTo: (s: number) => { E.current.s = s } }
  })

  useFrame((state, rawDt) => {
    // (Dev only: automated checks can run the walk faster)
    const fast = import.meta.env.DEV ? Number((window as unknown as Record<string, unknown>).__rfEscapeSpeed ?? 1) : 1
    const dt = Math.min(rawDt, 0.05) * fast
    const e = E.current
    const st = useEscape.getState()
    const t = state.clock.elapsedTime
    // ── Waiting for you to be ready ──
    if (st.stage === 'idle' && !isFree()) {
      e.checkT -= dt
      if (e.checkT <= 0) {
        e.checkT = 1
        if (escapeReady() && !night.active && !useSurvival.getState().flags.escaped && useNight.getState().awake) {
          st.set({ stage: 'spirits' })
          useSurvival.getState().addClue('spirits')
          useSongTrees.getState().showToast('Lights are moving between the trees by Dadi\'s tree. They\'re waiting for you.', true)
          useNarration.getState().tell({ title: CLUES.spirits.title, lines: CLUES.spirits.text, tone: 'story' })
          window.setTimeout(() => { if (!E.current.path) E.current.path = relaxedPath() }, 1500)
        }
      }
    }
    // ── Free play: the road, and traffic going by now and then ──
    if (isFree() && st.stage === 'idle') {
      const F = freeT.current
      F.check -= dt
      const dRoad = Math.abs((playerPos.x - ROAD.x) * ROAD.toForest.x + (playerPos.z - ROAD.z) * ROAD.toForest.z)
      if (F.check <= 0) { F.check = 1; const n = dRoad < 210; if (n !== nearRoad) setNearRoad(n) }
      if (nearRoad) {
        if (F.truckT < 0) { F.gap -= dt; if (F.gap <= 0) { F.truckT = 0; F.dir = Math.random() < 0.5 ? 1 : -1; F.snd = truckSound(ROAD.x, ROAD.z) } }
        else {
          F.truckT += dt
          const along = (-200 + F.truckT * 22) * F.dir
          if (truck.current) { truck.current.position.set(F.dir > 0 ? -5.25 : 5.25, 0, along); truck.current.rotation.y = F.dir > 0 ? 0 : Math.PI }
          const wx = ROAD.x + ROAD.dir.x * along, wz = ROAD.z + ROAD.dir.z * along
          const pd = Math.hypot(wx - playerPos.x, wz - playerPos.z)
          F.snd?.at(wx, wz, Math.max(0, 1 - pd / 160))
          if (F.truckT * 22 > 400) { F.snd?.stop(); F.snd = null; F.truckT = -1; F.gap = 18 + Math.random() * 30 }
        }
      } else if (F.snd) { F.snd.stop(); F.snd = null; F.truckT = -1 }
    }
    const g = spirits.current
    if (g) g.visible = st.stage !== 'idle' && st.stage !== 'done'
    if (st.stage === 'idle' || st.stage === 'done') return

    // ── The walk ──
    const path = e.path
    if (st.stage === 'walk' && path) {
      e.t += dt
      const ease = Math.min(1, e.t / 4)                           // a gentle start
      e.s = Math.min(ROUTE_LEN, e.s + WALK_SPEED * ease * dt * (e.s > 200 ? 1.15 : 1))
      if (e.s >= ROUTE_LEN) { st.set({ stage: 'road' }); e.t = 0; e.music?.swell(1.2) }
      st.set({ bars: Math.min(1, e.t / 3) })
    }
    if (st.stage === 'road' && path) {
      e.t += dt
      // Steps out of the trees onto the verge, slowing to a stop
      e.s = Math.min(ROAD_AT - (ROAD_HALF + 3.2), e.s + Math.max(0, 1.4 - e.t * 0.12) * dt)
      // The truck goes by
      if (e.t > 3 && e.truckT < 0) { e.truckT = 0; e.truck = truckSound(ROAD.x, ROAD.z) }
      if (e.truckT >= 0) {
        e.truckT += dt
        const along = -180 + e.truckT * 24
        if (truck.current) truck.current.position.z = along
        const wx = ROAD.x + ROAD.dir.x * along, wz = ROAD.z + ROAD.dir.z * along
        e.truck?.at(wx, wz, Math.max(0, 1 - Math.abs(along) / 140))
        if (along > 200) { e.truck?.stop(); e.truck = null; e.truckT = -2 }
      }
      if (e.t > 14 && st.fade === 0) st.set({ fade: 0.001 })
      if (st.fade > 0) {
        const f = Math.min(1, st.fade + dt / 3)
        st.set({ fade: f })
        if (f >= 1 && st.stage === 'road') {
          // The end: their music fades; the ending is told
          e.music?.stop(); e.music = null
          cinematic.active = false
          clockRules.frozen = false
          st.set({ stage: 'done', bars: 0 })
          useStory.getState().finish('escape')
          window.setTimeout(() => useEscape.getState().set({ fade: 0 }), 1200)
          return
        }
      }
    }

    // ── Camera: walking the path, looking where the lights lead ──
    if (path && (st.stage === 'walk' || st.stage === 'road')) {
      const p = sample(path, e.s, tmp.a)
      const ahead = sample(path, Math.min(path.length - 1, e.s + 7), tmp.b)
      const ground = terrainHeight(p.x, p.z)
      const bob = Math.sin(e.s * 3.6) * 0.025 * (st.stage === 'walk' ? 1 : 0.2)
      let y = ground + EYE + bob
      let yaw = Math.atan2(-(ahead.x - p.x), -(ahead.z - p.z))
      let pitch = -0.04 + Math.sin(e.t * 0.35) * 0.02
      if (st.stage === 'road') {
        // Looks along the road at the truck, then up, then back at the forest
        const lookRoad = THREE.MathUtils.smoothstep(e.t, 1, 4) * (1 - THREE.MathUtils.smoothstep(e.t, 8, 11))
        const roadYaw = Math.atan2(-(ROAD.dir.x), -(ROAD.dir.z))
        const back = Math.atan2(ROAD.toForest.x, ROAD.toForest.z) + Math.PI
        const lookBack = THREE.MathUtils.smoothstep(e.t, 9, 13)
        const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
        yaw = yaw + wrapA(roadYaw - yaw) * lookRoad
        yaw = yaw + wrapA(back - yaw) * lookBack
        y += THREE.MathUtils.smoothstep(e.t, 9, 15) * 2.2              // a slow crane up
        pitch += THREE.MathUtils.smoothstep(e.t, 9, 15) * -0.08
      }
      cinematic.x = p.x; cinematic.z = p.z; cinematic.y = y; cinematic.ground = ground
      cinematic.yaw = yaw; cinematic.pitch = pitch; cinematic.roll = Math.sin(e.t * 0.27) * 0.008
      playerPos.set(p.x, ground, p.z)

      // ── Mist: thick and silvery in the strange part of the forest, lifting at its edge ──
      const fog = scene.fog as THREE.Fog | null
      if (fog && 'near' in fog) {
        const deep = THREE.MathUtils.smoothstep(e.s, 40, 110) * (1 - THREE.MathUtils.smoothstep(e.s, 215, 245))
        const open = THREE.MathUtils.smoothstep(e.s, 225, 250)
        e.fogC.set('#4f6274')
        fog.color.lerp(e.fogC, deep * 0.7)
        fog.near = THREE.MathUtils.lerp(fog.near, 6, deep)
        fog.far = THREE.MathUtils.lerp(THREE.MathUtils.lerp(fog.far, 48, deep), 220, open)
      }
    }

    // ── The lights ──
    for (let i = 0; i < SPIRITS; i++) {
      const s = sp[i]
      let tx: number, tz: number, ty: number, want: number
      if (st.stage === 'spirits') {
        // Waiting among the trees just past Dadi's tree
        const a = i * 0.9 + t * 0.07
        tx = MEET.x + Math.sin(a) * (3 + (i % 4) * 2.2) + (MYSTIC_TREE_XZ.x - MEET.x) * 0.1
        tz = MEET.z - 3 - Math.cos(a) * (2 + (i % 3) * 2.5)
        ty = 1.2 + (i % 3) * 0.5
        want = i < 7 && !night.active ? 0.9 : 0       // (they hide while the Chalawa is out)
        // They hang back if you come too close, but wait
        const pd = Math.hypot(tx - playerPos.x, tz - playerPos.z)
        if (pd < 3) { tx += (tx - playerPos.x) * 0.6; tz += (tz - playerPos.z) * 0.6 }
      } else if (path) {
        if (i < 3) {
          // The guides: a few steps ahead, drifting, looking back for you
          const along = Math.min(path.length - 2, e.s + 4.5 + i * 3.2 + Math.sin(t * 0.5 + i) * 0.8)
          const q = sample(path, along, tmp.b)
          tx = q.x + Math.sin(t * 0.7 + s.ph) * 0.9; tz = q.z + Math.cos(t * 0.6 + s.ph) * 0.6
          ty = terrainHeight(tx, tz) + 1.35 + Math.sin(t * 1.1 + s.ph) * 0.18
          want = st.stage === 'road' ? Math.max(0, 1 - e.t / 9) : 1
          if (st.stage === 'road') ty += e.t * 0.5 * (1 + i * 0.3)          // rising, fading away
        } else {
          // Others wait beside the path ahead, and fade as you pass them
          const k = i - 3
          const slot = Math.floor((e.s + 12) / 18) + Math.floor(k / 2)
          const along = Math.min(path.length - 2, slot * 18 + (k % 2) * 6)
          const q = sample(path, along, tmp.b)
          const side = (k % 2 ? 1 : -1) * (2.4 + (k % 3) * 0.8)
          const nx = -(sample(path, Math.min(path.length - 1, along + 1), tmp.a).z - q.z), nz = sample(path, Math.min(path.length - 1, along + 1), tmp.a).x - q.x
          const nl = Math.hypot(nx, nz) || 1
          tx = q.x + (nx / nl) * side; tz = q.z + (nz / nl) * side
          ty = terrainHeight(tx, tz) + 0.9 + (k % 3) * 0.45 + Math.sin(t * 0.8 + s.ph) * 0.15
          const ahead = along - e.s
          want = st.stage === 'road' ? 0 : THREE.MathUtils.smoothstep(ahead, -2, 6) * (1 - THREE.MathUtils.smoothstep(ahead, 30, 40)) * THREE.MathUtils.smoothstep(e.s, 25, 60)
          // A new slot: jump there unseen
          if (Math.hypot(tx - s.x, tz - s.z) > 12 && s.a < 0.05) { s.x = tx; s.z = tz; s.y = ty }
        }
      } else { tx = s.x; tz = s.z; ty = s.y; want = 0 }
      const k = 1 - Math.exp(-2.2 * dt)
      s.x += (tx - s.x) * k; s.y += (ty - s.y) * k; s.z += (tz - s.z) * k
      s.a += (want - s.a) * (1 - Math.exp(-1.5 * dt))
      // A little trail of motes behind each one
      s.trail.unshift(s.trail.pop()!.set(s.x + Math.sin(t * 3 + i) * 0.05, s.y + Math.sin(t * 2.3 + i) * 0.05, s.z))
      const grp = g?.children[i] as THREE.Group | undefined
      if (!grp) continue
      grp.visible = s.a > 0.01
      const pulse = 0.85 + Math.sin(t * 2.1 + s.ph) * 0.15
      ;(grp.children[0] as THREE.Sprite).position.set(s.x, s.y, s.z)
      ;(grp.children[0] as THREE.Sprite).scale.setScalar(1.25 * pulse)
      ;(grp.children[1] as THREE.Sprite).position.set(s.x, s.y, s.z)
      ;(grp.children[1] as THREE.Sprite).scale.setScalar(0.22)
      mats[i].soft.opacity = 0.75 * s.a * pulse
      mats[i].core.opacity = 0.95 * s.a
      for (let m = 0; m < MOTES; m++) {
        const mote = grp.children[2 + m] as THREE.Sprite
        mote.position.copy(s.trail[Math.min(MOTES - 1, m + 1) * 1])
        mote.scale.setScalar(0.07 * (1 - m / MOTES) * s.a)
      }
    }
  })

  return (
    <>
      <group ref={spirits} visible={false}>
        {mats.map((m, i) => (
          <group key={i}>
            <sprite material={m.soft} />
            <sprite material={m.core} />
            {Array.from({ length: MOTES }, (_, k) => <sprite key={k} material={moteMat} />)}
          </group>
        ))}
      </group>
      {(stage === 'walk' || stage === 'road' || stage === 'done' || nearRoad) && <Highway truck={truck} traffic={isFree()} />}
    </>
  )
}
