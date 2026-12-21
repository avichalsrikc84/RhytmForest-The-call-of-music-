import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { playerPos } from '../../world/shared'
import { daylight } from '../../world/timeOfDay'
import { terrainHeight, collidersNear, inCabinPlot, getOuterTreeLayout, CAMPFIRE_XZ, type Collider } from '../../world/layout'
import { deepColliders, tileOf, tileTrees } from '../../world/deepForest'
import { pondReady, pondSpots, pondBlocked, POND_CENTRE, POND_WATER_Y } from '../../world/pondGround'
import { warmObject } from './Performance'
import { croak } from './Fauna'
import { RIGS, buildDef, makeRig, animate, newPose, strideOf, type RigDef, type RigInst, type Pose } from './critterRig'

/**
 * The small animals of the forest: squirrels and chipmunks on the tree trunks,
 * hares, turkeys in little flocks, hedgehogs, badgers, raccoons, frogs,
 * turtles, dragonflies and more. (The songbirds sit in their nests: see NestBirds.)
 *
 * Real, textured models (CC0, from mint.gg, in public/models/fauna), each a
 * single still mesh that is given a skeleton in code (see critterRig), so each
 * moves the way the real animal does: climbing (squirrels, chipmunks), hopping
 * (hares, frogs), waddling and sniffing (hedgehog, badger, raccoon, skunk...),
 * crawling (turtle), hovering and darting (dragonflies).
 *
 * There are only a few of them about at once, and each keeps near its own
 * patch: nothing roams all over the forest.
 */

type Style = 'hop' | 'walk' | 'fly' | 'tree'
interface Cfg {
  file: string
  /** Largest dimension of the animal in metres (nose to tail, or its height if it sits upright) */
  size: number
  style: Style
  /** Walking speed, m/s (walkers) or climbing speed (tree animals) */
  speed?: number
  /** Distance it bolts at (m) */
  shy: number
  when: 'day' | 'night' | 'any'
  where: 'forest' | 'pond'
  /** How often it's picked, and the most that are about at once */
  w: number
  max: number
  /** How far from where it appeared it wanders (m) */
  leash?: number
  /** Comes as a little flock of two or three, and only one flock at a time */
  flock?: boolean
  croak?: boolean
}

const CFG: Cfg[] = [
  // Forest, by day
  { file: 'red-squirrel', size: 0.34, style: 'tree', speed: 0.6, shy: 5.5, when: 'day', where: 'forest', w: 3, max: 2 },
  { file: 'eastern-chipmunk', size: 0.2, style: 'tree', speed: 0.45, shy: 4, when: 'day', where: 'forest', w: 2.5, max: 1 },
  { file: 'gray-squirrel', size: 0.45, style: 'tree', speed: 0.65, shy: 5.5, when: 'day', where: 'forest', w: 2.5, max: 1 },
  { file: 'fox-squirrel', size: 0.5, style: 'tree', speed: 0.6, shy: 5.5, when: 'day', where: 'forest', w: 2, max: 1 },
  { file: 'pileated-woodpecker', size: 0.42, style: 'tree', speed: 0.3, shy: 6, when: 'day', where: 'forest', w: 1.5, max: 1 },
  { file: 'yellow-bellied-marmot', size: 0.6, style: 'walk', speed: 0.4, shy: 7, when: 'day', where: 'forest', w: 1, max: 1, leash: 8 },
  { file: 'cottontail-rabbit', size: 0.42, style: 'hop', shy: 7, when: 'any', where: 'forest', w: 1.6, max: 1, leash: 10 },
  { file: 'weasel', size: 0.35, style: 'walk', speed: 1.0, shy: 7, when: 'any', where: 'forest', w: 1, max: 1, leash: 12 },
  { file: 'european-brown-hare', size: 0.5, style: 'hop', shy: 9, when: 'any', where: 'forest', w: 1.4, max: 1, leash: 12 },
  { file: 'groundhog', size: 0.5, style: 'walk', speed: 0.45, shy: 7, when: 'day', where: 'forest', w: 1.2, max: 1, leash: 9 },
  { file: 'pine-marten', size: 0.7, style: 'walk', speed: 1.1, shy: 8, when: 'day', where: 'forest', w: 1, max: 1, leash: 14 },
  { file: 'wild-turkey', size: 0.95, style: 'walk', speed: 0.7, shy: 9, when: 'day', where: 'forest', w: 1.4, max: 3, leash: 5, flock: true },
  // Forest, at night
  { file: 'european-hedgehog', size: 0.26, style: 'walk', speed: 0.3, shy: 3, when: 'night', where: 'forest', w: 3, max: 1, leash: 8 },
  { file: 'european-badger', size: 0.75, style: 'walk', speed: 0.8, shy: 8, when: 'night', where: 'forest', w: 2, max: 1, leash: 12 },
  { file: 'raccoon', size: 0.8, style: 'walk', speed: 0.6, shy: 7, when: 'night', where: 'forest', w: 2, max: 1, leash: 10 },
  { file: 'striped-skunk', size: 0.6, style: 'walk', speed: 0.45, shy: 5, when: 'night', where: 'forest', w: 1.5, max: 1, leash: 9 },
  { file: 'virginia-opossum', size: 0.75, style: 'walk', speed: 0.4, shy: 5, when: 'night', where: 'forest', w: 1.5, max: 1, leash: 9 },
  { file: 'field-mouse', size: 0.15, style: 'walk', speed: 0.35, shy: 2.5, when: 'night', where: 'forest', w: 2, max: 1, leash: 5 },
  { file: 'north-american-porcupine', size: 0.7, style: 'walk', speed: 0.3, shy: 4, when: 'night', where: 'forest', w: 1, max: 1, leash: 8 },
  // Around Amma's pond
  { file: 'american-bullfrog', size: 0.18, style: 'hop', shy: 2.2, when: 'any', where: 'pond', w: 3, max: 2, croak: true, leash: 6 },
  { file: 'common-toad', size: 0.12, style: 'hop', shy: 2, when: 'any', where: 'pond', w: 2, max: 1, croak: true, leash: 6 },
  { file: 'spotted-salamander', size: 0.18, style: 'walk', speed: 0.08, shy: 1.6, when: 'any', where: 'pond', w: 1, max: 1, leash: 3 },
  { file: 'painted-turtle', size: 0.22, style: 'walk', speed: 0.06, shy: 3, when: 'any', where: 'pond', w: 1.5, max: 1, leash: 5 },
  { file: 'north-american-beaver', size: 0.9, style: 'walk', speed: 0.35, shy: 7, when: 'any', where: 'pond', w: 1.6, max: 1, leash: 8 },
  { file: 'american-mink', size: 0.6, style: 'walk', speed: 0.8, shy: 7, when: 'any', where: 'pond', w: 1, max: 1, leash: 10 },
  { file: 'mallard-duck', size: 0.58, style: 'walk', speed: 0.35, shy: 6, when: 'day', where: 'pond', w: 2, max: 2, leash: 6, flock: true },
  { file: 'river-otter', size: 0.9, style: 'walk', speed: 0.7, shy: 8, when: 'any', where: 'pond', w: 1, max: 1, leash: 12 },
  { file: 'blue-dragonfly', size: 0.17, style: 'fly', shy: 0, when: 'day', where: 'pond', w: 4, max: 4 },
]

const FOREST_SLOTS = 7
const POND_SLOTS = 8

// ── Loading: each model once, when first needed, given its own skeleton (see critterRig) ──
const loader = new GLTFLoader()
const cache = new Map<string, Promise<RigDef>>()
/** A model with its skeleton's skin weights worked out (once per kind of animal). */
export function loadRig(file: string, size: number, url = `/models/fauna/${file}.glb`): Promise<RigDef> {
  let p = cache.get(file)
  if (!p) {
    p = loader.loadAsync(url).then((g) => {
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          mat.userData.rfNoLift = true
          const std = mat as THREE.MeshStandardMaterial
          if (std.map) std.map.anisotropy = 4
        }
      })
      return buildDef(g.scene, RIGS[file], size)
    })
    cache.set(file, p)
  }
  return p
}
const warmed = new Map<string, Promise<void>>()
/** Shaders and textures ready before an animal shows (once per kind of animal). */
export function warmRig(file: string, gl: THREE.WebGLRenderer, obj: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene) {
  let w = warmed.get(file)
  if (!w) { w = warmObject(gl, obj, camera, scene); warmed.set(file, w) }
  return w
}

// ── Trees to live on ─────────────────────────────────────────────────────────
interface TreeInfo { x: number; z: number; scale: number }
const _trees: TreeInfo[] = []
/** A tree's trunk radius at a height above its foot (matches how the trees are built). */
const trunkR = (T: TreeInfo, y: number) => 0.18 * T.scale * (1 - 0.4 * Math.min(0.5, y / (3.2 * T.scale))) + 0.015

// ── Slots ────────────────────────────────────────────────────────────────────
type Mode = 'sit' | 'alert' | 'hop' | 'forage' | 'walk' | 'flee' | 'fly'
/** A tree animal: clinging to the trunk, climbing it, or down on the ground by the foot of it. */
type TreeMode = 'cling' | 'climb' | 'gsit' | 'ghop' | 'gback'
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
  rig: RigInst | null; pose: Pose; stride: number; px: number; pz: number; alertK: number; forageK: number
  /** Where it appeared: it stays near here */
  homeX: number; homeZ: number
  // Tree animals
  tree: TreeInfo | null; tm: TreeMode; ang: number; cy: number; ctarget: number; cdir: number; cwait: number
  flip: number; cfast: number; spin: number; toGround: boolean; climbV: number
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
    rig: null, pose: newPose(), stride: 0.3, px: 0, pz: 0, alertK: 0, forageK: 0, homeX: 0, homeZ: 0,
    tree: null, tm: 'cling', ang: 0, cy: 0, ctarget: 0, cdir: 1, cwait: 0, flip: 0, cfast: 0, spin: 1, toGround: false, climbV: 0,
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
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfCritters = {
      forest, pondSlots,
      /** Test: puts this animal in a forest slot near you. Returns where it is (or null). */
      force: (file: string, slot = 0) => {
        const c = CFG.find((x) => x.file === file), s = forest[slot]
        if (!c || !s) return null
        for (let k = 0; k < 20; k++) if (place(s, c)) { spawn(s, c); return { x: s.x, z: s.z, tree: !!s.tree } }
        return null
      },
    }
    return () => { for (const s of [...forest, ...pondSlots]) root.remove(s.group) }
  }, [root, forest, pondSlots])

  function eligible(c: Cfg, night: number) {
    if (c.when === 'any') return true
    return c.when === 'day' ? night < 0.45 : night > 0.35
  }

  function pickCfg(pond: boolean, night: number, slots: Slot[]): Cfg | null {
    const pool = CFG.filter((c) => (c.where === 'pond') === pond && eligible(c, night)
      && slots.filter((s) => s.cfg === c).length < (c.flock ? 1 : c.max))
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
    s.tree = null
    s.group.visible = false
    if (s.fit) { s.group.remove(s.fit); s.fit = null }
    s.rig = null
  }

  /** A tree to live on: a trunk 12 to 40 m from you, never popping up in front of your eyes. */
  function pickTree(): TreeInfo | null {
    const px = playerPos.x, pz = playerPos.z
    _trees.length = 0
    for (const t of getOuterTreeLayout()) { const d = Math.hypot(t.x - px, t.z - pz); if (d > 12 && d < 40) _trees.push(t) }
    const tx = tileOf(px), tz = tileOf(pz)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const t of tileTrees(tx + i, tz + j)) { const d = Math.hypot(t.x - px, t.z - pz); if (d > 12 && d < 40) _trees.push(t) }
    }
    for (let k = 0; k < 14 && _trees.length; k++) {
      const t = _trees[Math.floor(Math.random() * _trees.length)]
      const dx = t.x - px, dz = t.z - pz, d = Math.hypot(dx, dz)
      if (d < 27 && (dx * env.look.x + dz * env.look.z) / d > 0.15) continue
      if (inCabinPlot(t.x, t.z, 1.5)) continue
      return { x: t.x, z: t.z, scale: t.scale }
    }
    return null
  }

  function place(s: Slot, c: Cfg): boolean {
    const px = playerPos.x, pz = playerPos.z
    if (c.style === 'tree') {
      const T = pickTree()
      if (!T) return false
      s.tree = T
      s.x = T.x; s.z = T.z
      return true
    }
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

  /** Set a slot up as this animal at (s.x, s.z) and load it. */
  function spawn(s: Slot, c: Cfg, homeX = s.x, homeZ = s.z) {
    s.cfg = c
    s.ready = false
    const token = ++s.token
    s.yaw = Math.random() * Math.PI * 2
    s.mode = c.style === 'fly' ? 'fly' : c.style === 'hop' ? 'sit' : 'forage'
    s.wait = rand(0.5, 4)
    s.t = 0; s.gy = NaN; s.v = 0; s.fails = 0; s.fleeing = false
    s.croakT = rand(2, 9)
    s.px = s.x; s.pz = s.z; s.alertK = 0; s.forageK = 0
    s.homeX = homeX; s.homeZ = homeZ
    s.pose = newPose(); s.pose.phase = Math.random()
    if (c.style === 'tree' && s.tree) {
      // Starts clinging to the trunk, on the side that faces you, a little way up
      const T = s.tree
      const ground = terrainHeight(T.x, T.z)
      s.ang = Math.atan2(playerPos.x - T.x, playerPos.z - T.z) + rand(-0.9, 0.9)
      s.cy = ground + rand(1.0, Math.min(T.scale * 3.2 * 0.6, 4))
      s.tm = 'cling'; s.cwait = rand(1, 4); s.cdir = 1; s.flip = 0; s.cfast = 0; s.spin = Math.random() < 0.5 ? 1 : -1; s.toGround = false
    }
    void loadRig(c.file, c.size).then(async (def) => {
      if (token !== s.token) return
      const rig = makeRig(def)
      const fit = rig.group
      s.group.add(fit)
      s.fit = fit
      s.rig = rig
      s.stride = c.style === 'tree' ? def.H * 0.8 : strideOf(def)
      await warmRig(c.file, gl, fit, camera, scene)
      if (token !== s.token) { s.group.remove(fit); return }
      s.ready = true
    })
  }

  function assign(s: Slot, night: number) {
    const c = pickCfg(s.pond, night, s.pond ? pondSlots : forest)
    if (!c || !place(s, c)) return
    spawn(s, c)
    if (c.flock) {
      // A flock: two or three together (never one on its own)
      const want = 1 + Math.floor(Math.random() * 2)
      let made = 0
      for (const o of forest) {
        if (made >= want) break
        if (o === s || o.cfg) continue
        for (let k = 0; k < 8; k++) {
          const x = s.x + rand(-3, 3), z = s.z + rand(-3, 3)
          if (Math.hypot(x - s.x, z - s.z) < 1 || !free(x, z, c.size, false)) continue
          o.x = x; o.z = z
          spawn(o, c, s.x, s.z)
          made++
          break
        }
      }
      if (!made) release(s)
    }
  }

  // ── Hopping ────────────────────────────────────────────────────────────────
  function startHop(s: Slot, c: Cfg, flee: boolean, away: number): boolean {
    const leash = c.leash ?? 12
    for (let k = 0; k < 7; k++) {
      let h = flee ? away + (Math.random() - 0.5) * 1.5 : s.yaw + (Math.random() - 0.5) * 2.4
      // Strays back toward its own patch
      if (!flee && Math.hypot(s.x - s.homeX, s.z - s.homeZ) > leash * 0.7) h = Math.atan2(s.homeX - s.x, s.homeZ - s.z) + (Math.random() - 0.5) * 0.8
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
        else { s.mode = 'sit'; s.fleeing = false; s.wait = rand(2.5, 7) }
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
      s.hopsLeft = 1 + Math.floor(Math.random() * 3)
      if (!startHop(s, c, false, away)) s.wait = 1.5
    }
  }

  // ── Walking, sniffing, waddling ────────────────────────────────────────────
  function tickWalk(s: Slot, c: Cfg, dt: number, pd: number, away: number, toPlayer: number) {
    const sp = c.speed ?? 0.5
    const leash = c.leash ?? 12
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
        if (d < 0.25) { s.mode = 'forage'; s.wait = rand(3, 9) }
        break
      }
      default: {
        s.wait -= dt
        if (s.wait <= 0) {
          // Ambles off a little way, but never far from its own patch
          for (let k = 0; k < 8; k++) {
            const toHome = Math.atan2(s.homeX - s.x, s.homeZ - s.z)
            const far = Math.hypot(s.x - s.homeX, s.z - s.homeZ) > leash * 0.6
            const h = far ? toHome + (Math.random() - 0.5) * 1.2 : s.yaw + (Math.random() - 0.5) * 2.6, r = rand(2, Math.min(7, leash * 0.6))
            const tx = s.x + Math.sin(h) * r, tz = s.z + Math.cos(h) * r
            if (Math.hypot(tx - s.homeX, tz - s.homeZ) > leash) continue
            if (free(tx, tz, c.size, s.pond) && free((s.x + tx) / 2, (s.z + tz) / 2, c.size, s.pond)) { s.tx = tx; s.tz = tz; s.mode = 'walk'; break }
          }
          s.wait = rand(3, 8)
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

  // ── Tree animals: on the trunk, up and down it, now and then down to the ground ──
  /** Where it is on the trunk (position, and the way it faces: toward the trunk). */
  function onTrunk(s: Slot, def: RigDef) {
    const T = s.tree!
    const r = trunkR(T, s.cy - terrainHeight(T.x, T.z)) + def.L * 0.2 + 0.02
    s.x = T.x + Math.sin(s.ang) * r
    s.z = T.z + Math.cos(s.ang) * r
    s.yaw = wrap(s.ang + Math.PI)
  }
  function groundHop(s: Slot, c: Cfg, tx: number, tz: number, fast: boolean) {
    s.fx = s.x; s.fz = s.z; s.tx = tx; s.tz = tz
    s.hopYaw = Math.atan2(tx - s.x, tz - s.z); s.hopT = 0
    s.hopDur = (0.26 + c.size * 0.35) * (fast ? 0.75 : 1)
  }
  function tickTree(s: Slot, c: Cfg, dt: number, pd: number, away: number) {
    const T = s.tree!, def = s.rig!.def
    const ground = terrainHeight(T.x, T.z)
    const hMax = Math.min(T.scale * 3.2 * 0.82, 6.5) + ground
    const hMin = ground + 0.8
    const spd = c.speed ?? 0.5
    s.climbV = 0
    switch (s.tm) {
      case 'cling': {
        s.cwait -= dt
        if (pd < c.shy) {
          // Scared: up the trunk, round to the side away from you
          s.cdir = 1; s.ctarget = Math.min(hMax, s.cy + rand(1.5, 3)); s.tm = 'climb'; s.cfast = 1; s.toGround = false
        } else if (s.cwait <= 0) {
          s.cfast = 0
          if (Math.random() < 0.28 && s.cy - ground < 4.5) { s.ctarget = ground; s.toGround = true }
          else s.ctarget = Math.max(hMin, Math.min(hMax, s.cy + rand(-2.4, 2.8)))
          if (Math.abs(s.ctarget - s.cy) < 0.5) s.ctarget = s.cy + (s.cy + 1 > hMax ? -1 : 1)
          s.cdir = Math.sign(s.ctarget - s.cy) || 1
          s.tm = 'climb'
        }
        onTrunk(s, def)
        break
      }
      case 'climb': {
        const dy = s.ctarget - s.cy
        const step = Math.min(Math.abs(dy), spd * (s.cfast ? 2.4 : 1) * dt)
        s.cy += Math.sign(dy) * step
        s.cdir = Math.sign(dy) || s.cdir
        s.climbV = step / Math.max(dt, 1e-4)
        s.spin = s.spin || 1
        // Spirals a little round the trunk as it goes; when scared, round to the side away from you
        s.ang += s.spin * step * 0.3
        if (s.cfast) s.ang += wrap(Math.atan2(T.x - playerPos.x, T.z - playerPos.z) - s.ang) * Math.min(1, dt * 2)
        s.pose.phase = (s.pose.phase + step / s.stride) % 1
        onTrunk(s, def)
        if (Math.abs(s.ctarget - s.cy) < 0.02) {
          s.cfast = 0
          if (s.toGround && s.cy <= ground + 0.05) {
            // Down at the foot of the tree: sits up, looks about, hops around
            s.tm = 'gsit'; s.toGround = false; s.wait = rand(2, 5); s.hopsLeft = 1 + Math.floor(Math.random() * 2)
            s.yaw = wrap(s.ang + Math.PI)
          } else { s.tm = 'cling'; s.cwait = rand(3, 8); s.spin = Math.random() < 0.5 ? 1 : -1; if (Math.random() < 0.6) s.cdir = 1 }
        }
        break
      }
      case 'gsit': {
        s.wait -= dt
        s.yaw += wrap(s.ang - s.yaw) * Math.min(1, dt * 3)
        if (pd < c.shy * 0.85) { s.tm = 'gback'; s.fleeing = true; s.hopT = 1 }
        else if (s.wait <= 0) {
          if (s.hopsLeft > 0) {
            // A hop or two around the foot of the tree
            const a = Math.random() * Math.PI * 2, r = rand(0.5, 1.8)
            groundHop(s, c, T.x + Math.sin(a) * r, T.z + Math.cos(a) * r, false)
            s.hopsLeft--; s.tm = 'ghop'
          } else { s.tm = 'gback'; s.hopT = 1 }
        }
        break
      }
      case 'ghop': {
        s.hopT += dt / s.hopDur
        const k = Math.min(1, s.hopT)
        s.x = s.fx + (s.tx - s.fx) * k; s.z = s.fz + (s.tz - s.fz) * k
        s.yaw += wrap(s.hopYaw - s.yaw) * Math.min(1, dt * 16)
        if (s.hopT >= 1) { s.x = s.tx; s.z = s.tz; s.tm = 'gsit'; s.wait = rand(1.2, 3.5) }
        break
      }
      case 'gback': {
        // Hops back to the trunk, then starts climbing
        const touch = trunkR(T, 0) + def.L * 0.2 + 0.05
        const dx = T.x - s.x, dz = T.z - s.z, d = Math.hypot(dx, dz)
        if (s.hopT >= 1) {
          if (d <= touch + 0.12) {
            s.ang = Math.atan2(s.x - T.x, s.z - T.z); s.cy = ground; s.tm = 'climb'; s.cdir = 1; s.cfast = s.fleeing ? 1 : 0
            s.ctarget = ground + rand(1.5, 3); s.fleeing = false; s.toGround = false
            break
          }
          const step = Math.min(Math.max(d - touch, 0.02), c.size * 1.7)
          groundHop(s, c, s.x + (dx / d) * step, s.z + (dz / d) * step, s.fleeing)
        }
        s.hopT += dt / s.hopDur
        const k = Math.min(1, s.hopT)
        s.x = s.fx + (s.tx - s.fx) * k; s.z = s.fz + (s.tz - s.fz) * k
        s.yaw += wrap(s.hopYaw - s.yaw) * Math.min(1, dt * 16)
        if (s.hopT >= 1) { s.x = s.tx; s.z = s.tz; s.hopT = 1 }
        break
      }
    }
    void away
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

    // One new animal at most per frame (so nothing arrives with a hitch), and not too soon after the last
    let assigned = false
    for (const s of [...forest, ...pondSlots]) {
      const c = s.cfg
      if (s.pond && !nearPond) { if (c) release(s); continue }
      if (!c) {
        if (!assigned && t > env.nextAssign) { assign(s, night); assigned = true; env.nextAssign = t + (s.cfg ? 3 : 0.4) }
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
      if (c.style === 'tree') tickTree(s, c, dt, pd, away)
      else if (c.style === 'hop') tickHop(s, c, dt, pd, away, toPlayer)
      else if (c.style === 'walk') tickWalk(s, c, dt, pd, away, toPlayer)
      else tickFly(s, dt)

      // ── Pose its skeleton, and put it on the ground ──
      const rig = s.rig!
      const P = s.pose
      const moved = Math.hypot(s.x - s.px, s.z - s.pz)
      s.px = s.x; s.pz = s.z
      P.t = t; P.seed = s.seed
      const watching = s.mode === 'alert' || (c.style === 'tree' && (s.tm === 'cling' || s.tm === 'gsit') && pd < c.shy * 1.8)
      s.alertK += ((watching ? 1 : 0) - s.alertK) * Math.min(1, dt * 6)
      s.forageK += ((s.mode === 'forage' ? 1 : 0) - s.forageK) * Math.min(1, dt * 4)
      P.alert = s.alertK; P.forage = s.forageK
      // Head: looks at you when it's alert, otherwise glances about now and then
      const glance = Math.sin(t * 0.6 + s.seed) * 0.6 * Math.max(0, Math.sin(t * 0.17 + s.seed * 2))
      let wantYaw = s.alertK > 0.3 ? Math.max(-0.95, Math.min(0.95, wrap(toPlayer - s.yaw))) : glance
      if (c.style === 'tree' && s.flip > 0.5) wantYaw = -wantYaw        // upside down, left and right swap
      P.headYaw += (wantYaw - P.headYaw) * Math.min(1, dt * 5)
      let y: number, pitch = 0, roll = 0
      if (c.style === 'fly') {
        y = s.fy + Math.sin(t * 7 + s.seed) * 0.02
        pitch = Math.min(0.35, s.v * 0.1)
        roll = Math.sin(t * 1.3 + s.seed) * 0.06
      } else if (c.style === 'tree') {
        const T = s.tree!
        const onBark = s.tm === 'cling' || s.tm === 'climb'
        // Head up going up; going down it turns head-first, belly still to the bark
        const wantFlip = onBark && s.cdir < 0 ? 1 : 0
        s.flip += (wantFlip - s.flip) * Math.min(1, dt * 7)
        const climbing = s.tm === 'climb'
        P.move += ((climbing ? 1 : 0) - P.move) * Math.min(1, dt * 10)
        P.climb += ((climbing ? 1 : 0) - P.climb) * Math.min(1, dt * 8)
        P.power = s.cfast ? 1 : 0.4
        P.hopK = (s.tm === 'ghop' || (s.tm === 'gback' && s.hopT > 0 && s.hopT < 1)) ? Math.min(1, s.hopT) : -1
        P.crouch = s.tm === 'gsit' && s.wait < 0.35 ? 1 - Math.max(0, s.wait) / 0.35 : 0
        if (onBark) {
          y = s.cy + rig.def.H * s.flip
          roll = Math.PI * s.flip
        } else {
          y = terrainHeight(s.x, s.z)
          if (P.hopK >= 0) { const k = P.hopK; y += c.size * 0.42 * 4 * k * (1 - k); pitch = -0.4 + k * 0.8 }
        }
        void T
      } else {
        const gy = terrainHeight(s.x, s.z)
        if (Number.isNaN(s.gy)) s.gy = gy
        s.gy += (gy - s.gy) * Math.min(1, dt * 12)
        y = s.gy
        if (c.style === 'hop') {
          P.move = 0
          P.hopK = s.mode === 'hop' ? Math.min(1, s.hopT) : -1
          P.crouch = s.mode === 'sit' && s.wait < 0.35 ? 1 - Math.max(0, s.wait) / 0.35 : 0
          if (s.mode === 'hop') {
            const k = Math.min(1, s.hopT)
            y += c.size * 0.42 * 4 * k * (1 - k)
            pitch = -0.4 + k * 0.8
          }
        } else {
          const sp = c.speed ?? 0.5
          P.hopK = -1; P.crouch = 0
          P.move += (Math.min(1, s.v / Math.max(0.04, sp * 0.55)) - P.move) * Math.min(1, dt * 10)
          P.power = Math.min(1, s.v / Math.max(0.1, sp * 3.2))
          if (moved > 1e-4) P.phase = (P.phase + moved / s.stride) % 1
          // Follows the slope under its head and tail
          const hl = c.size * 0.35
          const hF = terrainHeight(s.x + Math.sin(s.yaw) * hl, s.z + Math.cos(s.yaw) * hl)
          const hB = terrainHeight(s.x - Math.sin(s.yaw) * hl, s.z - Math.cos(s.yaw) * hl)
          const slope = Math.max(-0.4, Math.min(0.4, Math.atan2(hB - hF, hl * 2)))
          s.gp += (slope - s.gp) * Math.min(1, dt * 8)
          pitch = s.gp
        }
      }
      animate(rig, P)
      s.group.position.set(s.x, y, s.z)
      s.group.rotation.set(pitch, s.yaw, roll)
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
