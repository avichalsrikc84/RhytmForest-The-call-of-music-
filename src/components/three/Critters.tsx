import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { playerPos } from '../../world/shared'
import { daylight } from '../../world/timeOfDay'
import { terrainHeight, collidersNear, inCabinPlot, CAMPFIRE_XZ, type Collider } from '../../world/layout'
import { deepColliders } from '../../world/deepForest'
import { pondReady, pondSpots, pondBlocked, POND_CENTRE, POND_WATER_Y } from '../../world/pondGround'
import { warmObject } from './Performance'
import { croak } from './Fauna'

/**
 * The small animals of the forest: squirrels, chipmunks, hares, robins, jays,
 * hedgehogs, badgers, raccoons, frogs, turtles, dragonflies and more.
 *
 * Real, textured models (CC0, from mint.gg, in public/models/fauna), each a
 * single still mesh, so the moving is done by the whole body in the way each
 * animal really moves: hopping (squirrels, hares, birds, frogs), waddling and
 * sniffing (hedgehog, badger, raccoon, skunk...), crawling (turtle), and
 * hovering and darting (dragonflies). They come and go around you: a few
 * dozen near you at a time, never the whole forest.
 */

type Style = 'hop' | 'walk' | 'fly'
interface Cfg {
  file: string
  /** Largest dimension of the animal in metres (nose to tail, or its height if it sits upright) */
  size: number
  style: Style
  /** Walking speed, m/s (walkers) */
  speed?: number
  /** Distance it bolts at (m) */
  shy: number
  when: 'day' | 'night' | 'any'
  where: 'forest' | 'pond'
  /** How often it's picked, and the most that are about at once */
  w: number
  max: number
  croak?: boolean
}

const CFG: Cfg[] = [
  // Forest, by day
  { file: 'red-squirrel', size: 0.34, style: 'hop', shy: 6, when: 'day', where: 'forest', w: 3, max: 3 },
  { file: 'eastern-chipmunk', size: 0.2, style: 'hop', shy: 4, when: 'day', where: 'forest', w: 2.5, max: 2 },
  { file: 'european-brown-hare', size: 0.5, style: 'hop', shy: 9, when: 'any', where: 'forest', w: 1.6, max: 2 },
  { file: 'groundhog', size: 0.5, style: 'walk', speed: 0.45, shy: 7, when: 'day', where: 'forest', w: 1.2, max: 1 },
  { file: 'pine-marten', size: 0.7, style: 'walk', speed: 1.1, shy: 8, when: 'day', where: 'forest', w: 1, max: 1 },
  { file: 'robin', size: 0.2, style: 'hop', shy: 5, when: 'day', where: 'forest', w: 3, max: 3 },
  { file: 'blue-jay', size: 0.3, style: 'hop', shy: 6, when: 'day', where: 'forest', w: 2, max: 2 },
  { file: 'red-cardinal', size: 0.23, style: 'hop', shy: 6, when: 'day', where: 'forest', w: 1.5, max: 2 },
  { file: 'eurasian-magpie', size: 0.5, style: 'walk', speed: 0.8, shy: 7, when: 'day', where: 'forest', w: 1.5, max: 2 },
  { file: 'wild-turkey', size: 0.95, style: 'walk', speed: 0.7, shy: 9, when: 'day', where: 'forest', w: 1, max: 2 },
  // Forest, at night
  { file: 'european-hedgehog', size: 0.26, style: 'walk', speed: 0.3, shy: 3, when: 'night', where: 'forest', w: 3, max: 2 },
  { file: 'european-badger', size: 0.75, style: 'walk', speed: 0.8, shy: 8, when: 'night', where: 'forest', w: 2, max: 1 },
  { file: 'raccoon', size: 0.8, style: 'walk', speed: 0.6, shy: 7, when: 'night', where: 'forest', w: 2, max: 2 },
  { file: 'striped-skunk', size: 0.6, style: 'walk', speed: 0.45, shy: 5, when: 'night', where: 'forest', w: 1.5, max: 1 },
  { file: 'virginia-opossum', size: 0.75, style: 'walk', speed: 0.4, shy: 5, when: 'night', where: 'forest', w: 1.5, max: 1 },
  { file: 'north-american-porcupine', size: 0.7, style: 'walk', speed: 0.3, shy: 4, when: 'night', where: 'forest', w: 1, max: 1 },
  // Around Amma's pond
  { file: 'american-bullfrog', size: 0.18, style: 'hop', shy: 2.2, when: 'any', where: 'pond', w: 3, max: 3, croak: true },
  { file: 'common-toad', size: 0.12, style: 'hop', shy: 2, when: 'any', where: 'pond', w: 2, max: 2, croak: true },
  { file: 'spotted-salamander', size: 0.18, style: 'walk', speed: 0.08, shy: 1.6, when: 'any', where: 'pond', w: 1, max: 1 },
  { file: 'painted-turtle', size: 0.22, style: 'walk', speed: 0.06, shy: 3, when: 'any', where: 'pond', w: 1.5, max: 2 },
  { file: 'river-otter', size: 0.9, style: 'walk', speed: 0.7, shy: 8, when: 'any', where: 'pond', w: 1, max: 1 },
  { file: 'blue-dragonfly', size: 0.17, style: 'fly', shy: 0, when: 'day', where: 'pond', w: 4, max: 6 },
]

const FOREST_SLOTS = 14
const POND_SLOTS = 14

// ── Loading: each model once, when first needed ─────────────────────────────
interface Prepared { scene: THREE.Object3D; maxDim: number; cx: number; cy: number; cz: number; minY: number }
const loader = new GLTFLoader()
const cache = new Map<string, Promise<Prepared>>()
function load(file: string): Promise<Prepared> {
  let p = cache.get(file)
  if (!p) {
    p = loader.loadAsync(`/models/fauna/${file}.glb`).then((g) => {
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        m.castShadow = false
        m.receiveShadow = false
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          mat.userData.rfNoLift = true
          const std = mat as THREE.MeshStandardMaterial
          if (std.map) std.map.anisotropy = 4
        }
      })
      const box = new THREE.Box3().setFromObject(g.scene)
      const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3())
      return { scene: g.scene, maxDim: Math.max(s.x, s.y, s.z, 1e-4), cx: c.x, cy: c.y, cz: c.z, minY: box.min.y }
    })
    cache.set(file, p)
  }
  return p
}
const warmed = new Map<string, Promise<void>>()

// ── Slots ────────────────────────────────────────────────────────────────────
type Mode = 'sit' | 'alert' | 'hop' | 'forage' | 'walk' | 'flee' | 'fly'
interface Slot {
  pond: boolean
  group: THREE.Group
  fit: THREE.Group | null
  cfg: Cfg | null
  token: number
  ready: boolean
  x: number; z: number; y: number; yaw: number
  mode: Mode
  t: number; wait: number
  fx: number; fz: number; tx: number; tz: number
  hopT: number; hopDur: number; hopsLeft: number; hopYaw: number; fleeing: boolean
  phase: number; seed: number; croakT: number; fails: number
  gy: number; gp: number; ty: number; fy: number
  heading: number; steerT: number; v: number
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const rand = (a: number, b: number) => a + Math.random() * (b - a)
const _c: Collider[] = []
const _d: { x: number; z: number; r: number }[] = []

function free(x: number, z: number, size: number, pond: boolean) {
  if (pondBlocked(x, z)) return false
  if (pond && terrainHeight(x, z) < POND_WATER_Y + 0.04) return false
  if (inCabinPlot(x, z, 0.4)) return false
  if (Math.hypot(x - CAMPFIRE_XZ.x, z - CAMPFIRE_XZ.z) < 2.2) return false
  const r = size * 0.4
  for (const c of collidersNear(x, z, _c)) if (Math.hypot(x - c.x, z - c.z) < c.r + r) return false
  for (const c of deepColliders(x, z, _d)) if (Math.hypot(x - c.x, z - c.z) < c.r + r) return false
  return true
}

function newSlot(pond: boolean): Slot {
  const group = new THREE.Group()
  group.visible = false
  group.rotation.order = 'YXZ'
  return {
    pond, group, fit: null, cfg: null, token: 0, ready: false, x: 0, z: 0, y: 0, yaw: 0, mode: 'sit', t: 0, wait: 0,
    fx: 0, fz: 0, tx: 0, tz: 0, hopT: 0, hopDur: 0.4, hopsLeft: 0, hopYaw: 0, fleeing: false,
    phase: 0, seed: Math.random() * 100, croakT: 4, fails: 0, gy: NaN, gp: 0, ty: 0, fy: 1, heading: 0, steerT: 0, v: 0,
  }
}

export default function Critters() {
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const scene = useThree((s) => s.scene)
  const root = useMemo(() => new THREE.Group(), [])
  const forest = useMemo(() => Array.from({ length: FOREST_SLOTS }, () => newSlot(false)), [])
  const pondSlots = useMemo(() => Array.from({ length: POND_SLOTS }, () => newSlot(true)), [])
  const env = useMemo(() => ({ bank: null as { x: number; z: number }[] | null, water: null as { x: number; z: number }[] | null, look: new THREE.Vector3(), nextAssign: 0 }), [])

  useEffect(() => {
    for (const s of [...forest, ...pondSlots]) root.add(s.group)
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfCritters = { forest, pondSlots }
    return () => { for (const s of [...forest, ...pondSlots]) root.remove(s.group) }
  }, [root, forest, pondSlots])

  function eligible(c: Cfg, night: number) {
    if (c.when === 'any') return true
    return c.when === 'day' ? night < 0.45 : night > 0.35
  }

  function pickCfg(pond: boolean, night: number, slots: Slot[]): Cfg | null {
    const pool = CFG.filter((c) => (c.where === 'pond') === pond && eligible(c, night)
      && slots.filter((s) => s.cfg === c).length < c.max)
    let total = 0
    for (const c of pool) total += c.w
    if (!pool.length) return null
    let r = Math.random() * total
    for (const c of pool) { r -= c.w; if (r <= 0) return c }
    return pool[pool.length - 1]
  }

  function release(s: Slot) {
    s.token++
    s.ready = false
    s.cfg = null
    s.group.visible = false
    if (s.fit) { s.group.remove(s.fit); s.fit = null }
  }

  function place(s: Slot, c: Cfg): boolean {
    const px = playerPos.x, pz = playerPos.z
    if (c.where === 'pond') {
      if (c.style === 'fly') {
        const w = env.water
        if (!w || !w.length) return false
        const p = w[Math.floor(Math.random() * w.length)]
        s.x = p.x; s.z = p.z; s.fy = POND_WATER_Y + rand(0.5, 1.4); s.tx = p.x; s.tz = p.z; s.ty = s.fy
        return true
      }
      const b = env.bank
      if (!b || !b.length) return false
      for (let k = 0; k < 12; k++) {
        const p = b[Math.floor(Math.random() * b.length)]
        if (Math.hypot(p.x - px, p.z - pz) < 5) continue
        if (!free(p.x, p.z, c.size, true)) continue
        s.x = p.x; s.z = p.z
        return true
      }
      return false
    }
    const lx = env.look.x, lz = env.look.z
    for (let k = 0; k < 16; k++) {
      const a = Math.random() * Math.PI * 2, d = rand(11, 38)
      const sx = Math.sin(a), sz = Math.cos(a)
      // Close ones appear out of your sight (behind or beside you), never popping in front of you
      if (d < 27 && sx * lx + sz * lz > 0.15) continue
      const x = px + sx * d, z = pz + sz * d
      if (!free(x, z, c.size, false)) continue
      s.x = x; s.z = z
      return true
    }
    return false
  }

  function assign(s: Slot, night: number) {
    const c = pickCfg(s.pond, night, s.pond ? pondSlots : forest)
    if (!c || !place(s, c)) return
    s.cfg = c
    s.ready = false
    const token = ++s.token
    s.yaw = Math.random() * Math.PI * 2
    s.mode = c.style === 'fly' ? 'fly' : c.style === 'hop' ? 'sit' : 'forage'
    s.wait = rand(0.5, 4)
    s.t = 0; s.gy = NaN; s.v = 0; s.fails = 0; s.fleeing = false
    s.croakT = rand(2, 9)
    void load(c.file).then(async (p) => {
      if (token !== s.token) return
      const clone = p.scene.clone(true)
      const fit = new THREE.Group()
      const k = c.size / p.maxDim
      clone.scale.setScalar(k)
      if (c.style === 'fly') {
        // Modelled lying flat, back toward +Z, head toward +Y: stand it up facing +Z
        clone.position.set(-p.cx * k, -p.cy * k, -p.cz * k)
        fit.rotation.set(-Math.PI / 2, Math.PI, 0, 'YXZ')
      } else {
        clone.position.set(-p.cx * k, -p.minY * k, -p.cz * k)
      }
      fit.add(clone)
      s.group.add(fit)
      s.fit = fit
      // Shaders and textures ready before it shows (once per kind of animal)
      let w = warmed.get(c.file)
      if (!w) { w = warmObject(gl, fit, camera, scene); warmed.set(c.file, w) }
      await w
      if (token !== s.token) { s.group.remove(fit); return }
      s.ready = true
    })
  }

  // ── Hopping ────────────────────────────────────────────────────────────────
  function startHop(s: Slot, c: Cfg, flee: boolean, away: number): boolean {
    for (let k = 0; k < 7; k++) {
      const h = flee ? away + (Math.random() - 0.5) * 1.5 : s.yaw + (Math.random() - 0.5) * 2.4
      const len = c.size * 1.6 * (flee ? 1.9 : 1) * rand(0.75, 1.25)
      const tx = s.x + Math.sin(h) * len, tz = s.z + Math.cos(h) * len
      if (!free(tx, tz, c.size, s.pond)) continue
      s.fx = s.x; s.fz = s.z; s.tx = tx; s.tz = tz
      s.hopYaw = h; s.hopT = 0
      s.hopDur = (0.26 + c.size * 0.35) * (flee ? 0.78 : 1)
      s.mode = 'hop'
      return true
    }
    return false
  }

  function tickHop(s: Slot, c: Cfg, dt: number, pd: number, away: number, toPlayer: number) {
    if (s.mode === 'hop') {
      s.hopT += dt / s.hopDur
      const k = Math.min(1, s.hopT)
      s.x = s.fx + (s.tx - s.fx) * k
      s.z = s.fz + (s.tz - s.fz) * k
      s.yaw += wrap(s.hopYaw - s.yaw) * Math.min(1, dt * 16)
      if (s.hopT >= 1) {
        s.x = s.tx; s.z = s.tz
        s.hopsLeft--
        if (s.fleeing && pd < c.shy * 2.4) { if (!startHop(s, c, true, away)) { s.mode = 'sit'; s.wait = 1 } }
        else if (s.hopsLeft > 0) { if (!startHop(s, c, false, away)) { s.mode = 'sit'; s.wait = 1.5 } }
        else { s.mode = 'sit'; s.fleeing = false; s.wait = rand(1.5, 5) }
      }
      return
    }
    if (pd < c.shy) {
      s.fleeing = true; s.hopsLeft = 4
      if (startHop(s, c, true, away)) return
    } else if (pd < c.shy * 1.8) {
      // Freezes, and watches you
      s.mode = 'alert'
      s.yaw += wrap(toPlayer - s.yaw) * Math.min(1, dt * 4)
      return
    } else if (s.mode === 'alert') { s.mode = 'sit'; s.wait = 1.5 }
    s.wait -= dt
    if (s.wait <= 0) {
      s.hopsLeft = 2 + Math.floor(Math.random() * 3)
      if (!startHop(s, c, false, away)) s.wait = 1.5
    }
  }

  // ── Walking, sniffing, waddling ────────────────────────────────────────────
  function tickWalk(s: Slot, c: Cfg, dt: number, pd: number, away: number, toPlayer: number) {
    const sp = c.speed ?? 0.5
    if (pd < c.shy * 0.8 && s.mode !== 'flee') { s.mode = 'flee'; s.t = 0; s.steerT = 0; s.heading = away }
    else if (pd < c.shy * 1.7 && s.mode !== 'flee' && s.mode !== 'alert') { s.mode = 'alert'; s.t = 0 }
    let want = 0
    switch (s.mode) {
      case 'alert':
        s.t += dt
        s.yaw += wrap(toPlayer - s.yaw) * Math.min(1, dt * 3)
        if (s.t > 3) { s.mode = 'walk'; s.heading = away; s.tx = s.x + Math.sin(away) * rand(4, 7); s.tz = s.z + Math.cos(away) * rand(4, 7) }
        else if (pd > c.shy * 2.2) { s.mode = 'forage'; s.wait = rand(1, 3) }
        break
      case 'flee': {
        s.t += dt
        s.steerT -= dt
        if (s.steerT <= 0) { s.steerT = 0.7; s.heading = away + (Math.random() - 0.5) * 0.9 }
        want = Math.max(sp * 3.2, sp + 0.8)
        if (pd > c.shy * 2.6 || s.t > 14) { s.mode = 'alert'; s.t = 0 }
        break
      }
      case 'walk': {
        const dx = s.tx - s.x, dz = s.tz - s.z, d = Math.hypot(dx, dz)
        s.heading = Math.atan2(dx, dz)
        want = sp
        if (d < 0.25) { s.mode = 'forage'; s.wait = rand(2, 7) }
        break
      }
      default: {
        s.wait -= dt
        if (s.wait <= 0) {
          // Ambles off a little way
          for (let k = 0; k < 6; k++) {
            const h = s.yaw + (Math.random() - 0.5) * 2.6, r = rand(2.5, 8)
            const tx = s.x + Math.sin(h) * r, tz = s.z + Math.cos(h) * r
            if (free(tx, tz, c.size, s.pond) && free((s.x + tx) / 2, (s.z + tz) / 2, c.size, s.pond)) { s.tx = tx; s.tz = tz; s.mode = 'walk'; break }
          }
          s.wait = rand(1.5, 4)
        }
      }
    }
    // Speed eases up and down
    s.v += (want - s.v) * Math.min(1, dt * (want > s.v ? 3 : 7))
    if (s.v > 0.01) {
      s.yaw += wrap(s.heading - s.yaw) * Math.min(1, dt * (s.mode === 'flee' ? 7 : 3.5))
      const nx = s.x + Math.sin(s.yaw) * s.v * dt, nz = s.z + Math.cos(s.yaw) * s.v * dt
      if (free(nx, nz, c.size, s.pond)) { s.x = nx; s.z = nz; s.fails = 0 }
      else {
        // Something in the way: turn aside
        s.v *= 0.4
        s.heading = s.yaw + (Math.random() < 0.5 ? 1 : -1) * rand(0.9, 1.8)
        if (s.mode === 'walk' && ++s.fails > 3) { s.mode = 'forage'; s.wait = 2; s.fails = 0 }
        if (s.mode === 'flee') s.steerT = 0.5
      }
    }
  }

  // ── Dragonflies: hover, then dart ──────────────────────────────────────────
  function tickFly(s: Slot, dt: number) {
    const dx = s.tx - s.x, dz = s.tz - s.z, dy = s.ty - s.fy
    const d = Math.hypot(dx, dy, dz)
    if (d < 0.2) {
      s.v = 0
      s.wait -= dt
      if (s.wait <= 0) {
        const w = env.water
        if (w && w.length) { const p = w[Math.floor(Math.random() * w.length)]; s.tx = p.x; s.tz = p.z; s.ty = POND_WATER_Y + rand(0.4, 1.7) }
        s.wait = rand(0.4, 2.4)
      }
    } else {
      const want = Math.min(d / Math.max(dt, 1e-3), 3.6) * Math.min(1, d / 0.9 + 0.25)
      s.v += (want - s.v) * Math.min(1, dt * 6)
      s.x += (dx / d) * s.v * dt; s.z += (dz / d) * s.v * dt; s.fy += (dy / d) * s.v * dt
      s.yaw += wrap(Math.atan2(dx, dz) - s.yaw) * Math.min(1, dt * 9)
    }
  }

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const night = daylight.fireflies
    camera.getWorldDirection(env.look)
    const l = Math.hypot(env.look.x, env.look.z) || 1
    env.look.set(env.look.x / l, 0, env.look.z / l)
    const px = playerPos.x, pz = playerPos.z
    const t = performance.now() / 1000

    if (!env.bank && pondReady()) {
      env.bank = pondSpots('bank').filter((p) => p.shore < 3.2)
      env.water = pondSpots('water')
    }
    const pondD = Math.hypot(px - POND_CENTRE.x, pz - POND_CENTRE.z)
    const nearPond = pondD < 80 && !!env.bank

    // One new animal at most per frame (so nothing arrives with a hitch)
    let assigned = false
    for (const s of [...forest, ...pondSlots]) {
      const c = s.cfg
      if (s.pond && !nearPond) { if (c) release(s); continue }
      if (!c) {
        if (!assigned && t > env.nextAssign) { assign(s, night); assigned = true; env.nextAssign = t + 0.25 }
        continue
      }
      const dxp = s.x - px, dzp = s.z - pz
      const pd = Math.hypot(dxp, dzp)
      // Out of range, or the wrong time of day and out of sight: gone, and something else turns up
      const inView = (-dxp * env.look.x - dzp * env.look.z) / (pd || 1) > 0.25
      if (!s.pond && (pd > 56 || (!eligible(c, night) && (pd > 40 || !inView)))) { release(s); continue }
      if (s.pond && c.style === 'fly' && night > 0.45 && !inView) { release(s); continue }
      if (!s.ready) continue
      s.group.visible = pd < 62
      if (!s.group.visible) continue

      const toPlayer = Math.atan2(-dxp, -dzp)
      const away = Math.atan2(dxp, dzp)
      if (c.style === 'hop') tickHop(s, c, dt, pd, away, toPlayer)
      else if (c.style === 'walk') tickWalk(s, c, dt, pd, away, toPlayer)
      else tickFly(s, dt)

      // ── Put it on the ground ──
      let y: number, pitch = 0, roll = 0, yawOff = 0
      if (c.style === 'fly') {
        y = s.fy + Math.sin(t * 7 + s.seed) * 0.02
        pitch = Math.min(0.35, s.v * 0.1)
        roll = Math.sin(t * 1.3 + s.seed) * 0.06
      } else {
        const gy = terrainHeight(s.x, s.z)
        if (Number.isNaN(s.gy)) s.gy = gy
        s.gy += (gy - s.gy) * Math.min(1, dt * 12)
        y = s.gy
        if (c.style === 'hop') {
          if (s.mode === 'hop') {
            const k = Math.min(1, s.hopT)
            y += c.size * 0.42 * 4 * k * (1 - k)
            pitch = -0.5 + k * 1.0
          } else if (s.mode === 'alert') {
            pitch = -0.1
          } else {
            // Sitting: glances about, breathing
            yawOff = Math.sin(t * 0.6 + s.seed) * 0.35 * Math.max(0, Math.sin(t * 0.17 + s.seed * 2))
            pitch = Math.sin(t * 2.4 + s.seed) * 0.02
          }
        } else {
          const sp = c.speed ?? 0.5
          const moving = Math.min(1, s.v / Math.max(sp, 0.05))
          s.phase += dt * Math.min(16, (s.v / Math.max(c.size * 0.22, 0.04)) * 3.2)
          y += Math.abs(Math.sin(s.phase)) * c.size * 0.03 * moving
          roll = Math.sin(s.phase) * 0.08 * moving
          yawOff = Math.sin(s.phase) * 0.07 * moving
          // Follows the slope under its head and tail
          const hl = c.size * 0.35
          const hF = terrainHeight(s.x + Math.sin(s.yaw) * hl, s.z + Math.cos(s.yaw) * hl)
          const hB = terrainHeight(s.x - Math.sin(s.yaw) * hl, s.z - Math.cos(s.yaw) * hl)
          const slope = Math.max(-0.4, Math.min(0.4, Math.atan2(hB - hF, hl * 2)))
          s.gp += (slope - s.gp) * Math.min(1, dt * 8)
          pitch = s.gp
          if (s.mode === 'forage') {
            // Nose down, sniffing along the ground
            pitch += 0.12 + 0.1 * Math.sin(t * 2.6 + s.seed) * Math.max(0, Math.sin(t * 0.4 + s.seed))
            yawOff = Math.sin(t * 0.9 + s.seed) * 0.18
          } else if (s.mode === 'alert') pitch -= 0.1
        }
      }
      s.group.position.set(s.x, y, s.z)
      s.group.rotation.set(pitch, s.yaw + yawOff, roll)

      // Frogs and toads croak after dusk
      if (c.croak) {
        s.croakT -= dt
        if (s.croakT <= 0) {
          s.croakT = rand(5, 14)
          if (night > 0.35 && pd < 45) croak(1 - pd / 45)
        }
      }
    }
  })

  return <primitive object={root} />
}

