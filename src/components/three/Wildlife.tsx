import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ANIMAL_URLS } from '../../world/animals'
import { playerPos, animalBodies } from '../../world/shared'
import { WORLD_CENTER, terrainHeight } from '../../world/layout'
import { deepColliders, INNER_R } from '../../world/deepForest'
import { inPlaceClearing, PLACE } from '../../world/places'
import { night as nightEv } from '../../world/night'
import { pondSpots, pondPushOut, POND_CENTRE } from '../../world/pondGround'
import { daylight } from '../../world/timeOfDay'
import { seededRNG } from '../../utils/rng'
import { extendLoader, SPECIES, type SpeciesCfg } from './Animals'
import { Motion, fitModel, headBones, type Intent } from './animalMotion'
import { warmObject } from './Performance'

/**
 * Wild animals of the deep forest. Out past the old trees you come across
 * them going about their lives: a sounder of boar rooting under the oaks, a
 * pair of does, a wolf pack at night, a lone moose, an old bear, pheasants in
 * the undergrowth. They graze, wander, rest, look about. Come close and they
 * freeze and stare (the bear rears up on its hind legs to see you better),
 * then bolt, and slow to a trot, then a walk, once they're clear. Only a few
 * are near you at a time, and they're gone again once you've walked on.
 */
interface Group { kind: string; n: [number, number]; w: number; day?: boolean; night?: boolean }
const GROUPS: Group[] = [
  // (Wolves, bears and boar are dangerous now: they live by their own rules in Predators.tsx)
  { kind: 'doe', n: [2, 3], w: 3 },
  { kind: 'deer', n: [1, 2], w: 1.5 },
  { kind: 'moose', n: [1, 1], w: 1.2 },
  { kind: 'pheasant', n: [1, 2], w: 1.6, day: true },
  { kind: 'elk', n: [1, 2], w: 1 },
  { kind: 'fox', n: [1, 1], w: 1 },
  { kind: 'rabbit', n: [1, 3], w: 1.4 },
]
/** Kinds that come down to the pond to drink. */
const DRINKERS = ['doe', 'deer', 'elk', 'moose']
/** No more than this many around you at once. */
const MAX_NEAR = 7
const SPAWN_MIN = 38, SPAWN_MAX = 62
const DESPAWN = 105
/** Clips update every frame this close, at half rate further out. */
const NEAR_ANIM = 30
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

interface Wild { id: string; cfg: SpeciesCfg; x: number; z: number; seed: number; drink?: boolean }

function cfgOf(kind: string) { return SPECIES.find((s) => s.file === kind) }
const available = () => GROUPS.filter((g) => ANIMAL_URLS[g.kind] && cfgOf(g.kind))

/** Somewhere off to the side or behind you, in the trees, not in one of the places. */
const _cols: { x: number; z: number; r: number }[] = []
function spawnSpot(rng: () => number, camYaw: number) {
  for (let k = 0; k < 16; k++) {
    const a = camYaw + Math.PI + (rng() - 0.5) * Math.PI * 1.4
    const r = SPAWN_MIN + rng() * (SPAWN_MAX - SPAWN_MIN)
    const x = playerPos.x + Math.sin(a) * r, z = playerPos.z + Math.cos(a) * r
    if (Math.hypot(x - WORLD_CENTER.x, z - WORLD_CENTER.z) < INNER_R + 6) continue
    if (inPlaceClearing(x, z, 4)) continue
    if (deepColliders(x, z, _cols).some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 1.2)) continue
    return { x, z }
  }
  return null
}

/** Just outside the pond's clearing, out of your sight, for animals coming down to drink. */
function drinkSpot(rng: () => number) {
  const p = PLACE.pond
  for (let k = 0; k < 16; k++) {
    const a = rng() * Math.PI * 2, r = p.clear + 8 + rng() * 14
    const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r
    if (Math.hypot(x - playerPos.x, z - playerPos.z) < 28) continue
    if (deepColliders(x, z, _cols).some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 1.2)) continue
    return { x, z }
  }
  return null
}
/** A spot right at the water's edge (the nearest of a few tried), or null if the pond isn't loaded. */
function shoreSpot(rng: () => number, x: number, z: number) {
  // Flat enough to stand on (steep spots on the bank would put its legs in the slope)
  const slope = (x: number, z: number) => Math.max(Math.abs(terrainHeight(x + 0.8, z) - terrainHeight(x - 0.8, z)), Math.abs(terrainHeight(x, z + 0.8) - terrainHeight(x, z - 0.8))) / 1.6
  const bank = pondSpots('bank').filter((s) => s.shore < 1.6 && s.shore > 0.6 && slope(s.x, s.z) < 0.22)
  if (!bank.length) return null
  let best = bank[0], bd = Infinity
  for (let k = 0; k < 10; k++) {
    const s = bank[Math.floor(rng() * bank.length)]
    const d = Math.hypot(s.x - x, s.z - z)
    if (d < bd) { bd = d; best = s }
  }
  return best
}

export default function Wildlife() {
  const camera = useThree((s) => s.camera)
  const [wild, setWild] = useState<Wild[]>([])
  /** Waiting to come in: one at a time, a moment apart (never several set up in one frame). */
  const queue = useRef<Wild[]>([])
  const queueT = useRef(0)
  const next = useRef(4)
  const seq = useRef(0)
  const fwd = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, dt) => {
    const deep = Math.hypot(playerPos.x - WORLD_CENTER.x, playerPos.z - WORLD_CENTER.z) > INNER_R - 10
    // (Nothing new comes out while the Challava is near: the forest is hiding)
    if (nightEv.omen > 0.05 || nightEv.active) { queue.current.length = 0; next.current = 6 }
    // Walked back to the clearing: they stay in the deep forest
    if (!deep) { if (wild.length) setWild([]); queue.current.length = 0; return }
    // Bring in the next one from the queue
    queueT.current -= dt
    if (queue.current.length && queueT.current <= 0) {
      queueT.current = 0.5
      const w = queue.current.shift()!
      setWild((cur) => [...cur, w])
      return
    }
    next.current -= dt
    if (next.current > 0) return
    next.current = 8 + Math.random() * 14
    // Gone out of range?
    const kept = wild.filter((w) => Math.hypot(w.x - playerPos.x, w.z - playerPos.z) < DESPAWN)
    if (kept.length !== wild.length) setWild(kept)
    if (kept.length + queue.current.length >= MAX_NEAR - 1) return
    const night = daylight.fireflies > 0.5
    const pool = available().filter((g) => (g.night ? night : g.day ? !night : true))
    const total = pool.reduce((s, g) => s + g.w, 0)
    let r = Math.random() * total
    let g = pool.find((p) => (r -= p.w) <= 0) ?? pool[0]
    if (!g) return
    const rng = seededRNG((Math.random() * 2 ** 31) | 0)
    camera.getWorldDirection(fwd)
    // Near the pond, now and then a few come down to the water to drink
    const pond = PLACE.pond
    const byPond = Math.hypot(playerPos.x - pond.x, playerPos.z - pond.z) < 120
    const drink = byPond && !kept.some((w) => w.drink) && rng() < 0.55
    if (drink) g = pool.find((p) => p.kind === DRINKERS[Math.floor(rng() * DRINKERS.length)]) ?? g
    const at = drink ? drinkSpot(rng) : spawnSpot(rng, Math.atan2(fwd.x, fwd.z))
    if (!at) return
    const n = Math.min(MAX_NEAR - kept.length - queue.current.length, g.n[0] + Math.floor(rng() * (g.n[1] - g.n[0] + 1)))
    for (let i = 0; i < n; i++) {
      queue.current.push({ id: `wild-${g.kind}-${seq.current++}`, cfg: cfgOf(g.kind)!, x: at.x + (rng() - 0.5) * 5, z: at.z + (rng() - 0.5) * 5, seed: (rng() * 1e9) | 0, drink })
    }
  })
  return (
    <>
      {wild.map((w) => (
        <Suspense key={w.id} fallback={null}>
          <WildAnimal w={w} />
        </Suspense>
      ))}
    </>
  )
}

type Mode = 'graze' | 'idle' | 'walk' | 'alert' | 'flee' | 'rest' | 'howl' | 'toWater' | 'drink'

function WildAnimal({ w }: { w: Wild }) {
  const { cfg } = w
  const url = ANIMAL_URLS[cfg.file]
  const { scene, animations } = useGLTF(url, false, false, extendLoader)
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const scene3 = useThree((s) => s.scene)
  const root = useRef<THREE.Group>(null)

  const rig = useMemo(() => {
    const model = cloneSkinned(scene) as THREE.Object3D
    model.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true
      m.frustumCulled = false
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.userData.rfNoLift = true
    })
    const holder = new THREE.Group()
    holder.add(model)
    const { head, neck } = headBones(model)
    const fit = fitModel(`${url}|${cfg.size}|${cfg.sizeBy}`, model, holder, animations, cfg.size, cfg.sizeBy, head ?? neck)
    const mixer = new THREE.AnimationMixer(model)
    const motion = new Motion(mixer, animations, cfg.file, fit.heightM, { walk: cfg.walk, run: cfg.run }, fit.freeze)
    const len = cfg.sizeBy === 'length' ? cfg.size : cfg.size * 1.02
    return { holder, mixer, motion, len }
  }, [scene, animations, cfg, url])

  // Shaders ready before it's shown (no hitch when it walks out of the trees)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    let off = false
    void warmObject(gl, rig.holder, camera, scene3).then(() => { if (!off) setShown(true) })
    return () => { off = true; animalBodies.delete(w.id) }
  }, [gl, rig, camera, scene3, w.id])

  const st = useMemo(() => {
    const rng = seededRNG(w.seed)
    return {
      rng, x: w.x, z: w.z, yaw: rng() * Math.PI * 2, tx: w.x, tz: w.z,
      mode: (w.drink ? 'toWater' : 'graze') as Mode, wait: 2 + rng() * 6, t: 0, from: { x: 0, z: 0 },
      v: 0, spd: 0, turn: 0, prevYaw: 0, px: w.x, pz: w.z, lod: 0,
      rest: 0 as 0 | 1 | 2 | 3, restKind: 'lie' as 'lie' | 'sit', rear: 0 as 0 | 1 | 2 | 3,
      // Getting unstuck: the closest it has come to its target, and for how long it hasn't got closer
      bestD: Infinity, stuckT: 0, lastTx: NaN, lastTz: NaN,
      gy: NaN, gp: 0,
    }
  }, [w])
  const _deep = useMemo(() => [] as { x: number; z: number; r: number }[], [])

  useFrame((_, rawDt) => {
    const g = root.current
    if (!g) return
    const dt = Math.min(rawDt, 0.05)
    const M = rig.motion
    const pd = Math.hypot(playerPos.x - st.x, playerPos.z - st.z)
    w.x = st.x; w.z = st.z
    const night = daylight.fireflies > 0.5
    const big = cfg.file === 'bear' || cfg.file === 'moose'
    const notice = cfg.shyness * 3 + 6           // starts watching you
    const bolt = cfg.file === 'bear' ? 7 : cfg.shyness * 1.8 + 3
    let intent: Intent = 'idle'
    let want = 0                                // speed it wants
    let turnTo: number | null = null
    let stealth = false
    // ── The Challava is coming: everything runs for it ──
    const fear = nightEv.omen > 0.2 || nightEv.active
    if (fear && st.mode !== 'flee' && !st.rear) { st.rest = 0; st.mode = 'flee'; st.t = 0; fleeFrom(45) }
    // ── Get up first if it's lying or sitting and something's happening ──
    const startled = pd < bolt
    if (st.rest) {
      const rise = st.mode !== 'rest' || startled || pd < notice * 0.7
      const [down, loop, up] = st.restKind === 'lie' ? ['lieDown', 'lying', 'getUp'] as const : ['sitDown', 'sitting', 'sitUp'] as const
      if (st.rest === 1) { intent = down; if (M.finished(down)) st.rest = rise ? 3 : 2 }
      else if (st.rest === 2) { intent = loop; if (rise) st.rest = 3 }
      else { intent = up; if (M.finished(up)) { st.rest = 0; if (st.mode === 'rest') { st.mode = 'idle'; st.wait = 2 } } }
      if (st.mode === 'rest') { st.wait -= dt; if (st.wait <= 0) st.mode = 'idle' }
      if (startled && st.mode !== 'flee') st.mode = 'alert'
    } else if (st.rear) {
      // ── Up on its hind legs, looking at you ──
      if (st.rear === 1) { intent = 'rearUp'; if (M.finished('rearUp')) st.rear = 2 }
      else if (st.rear === 2) { intent = 'rearing'; st.t += dt; if (st.t > 3.5 || startled) st.rear = 3 }
      else { intent = 'rearDown'; if (M.finished('rearDown')) { st.rear = 0; st.mode = 'flee'; st.t = 0; fleeFrom() } }
      turnTo = Math.atan2(playerPos.x - st.x, playerPos.z - st.z)
    } else {
      // ── What it's doing ──
      if (startled && st.mode !== 'flee') { st.mode = 'flee'; st.t = 0; fleeFrom() }
      else if (pd < notice && st.mode !== 'flee' && st.mode !== 'alert') {
        // Freezes and stares at you…
        st.mode = 'alert'; st.t = 0
        if (M.canRear && st.rng() < 0.75) { st.rear = 1; st.t = 0 }
      }
      switch (st.mode) {
        case 'alert': {
          st.t += dt
          turnTo = Math.atan2(playerPos.x - st.x, playerPos.z - st.z)
          intent = 'idle'
          // …then, if you keep coming, it leaves (big ones just walk off)
          if (st.t > 2.5 + st.rng() * 2) {
            if (pd < notice * 0.85) { st.mode = big ? 'walk' : 'flee'; st.t = 0; fleeFrom(big ? 18 : 30) }
            else if (pd > notice * 1.2) { st.mode = 'graze'; st.wait = 3 + st.rng() * 5 }
          }
          break
        }
        case 'flee': {
          st.t += dt
          const left = Math.hypot(st.tx - st.x, st.tz - st.z)
          // Bolts, then eases down through a trot to a walk as it gets clear
          want = left > 14 ? M.pace('sprint') : left > 6 ? M.pace('run') : M.pace('trot')
          if (cfg.file === 'bear') want = Math.min(want, M.pace('trot'))
          intent = 'run'
          if (left < 1.5 || st.t > 9) {
            // Still close to you: keeps going, instead of stopping and bolting again (that looked like a run cycle repeating)
            if (fear) { st.t = 0; fleeFrom(45) }
            else if (pd < bolt * 1.7) { st.t = 0; fleeFrom(36) }
            else { st.mode = 'alert'; st.t = 0 }
          }
          break
        }
        case 'toWater': {
          // Down to the water's edge, at an easy walk
          if (st.t === 0) { const s = shoreSpot(st.rng, st.x, st.z); if (s) { st.tx = s.x; st.tz = s.z } else { st.mode = 'graze'; break } }
          st.t += dt
          want = M.pace('walk')
          intent = 'walk'
          if (Math.hypot(st.tx - st.x, st.tz - st.z) < 0.7 || st.t > 60) { st.mode = 'drink'; st.wait = 14 + st.rng() * 16; st.t = 0 }
          break
        }
        case 'drink': {
          // Head down to the water, lifting it now and then to look round
          turnTo = Math.atan2(POND_CENTRE.x - st.x, POND_CENTRE.z - st.z)
          st.t += dt
          intent = Math.sin(st.t * 0.5 + st.wait) > -0.6 ? 'eat' : 'idle'
          st.wait -= dt
          if (st.wait <= 0) {
            // Done: back off into the trees
            w.drink = false
            const a = Math.atan2(st.x - POND_CENTRE.x, st.z - POND_CENTRE.z) + (st.rng() - 0.5) * 0.8
            st.tx = st.x + Math.sin(a) * 34; st.tz = st.z + Math.cos(a) * 34
            st.mode = 'walk'; st.t = 0
          }
          break
        }
        case 'walk': {
          const left = Math.hypot(st.tx - st.x, st.tz - st.z)
          want = M.pace(cfg.file === 'pheasant' ? 'slow' : 'walk')
          stealth = cfg.file === 'wolf' && night
          intent = 'walk'
          if (left < 0.6) {
            const r = st.rng()
            st.mode = r < 0.5 ? 'graze' : r < 0.75 ? 'idle' : (M.canLie || M.canSit) && r < 0.92 ? 'rest' : cfg.file === 'wolf' && night && M.has('howl') ? 'howl' : 'idle'
            st.wait = st.mode === 'rest' ? 20 + st.rng() * 25 : st.mode === 'howl' ? M.duration('howl') : 4 + st.rng() * 8
            if (st.mode === 'rest') { st.restKind = M.canLie && (!M.canSit || st.rng() < 0.6) ? 'lie' : 'sit'; st.rest = 1 }
          }
          break
        }
        case 'howl': intent = 'howl'; st.wait -= dt; if (st.wait <= 0) { st.mode = 'idle'; st.wait = 3 } break
        case 'graze':
        case 'idle':
        default: {
          intent = st.mode === 'graze' ? 'eat' : 'idle'
          st.wait -= dt
          if (st.wait <= 0) {
            // Ambles off a little way, round the trees
            for (let k = 0; k < 6; k++) {
              const a = st.yaw + (st.rng() - 0.5) * 2.6, r = 5 + st.rng() * 12
              const tx = st.x + Math.sin(a) * r, tz = st.z + Math.cos(a) * r
              if (inPlaceClearing(tx, tz, 2) || Math.hypot(tx - WORLD_CENTER.x, tz - WORLD_CENTER.z) < INNER_R) continue
              st.tx = tx; st.tz = tz; break
            }
            st.mode = 'walk'
          }
        }
      }
    }
    function fleeFrom(dist = 30) {
      const a = Math.atan2(st.x - playerPos.x, st.z - playerPos.z) + (st.rng() - 0.5) * 0.7
      st.tx = st.x + Math.sin(a) * dist; st.tz = st.z + Math.cos(a) * dist
      // Never toward the clearing or into a place
      if (Math.hypot(st.tx - WORLD_CENTER.x, st.tz - WORLD_CENTER.z) < INNER_R + 4) { st.tx = st.x + (st.x - WORLD_CENTER.x) * 0.3; st.tz = st.z + (st.z - WORLD_CENTER.z) * 0.3 }
    }

    // ── Move: speed builds and eases like an animal's ──
    const moving = st.mode === 'walk' || st.mode === 'flee' || st.mode === 'toWater'
    if (moving && !st.rest && !st.rear) {
      const d = Math.hypot(st.tx - st.x, st.tz - st.z)
      const ACC = want > M.pace('walk') * 1.6 ? 10 : 2.4, DEC = 4.5
      const target = Math.min(want, Math.sqrt(2 * DEC * Math.max(0, d - 0.1)) + 0.15, M.topSpeed || want)
      st.v += Math.max(-DEC * dt, Math.min(ACC * dt, target - st.v))
      const head = Math.atan2(st.tx - st.x, st.tz - st.z)
      // A big change of direction is a quick pivot almost on the spot, then
      // straight off; small corrections are gentle (and gentler at speed)
      const dyaw = wrap(head - st.yaw)
      const facing = Math.max(0, Math.cos(dyaw)), f = facing * facing
      st.yaw += dyaw * Math.min(1, dt * ((st.mode === 'flee' ? 4 : 2.2) / (1 + st.v * 0.12) + (1 - f) * 7))
      st.v = Math.min(st.v, Math.max(0.15, want * (0.15 + 0.85 * f)))
      let nx = st.x + Math.sin(st.yaw) * st.v * dt * Math.max(0.06, f)
      let nz = st.z + Math.cos(st.yaw) * st.v * dt * Math.max(0.06, f)
      for (const c of deepColliders(nx, nz, _deep)) {
        const ox = nx - c.x, oz = nz - c.z, od = Math.hypot(ox, oz), min = c.r + rig.len * 0.25
        if (od < min && od > 1e-4) { nx = c.x + (ox / od) * min; nz = c.z + (oz / od) * min }
      }
      // (Never into the water or the rocks)
      const pp = pondPushOut(nx, nz, rig.len * 0.3)
      nx = pp.x; nz = pp.z
      // Only drinkers (and those just leaving the water) go into a place's clearing
      // (An animal already inside one, walking or fleeing, is free to leave it)
      const inside = inPlaceClearing(st.x, st.z, 1)
      if (inPlaceClearing(nx, nz, 1) && st.mode !== 'toWater' && !((st.mode === 'walk' || st.mode === 'flee') && inside)) {
        // Turned back at the edge: heads off along it, away from you, rather than turning round
        // to face you (which made it spin on the spot)
        const pl = inPlaceClearing(nx, nz, 1)
        const outA = pl ? Math.atan2(st.x - pl.x, st.z - pl.z) : st.yaw + Math.PI
        const awayA = Math.atan2(st.x - playerPos.x, st.z - playerPos.z)
        const sx = Math.sin(outA) + Math.sin(awayA) * 0.6, sz = Math.cos(outA) + Math.cos(awayA) * 0.6
        const sl = Math.hypot(sx, sz) || 1
        st.tx = st.x + (sx / sl) * 14; st.tz = st.z + (sz / sl) * 14
      }
      else { st.x = nx; st.z = nz }
      // ── Stuck? (a rock, the water's edge, a trunk) No closer for 3 s: it gives up
      // on that spot and heads off the other way, out of whatever clearing it's in
      if (!(Math.abs(st.tx - st.lastTx) < 0.5 && Math.abs(st.tz - st.lastTz) < 0.5)) { st.lastTx = st.tx; st.lastTz = st.tz; st.bestD = d; st.stuckT = 0 }
      else if (d < st.bestD - 0.25) { st.bestD = d; st.stuckT = 0 }
      else if ((st.stuckT += dt) > 3) {
        st.stuckT = 0
        const place = inPlaceClearing(st.x, st.z, 6)
        // Away from the pond (or whatever place it's in), else back the way it came, with a twist
        const a = place ? Math.atan2(st.x - place.x, st.z - place.z) + (st.rng() - 0.5) * 0.8 : st.yaw + Math.PI + (st.rng() - 0.5) * 1.6
        const r = place ? place.clear + 12 : 8 + st.rng() * 8
        const ox = place ? place.x : st.x, oz = place ? place.z : st.z
        st.tx = ox + Math.sin(a) * r; st.tz = oz + Math.cos(a) * r
        if (st.mode === 'toWater') { st.mode = 'walk'; w.drink = false }
        st.lastTx = st.tx; st.lastTz = st.tz; st.bestD = Infinity
      }
    } else {
      st.v = Math.max(0, st.v - 6 * dt)
      if (turnTo !== null && !st.rest) st.yaw += wrap(turnTo - st.yaw) * Math.min(1, dt * 1.6)
    }

    // ── Look ──
    g.visible = shown
    // Standing on a slope (the pond's banks), its body follows the ground: the
    // height under its front and back legs, never its middle alone
    const hl = rig.len * 0.38, fx = Math.sin(st.yaw) * hl, fz = Math.cos(st.yaw) * hl
    const hF = terrainHeight(st.x + fx, st.z + fz), hB = terrainHeight(st.x - fx, st.z - fz), hM = terrainHeight(st.x, st.z)
    // (Eased, so a bumpy bank can't make the body shake)
    const gyWant = Math.max(hM, (hF + hB) / 2)
    const pitchWant = Math.max(-0.45, Math.min(0.45, Math.atan2(hB - hF, hl * 2)))
    const ease = 1 - Math.exp(-12 * dt)
    if (Number.isNaN(st.gy)) { st.gy = gyWant; st.gp = pitchWant }
    else { st.gy += (gyWant - st.gy) * ease; st.gp += (pitchWant - st.gp) * ease }
    g.position.set(st.x, st.gy, st.z)
    const pitch = st.gp
    animalBodies.set(w.id, { x: st.x, z: st.z, fx: Math.sin(st.yaw), fz: Math.cos(st.yaw), halfLen: rig.len * 0.42, halfW: Math.max(0.1, rig.len * 0.14) })
    // Measured speed and turning drive the legs
    const moved = Math.hypot(st.x - st.px, st.z - st.pz)
    st.px = st.x; st.pz = st.z
    st.spd += (Math.min(moved / Math.max(dt, 1e-4), 25) - st.spd) * (1 - Math.exp(-9 * dt))
    st.turn += (Math.max(-6, Math.min(6, wrap(st.yaw - st.prevYaw) / Math.max(dt, 1e-4))) - st.turn) * (1 - Math.exp(-7 * dt))
    st.prevYaw = st.yaw
    const lean = Math.max(-0.05, Math.min(0.05, st.turn * st.spd * 0.007))
    g.rotation.order = 'YXZ'
    g.rotation.set(pitch, st.yaw, -lean)
    if (pd > 90) return
    M.update(dt, intent, st.spd, st.turn, st.mode === 'alert' ? 0.6 : 1, stealth)
    st.lod += dt
    if (pd < NEAR_ANIM || st.lod >= 0.066) { rig.mixer.update(st.lod); st.lod = 0 }
  })

  return <group ref={root} visible={false}><primitive object={rig.holder} /></group>
}
