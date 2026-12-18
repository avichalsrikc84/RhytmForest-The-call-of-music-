import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { create } from 'zustand'
import { cinematic } from '../../world/cinematic'
import { routePoint, ROUTE_LEN, ROAD_AT, ROAD } from '../../world/escapeRoute'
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
/** A truck going by: a rising and falling roar of tyres and engine, panned across. */
function truckSound(x: number, z: number) {
  const ctx = ambienceHub.ctx, out = ambienceHub.forest
  if (!ctx || !out) return null
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const n = ctx.createBufferSource(); n.buffer = b; n.loop = true
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500
  const eng = ctx.createOscillator(); eng.type = 'sawtooth'; eng.frequency.value = 48
  const eg = ctx.createGain(); eg.gain.value = 0.25
  const g = ctx.createGain(); g.gain.value = 0
  const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.refDistance = 6; p.rolloffFactor = 1.2
  p.positionX.value = x; p.positionY.value = 1; p.positionZ.value = z
  n.connect(f); eng.connect(eg); eg.connect(f); f.connect(g); g.connect(p); p.connect(out)
  n.start(); eng.start()
  return {
    at: (px: number, pz: number, near: number) => {
      p.positionX.value = px; p.positionZ.value = pz
      g.gain.setTargetAtTime(0.9 * near, ctx.currentTime, 0.1)
      f.frequency.setTargetAtTime(300 + near * 1500, ctx.currentTime, 0.1)
    },
    stop: () => { g.gain.setTargetAtTime(0, ctx.currentTime, 0.5); window.setTimeout(() => { n.stop(); eng.stop(); p.disconnect() }, 3000) },
  }
}

// ── The highway at the forest's edge ──
function roadTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 512
  const g = c.getContext('2d')!
  g.fillStyle = '#2b2c2e'; g.fillRect(0, 0, 128, 512)
  // Grainy, patched asphalt
  for (let i = 0; i < 2600; i++) { const v = 30 + Math.random() * 30; g.fillStyle = `rgba(${v},${v},${v + 2},0.5)`; g.fillRect(Math.random() * 128, Math.random() * 512, 1 + Math.random() * 2, 1 + Math.random() * 2) }
  g.fillStyle = 'rgba(20,20,20,0.35)'; g.fillRect(40, 0, 18, 512); g.fillRect(74, 0, 16, 512)       // worn wheel tracks
  g.fillStyle = '#d9d6c8'; g.fillRect(6, 0, 4, 512); g.fillRect(118, 0, 4, 512)                     // edge lines
  g.fillStyle = '#e0b43c'; for (let y = 0; y < 512; y += 128) g.fillRect(62, y, 4, 70)              // dashed centre line
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 60); t.anisotropy = 4
  return t
}
export function Highway({ truck }: { truck: React.MutableRefObject<THREE.Group | null> }) {
  const hazardL = useRef<THREE.Mesh>(null), hazardR = useRef<THREE.Mesh>(null)
  // The abandoned car's hazard lights blink
  useFrame((st) => { const on = Math.floor(st.clock.elapsedTime * 1.6) % 2 === 0; if (hazardL.current) hazardL.current.visible = on; if (hazardR.current) hazardR.current.visible = on })
  const tex = useMemo(() => roadTexture(), [])
  const mats = useMemo(() => {
    const mk = (p: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(p); m.userData.rfNoLift = true; return m }
    return {
      road: mk({ map: tex, roughness: 0.92 }),
      gravel: mk({ color: '#6a6252', roughness: 1 }),
      metal: mk({ color: '#9aa1a6', roughness: 0.4, metalness: 0.7 }),
      pole: mk({ color: '#4d5257', roughness: 0.6, metalness: 0.5 }),
      sign: mk({ color: '#1f6a3c', roughness: 0.5 }),
      white: mk({ color: '#e8e8e0', roughness: 0.6 }),
      lamp: new THREE.MeshBasicMaterial({ color: '#ffcf8a', toneMapped: false }),
      body: mk({ color: '#b8452f', roughness: 0.45, metalness: 0.3 }),
      cab: mk({ color: '#2d3d52', roughness: 0.35, metalness: 0.4 }),
      tyre: mk({ color: '#151515', roughness: 0.9 }),
      glass: mk({ color: '#6f8792', roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.45 }),
      bench: mk({ color: '#6b5337', roughness: 0.85 }),
      carBody: mk({ color: '#4a6a7a', roughness: 0.55, metalness: 0.45 }),
      hazard: new THREE.MeshBasicMaterial({ color: '#ff9a1a', toneMapped: false }),
      head: new THREE.MeshBasicMaterial({ color: '#fff6dd', toneMapped: false }),
      tail: new THREE.MeshBasicMaterial({ color: '#ff3020', toneMapped: false }),
    }
  }, [tex])
  const glow = useMemo(() => { const m = new THREE.SpriteMaterial({ map: glowTexture('rgba(255,214,150,1)', 'rgba(255,170,80,0.25)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }); m.userData.rfNoLift = true; return m }, [])
  const postGeo = useMemo(() => new THREE.BoxGeometry(0.1, 0.72, 0.1), [])
  const y = terrainHeight(ROAD.x, ROAD.z)
  const lamps = [-120, -80, -40, 0, 40, 80, 120]
  return (
    <group position={[ROAD.x, y, ROAD.z]} rotation={[0, ROAD.yaw, 0]}>
      {/* (Local space: +Z runs along the road, +X across it; the forest is on -X… see below) */}
      <mesh material={mats.gravel} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} receiveShadow><planeGeometry args={[14, 420]} /></mesh>
      <mesh material={mats.road} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.045, 0]} receiveShadow><planeGeometry args={[8.5, 420]} /></mesh>
      {/* Guard rail on the far side */}
      <mesh material={mats.metal} position={[6.2, 0.62, 0]} castShadow><boxGeometry args={[0.06, 0.32, 420]} /></mesh>
      <instancedMesh args={[postGeo, mats.pole, 105]} ref={(m) => {
        if (!m) return
        const o = new THREE.Object3D()
        for (let i = 0; i < 105; i++) { o.position.set(6.28, 0.36, -210 + i * 4); o.updateMatrix(); m.setMatrixAt(i, o.matrix) }
        m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere()
      }} />
      {/* Street lamps, just coming on */}
      {lamps.map((z, i) => (
        <group key={i} position={[7.2, 0, z]}>
          <mesh material={mats.pole} position={[0, 3.5, 0]} castShadow><cylinderGeometry args={[0.07, 0.1, 7, 8]} /></mesh>
          <mesh material={mats.pole} position={[-1.1, 6.95, 0]}><boxGeometry args={[2.2, 0.08, 0.1]} /></mesh>
          <mesh material={mats.lamp} position={[-2.1, 6.85, 0]}><boxGeometry args={[0.5, 0.1, 0.25]} /></mesh>
          <sprite material={glow} position={[-2.1, 6.75, 0]} scale={[2.6, 2.6, 1]} />
        </group>
      ))}
      {/* The road sign (Meera's page is pinned to its post) */}
      <group position={[-5.6, 0, -6]} rotation={[0, Math.PI / 2, 0]}>
        {[-0.9, 0.9].map((x) => <mesh key={x} material={mats.pole} position={[x, 1.3, 0]}><cylinderGeometry args={[0.05, 0.05, 2.6, 8]} /></mesh>)}
        <mesh material={mats.sign} position={[0, 2.4, 0.04]} castShadow><boxGeometry args={[2.4, 1.0, 0.05]} /></mesh>
        <mesh material={mats.white} position={[0, 2.4, 0.07]}><boxGeometry args={[2.2, 0.03, 0.01]} /></mesh>
        <mesh material={mats.white} position={[-0.9, 1.3, 0.06]} rotation={[0, 0, 0.08]}><planeGeometry args={[0.2, 0.27]} /></mesh>
      </group>
      {/* A bus shelter on the forest side, a timetable nobody has updated in years */}
      <group position={[-6.4, 0, 14]} rotation={[0, Math.PI / 2, 0]}>
        {[-1.3, 1.3].map((x) => <mesh key={x} material={mats.pole} position={[x, 1.2, -0.5]} castShadow><boxGeometry args={[0.08, 2.4, 0.08]} /></mesh>)}
        <mesh material={mats.pole} position={[0, 2.42, -0.15]} castShadow><boxGeometry args={[2.9, 0.06, 1.0]} /></mesh>
        <mesh material={mats.glass} position={[0, 1.25, -0.62]}><boxGeometry args={[2.6, 2.2, 0.03]} /></mesh>
        <mesh material={mats.bench} position={[0, 0.48, -0.42]} castShadow><boxGeometry args={[2.2, 0.06, 0.38]} /></mesh>
        <mesh material={mats.sign} position={[1.6, 2.0, -0.1]}><cylinderGeometry args={[0.24, 0.24, 0.04, 16]} /></mesh>
        <mesh material={mats.pole} position={[1.6, 1.0, -0.1]}><cylinderGeometry args={[0.03, 0.03, 2.0, 6]} /></mesh>
      </group>
      {/* An old car pulled onto the verge, abandoned, its hazard lights still blinking */}
      <group position={[-5.4, 0, -26]} rotation={[0, 0.08, 0]}>
        <mesh material={mats.carBody} position={[0, 0.62, 0]} castShadow><boxGeometry args={[1.75, 0.7, 4.2]} /></mesh>
        <mesh material={mats.carBody} position={[0, 1.18, -0.2]} castShadow><boxGeometry args={[1.6, 0.5, 2.2]} /></mesh>
        <mesh material={mats.glass} position={[0, 1.18, -0.2]}><boxGeometry args={[1.62, 0.42, 2.0]} /></mesh>
        {[[-0.82, 1.35], [0.82, 1.35], [-0.82, -1.35], [0.82, -1.35]].map(([x, z], i) => (
          <mesh key={i} material={mats.tyre} position={[x, 0.33, z]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.33, 0.33, 0.22, 14]} /></mesh>
        ))}
        <mesh ref={hazardL} material={mats.hazard} position={[-0.68, 0.72, -2.11]}><boxGeometry args={[0.24, 0.12, 0.02]} /></mesh>
        <mesh ref={hazardR} material={mats.hazard} position={[0.68, 0.72, -2.11]}><boxGeometry args={[0.24, 0.12, 0.02]} /></mesh>
      </group>
      {/* Distance signs along the far verge */}
      {[[-60, 'Town 12 km'], [70, 'Forest Road ends']].map(([z, _], i) => (
        <group key={i} position={[6.9, 0, z as number]}>
          <mesh material={mats.pole} position={[0, 1.1, 0]}><cylinderGeometry args={[0.04, 0.04, 2.2, 6]} /></mesh>
          <mesh material={mats.white} position={[0, 2.1, 0]}><boxGeometry args={[0.05, 0.5, 1.3]} /></mesh>
        </group>
      ))}
      {/* The truck that goes by */}
      <group ref={truck} position={[-2.1, 0, -200]}>
        <mesh material={mats.body} position={[0, 2.0, -2.2]} castShadow><boxGeometry args={[2.4, 2.6, 8.5]} /></mesh>
        <mesh material={mats.cab} position={[0, 1.6, 3.2]} castShadow><boxGeometry args={[2.3, 2.2, 2.2]} /></mesh>
        {[[-1.1, 3.6], [1.1, 3.6], [-1.1, -0.5], [1.1, -0.5], [-1.1, -4.8], [1.1, -4.8]].map(([x, z], i) => (
          <mesh key={i} material={mats.tyre} position={[x, 0.5, z]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.5, 0.5, 0.35, 14]} /></mesh>
        ))}
        {[-0.8, 0.8].map((x) => <mesh key={x} material={mats.head} position={[x, 0.95, 4.31]}><boxGeometry args={[0.32, 0.18, 0.02]} /></mesh>)}
        {[-0.8, 0.8].map((x) => <sprite key={`g${x}`} material={glow} position={[x, 0.95, 4.6]} scale={[2.2, 1.4, 1]} />)}
        {[-1.0, 1.0].map((x) => <mesh key={`t${x}`} material={mats.tail} position={[x, 1.0, -6.47]}><boxGeometry args={[0.2, 0.14, 0.02]} /></mesh>)}
      </group>
    </group>
  )
}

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
    const car = at(-5.4, -26), stop = at(-6.4, 14)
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
          useSongTrees.getState().showToast('Lights are moving between the trees by Dadi\'s tree. They\'re waiting for you.')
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
          if (truck.current) { truck.current.position.set(F.dir > 0 ? -2.1 : 2.1, 0, along); truck.current.rotation.y = F.dir > 0 ? 0 : Math.PI }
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
      e.s = Math.min(ROAD_AT - 5.5, e.s + Math.max(0, 1.4 - e.t * 0.12) * dt)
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
      {(stage === 'walk' || stage === 'road' || stage === 'done' || nearRoad) && <Highway truck={truck} />}
    </>
  )
}
