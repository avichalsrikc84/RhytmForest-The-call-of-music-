import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { getThings, ready, markUsed, groundY, type Thing } from '../../world/forestThings'
import { useSurvival } from '../../world/survival'
import { useSongTrees } from '../../world/songTrees'
import { playerPos } from '../../world/shared'
import { isFree } from '../../world/mode'
import { isIndoors } from '../../world/night'
import { CAMPFIRE_XZ, terrainHeight } from '../../world/layout'
import { spatialSound } from './beastAudio'
import { playPickup } from './footsteps'
import { loadRig, warmRig } from './Critters'
import { makeRig, animate, newPose, type RigInst, type Pose } from './critterRig'

/**
 * The wells and the bee hives, as real models (CC0, mint.gg), with their own animations:
 *
 *  Well: press E and the bucket runs down the rope into the dark shaft, a splash,
 *        and it's hauled back up, full, while the rope creaks. You drink after.
 *  Hive: press E and the lid is lifted off. You take a comb of honey, and the bees
 *        pour out of the hive and chase you: they circle your head and sting, until you
 *        outrun them, get to the fire's smoke, or go indoors.
 *        (Near a hive you see a few bees working round its door.)
 *
 * Both models are cut into parts (well: body and bucket; hive: body and lid).
 */
const P = (n: string) => `/models/props/${n}.glb`
const WELL_S = 1.2                // the model's own size is ~1.9 tall: this makes the well 2.3 m
const HIVE_S = 0.62
const BEE_SIZE = 0.075
const BEE_URL = P('bee')
const MAX_BEES = 16

// Model-space heights (the well's origin is the middle of its 1.9 m height)
const WELL_BASE = -0.95
const WINDLASS_Y = -0.1
const BUCKET_TOP = -0.235
const WATER_Y = -0.82
const DROP = -0.36               // how far below rest the bucket goes
const HIVE_BASE = -0.95

/** What the interaction code calls (set while this is mounted). */
export const propsAct: { well: ((t: Thing) => boolean) | null; hive: ((t: Thing) => boolean) | null } = { well: null, hive: null }
/** Is a well working (so a second press waits)? */
const busy = new Set<number>()

const say = (t: string) => useSongTrees.getState().showToast(t)
const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const easeInOut = (x: number) => { x = clamp01(x); return x * x * (3 - 2 * x) }

interface WellRig { t: Thing; root: THREE.Group; bucket: THREE.Group; rope: THREE.Mesh; water: THREE.Mesh; t0: number; dur: number; running: boolean; done: boolean; sounds: number }
interface HiveRig { t: Thing; root: THREE.Group; lid: THREE.Group; openT: number; lidK: number; honeyAt: number; pos: THREE.Vector3; door: THREE.Vector3 }

type BeeMode = 'off' | 'idle' | 'chase' | 'home'
interface Bee {
  rig: RigInst | null; pose: Pose
  mode: BeeMode; hive: number
  x: number; y: number; z: number; vx: number; vy: number; vz: number
  ph: number; orbit: number; r: number; hgt: number; seed: number
}

export default function Props() {
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const scene = useThree((s) => s.scene)
  const wellBody = useGLTF(P('well_body')).scene
  const wellBucket = useGLTF(P('well_bucket')).scene
  const hiveBody = useGLTF(P('hive_body')).scene
  const hiveLid = useGLTF(P('hive_lid')).scene
  const things = useMemo(() => getThings(), [])
  const wells = useMemo(() => things.filter((t) => t.type === 'well'), [things])
  const hives = useMemo(() => things.filter((t) => t.type === 'hive'), [things])
  const root = useMemo(() => new THREE.Group(), [])

  // ── Materials and shared bits ──
  const mats = useMemo(() => {
    const mk = (p: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(p); m.userData.rfNoLift = true; return m }
    return {
      rope: mk({ color: '#a8946a', roughness: 1 }),
      water: mk({ color: '#10222a', roughness: 0.05, metalness: 0.6 }),
    }
  }, [])
  const ropeGeo = useMemo(() => new THREE.CylinderGeometry(0.0065, 0.0065, 1, 6), [])
  const waterGeo = useMemo(() => new THREE.CircleGeometry(0.44, 20).rotateX(-Math.PI / 2), [])

  const state = useMemo(() => ({ wells: [] as WellRig[], hives: [] as HiveRig[], bees: [] as Bee[], stings: 0, chaseT: 0, chasing: false, stingCd: 0, buzzT: 0, loaded: false, clock: 0 }), [])

  // ── Build the wells and hives ──
  useEffect(() => {
    const setShadow = (o: THREE.Object3D, cast: boolean) => o.traverse((c) => {
      const m = c as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = cast; m.receiveShadow = true
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.userData.rfNoLift = true
    })
    for (const t of wells) {
      const g = new THREE.Group()
      g.position.set(t.x, groundY(t) - WELL_BASE * WELL_S, t.z)
      g.rotation.y = t.rot
      g.scale.setScalar(WELL_S)
      const body = wellBody.clone(true); setShadow(body, true); g.add(body)
      const bucket = new THREE.Group(); const b = wellBucket.clone(true); setShadow(b, true); bucket.add(b); g.add(bucket)
      const rope = new THREE.Mesh(ropeGeo, mats.rope); rope.castShadow = false; g.add(rope)
      const water = new THREE.Mesh(waterGeo, mats.water); water.position.y = WATER_Y; g.add(water)
      root.add(g)
      state.wells.push({ t, root: g, bucket, rope, water, t0: 0, dur: 0, running: false, done: false, sounds: 0 })
    }
    for (const t of hives) {
      const g = new THREE.Group()
      // Beside the trunk it was set against, facing out
      const ox = Math.sin(t.rot) * 0.62, oz = Math.cos(t.rot) * 0.62
      const x = t.x + ox, z = t.z + oz, gy = terrainHeight(x, z)
      g.position.set(x, gy - HIVE_BASE * HIVE_S, z)
      g.rotation.y = t.rot
      g.scale.setScalar(HIVE_S)
      const body = hiveBody.clone(true); setShadow(body, true)
      // Weathered: a little less bright than the new paint
      body.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { const mm = (m.material as THREE.MeshStandardMaterial).clone(); mm.color.multiplyScalar(0.82); mm.userData.rfNoLift = true; m.material = mm } })
      g.add(body)
      const lid = new THREE.Group(); const l = hiveLid.clone(true); setShadow(l, true)
      l.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { const mm = (m.material as THREE.MeshStandardMaterial).clone(); mm.color.multiplyScalar(0.82); mm.userData.rfNoLift = true; m.material = mm } })
      lid.add(l); g.add(lid)
      root.add(g)
      const pos = new THREE.Vector3(x, gy + 0.6, z)
      // The entrance slot, on the front, low down
      const door = new THREE.Vector3(x + Math.sin(t.rot) * 0.45, gy + 0.42, z + Math.cos(t.rot) * 0.45)
      state.hives.push({ t, root: g, lid, openT: -1, lidK: 0, honeyAt: 0, pos, door })
    }
    return () => { root.clear() }
  }, [wells, hives, wellBody, wellBucket, hiveBody, hiveLid, root, ropeGeo, waterGeo, mats, state])

  // ── The bees ──
  useEffect(() => {
    let off = false
    for (let i = 0; i < MAX_BEES; i++) {
      const b: Bee = { rig: null, pose: newPose(), mode: 'off', hive: 0, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, ph: Math.random() * 6.28, orbit: Math.random() * 6.28, r: 0.5 + Math.random() * 0.9, hgt: 1.2 + Math.random() * 0.8, seed: Math.random() * 100 }
      state.bees.push(b)
    }
    void loadRig('honey-bee', BEE_SIZE, BEE_URL).then(async (def) => {
      if (off) return
      for (const b of state.bees) {
        const rig = makeRig(def)
        rig.group.visible = false
        root.add(rig.group)
        b.rig = rig
      }
      await warmRig('honey-bee', gl, state.bees[0].rig!.group, camera, scene)
      state.loaded = true
    })
    return () => { off = true; for (const b of state.bees) { if (b.rig) root.remove(b.rig.group); b.rig = null } state.bees.length = 0; state.loaded = false }
  }, [gl, camera, scene, root, state])

  // ── Interactions ──
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfProps = { state, wells, hives, propsAct }
    propsAct.well = (t: Thing) => {
      const w = state.wells.find((x) => x.t.id === t.id)
      if (!w || w.running || busy.has(t.id)) return !!w
      w.running = true; w.done = false; w.t0 = state.clock; w.dur = 7.2; w.sounds = 0
      busy.add(t.id)
      return true
    }
    propsAct.hive = (t: Thing) => {
      const h = state.hives.find((x) => x.t.id === t.id)
      if (!h) return false
      h.openT = state.clock; h.honeyAt = 0
      busy.add(t.id + 100000)
      spatialSound('creak', h.pos.x, h.pos.y + 0.4, h.pos.z, { gain: 0.5, rate: 0.9 })
      // Bees wake as the lid lifts
      for (const b of state.bees) if (b.mode === 'idle' && b.hive === state.hives.indexOf(h)) b.orbit += 0
      return true
    }
    return () => { propsAct.well = null; propsAct.hive = null }
  }, [state])

  const beeAt = (i: number) => state.bees[i]

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    // (Animations run on the game's own clock, which is the real time at the normal frame rate)
    state.clock += dt
    const now = state.clock
    const px = playerPos.x, pz = playerPos.z

    // ── Wells ──
    for (const w of state.wells) {
      const t = w.t
      const d = Math.hypot(t.x - px, t.z - pz)
      w.root.visible = d < 90
      if (!w.root.visible) continue
      let Δ = 0                          // how far the bucket is from rest (model units)
      let swing = 0
      if (w.running) {
        const e = now - w.t0
        // 0 – 2.4 s: down. 2.4 – 3.2: it hits the water. 3.2 – 5.8: up. 5.8 – 7.2: hangs, you drink. Then it settles.
        if (e < 2.4) { Δ = DROP * easeInOut(e / 2.4); if (w.sounds < 1) { w.sounds = 1; spatialSound('creak', t.x, groundY(t) + 1.2, t.z, { gain: 0.7, rate: 1.1 }) } }
        else if (e < 3.2) {
          Δ = DROP + 0.01 * Math.sin((e - 2.4) * 20)
          if (w.sounds < 2) { w.sounds = 2; spatialSound('splash', t.x, groundY(t) + 0.5, t.z, { gain: 0.9 }) }
          swing = 0.02
        } else if (e < 5.8) {
          Δ = DROP + (0.1 - DROP) * easeInOut((e - 3.2) / 2.6)
          if (w.sounds < 3) { w.sounds = 3; spatialSound('creak', t.x, groundY(t) + 1.2, t.z, { gain: 0.7, rate: 0.85 }) }
          swing = 0.05 * Math.sin((e - 3.2) * 4) * (1 - (e - 3.2) / 2.6)
        } else if (e < 7.2) {
          Δ = 0.1 + 0.005 * Math.sin((e - 5.8) * 3)
          if (w.sounds < 4) {
            w.sounds = 4
            const s = useSurvival.getState()
            s.change({ water: 45 }); s.setFlask(3)
            playPickup()
            say('You haul up the old bucket. The water is ice-cold and tastes of stone. You drink, and fill your flask.')
          }
          swing = 0.03 * Math.sin((e - 5.8) * 5) * Math.max(0, 1 - (e - 5.8) / 1.4)
        } else { w.running = false; busy.delete(t.id); Δ = 0 }
        // It settles back to rest after the drink
        if (e >= 6.4 && e < 7.2) Δ = 0.1 * (1 - easeInOut((e - 6.4) / 0.8))
      }
      const top = BUCKET_TOP + Δ
      w.bucket.position.set(Math.sin(now * 2.1) * swing, Δ, Math.cos(now * 1.7) * swing * 0.6)
      const len = Math.max(0.01, WINDLASS_Y - top)
      w.rope.scale.set(1, len, 1)
      w.rope.position.set(w.bucket.position.x * 0.5, (WINDLASS_Y + top) / 2, w.bucket.position.z * 0.5)
      // The water ripples while the bucket is in it
      w.water.scale.setScalar(1 + 0.02 * Math.sin(now * 9) * (w.running && Δ < DROP + 0.05 ? 1 : 0))
    }

    // ── Hives: the lid ──
    for (let i = 0; i < state.hives.length; i++) {
      const h = state.hives[i]
      const d = Math.hypot(h.pos.x - px, h.pos.z - pz)
      h.root.visible = d < 90
      if (!h.root.visible) continue
      let k = 0                           // 0 closed, 1 lifted off
      if (h.openT >= 0) {
        const e = now - h.openT
        // 0 – 0.9 lifts and slides off; honey taken at 1.5 s; 5 s later it goes back on
        k = e < 0.9 ? easeInOut(e / 0.9) : e < 5.5 ? 1 : 1 - easeInOut((e - 5.5) / 0.9)
        if (e > 1.5 && h.honeyAt === 0) {
          h.honeyAt = now
          markUsed(h.t)
          useSurvival.getState().change({ food: 24, health: 5 })
          playPickup()
          startChase(i)
        }
        if (e > 6.4) { h.openT = -1; busy.delete(h.t.id + 100000); k = 0 }
      }
      h.lidK = k
      h.lid.position.set(0.55 * k, 0.5 * k, -0.2 * k)
      h.lid.rotation.set(0, 0, -0.4 * k)
    }

    // ── Bees ──
    if (!state.loaded) return
    // Which hives have bees working round them: the nearest few within sight
    const nearHives: number[] = []
    for (let i = 0; i < state.hives.length; i++) {
      const h = state.hives[i]
      if (ready(h.t) && Math.hypot(h.pos.x - px, h.pos.z - pz) < 14) nearHives.push(i)
    }
    // Idle bees: 4 on each of the two nearest ready hives
    const want = new Map<number, number>()
    nearHives.sort((a, b) => Math.hypot(state.hives[a].pos.x - px, state.hives[a].pos.z - pz) - Math.hypot(state.hives[b].pos.x - px, state.hives[b].pos.z - pz))
    for (const i of nearHives.slice(0, 2)) want.set(i, 4)
    const have = new Map<number, number>()
    for (const b of state.bees) if (b.mode === 'idle') have.set(b.hive, (have.get(b.hive) ?? 0) + 1)
    for (const b of state.bees) {
      if (b.mode === 'idle' && !want.has(b.hive)) { b.mode = 'off' }
    }
    for (const [hv, n] of want) {
      let c = have.get(hv) ?? 0
      for (const b of state.bees) {
        if (c >= n) break
        if (b.mode !== 'off') continue
        const h = state.hives[hv]
        b.mode = 'idle'; b.hive = hv; c++
        b.x = h.door.x; b.y = h.door.y; b.z = h.door.z; b.vx = b.vy = b.vz = 0
      }
    }
    // The chase
    const C = state
    if (C.chasing) {
      C.chaseT += dt
      const smoke = Math.hypot(px - CAMPFIRE_XZ.x, pz - CAMPFIRE_XZ.z) < 4.5 || isIndoors(px, pz)
      if (C.chaseT > 26 || C.stings >= 6 || smoke) {
        C.chasing = false
        for (const b of state.bees) if (b.mode === 'chase') b.mode = 'home'
        if (smoke) say('The smoke drives the bees off. They drift back to their hive.')
        else if (C.stings >= 6) say('The bees have had enough of you. They head home.')
        else say('You\'ve outrun the bees.')
      }
    }
    C.stingCd -= dt
    C.buzzT -= dt
    const head = _head.set(px, playerPos.y + 1.55, pz)
    let nearest: Bee | null = null, nd = 1e9
    for (const b of state.bees) {
      if (!b.rig) continue
      const g = b.rig.group
      if (b.mode === 'off') { g.visible = false; continue }
      g.visible = true
      b.ph += dt * 9
      const h = state.hives[b.hive]
      let tx: number, ty: number, tz: number, sp: number
      if (b.mode === 'idle') {
        // A slow figure-eight round the door
        const a = now * (0.7 + (b.seed % 0.5)) + b.seed
        tx = h.door.x + Math.sin(a) * 0.55 + Math.sin(a * 2.1) * 0.15; tz = h.door.z + Math.cos(a * 0.8) * 0.5
        ty = h.door.y + 0.1 + Math.sin(a * 1.7) * 0.28; sp = 1.4
        if (h.openT >= 0) { ty += 0.3; sp = 2.6 }
      } else if (b.mode === 'chase') {
        // Round your head, closer when they're set on stinging
        b.orbit += dt * (2.2 + (b.seed % 1.6))
        tx = head.x + Math.sin(b.orbit) * b.r * 0.55; tz = head.z + Math.cos(b.orbit) * b.r * 0.55
        ty = head.y - 0.25 + Math.sin(b.orbit * 1.3 + b.seed) * 0.35
        sp = 6.4 + (b.seed % 1.2)
      } else {
        // Back to the hive's door, then they settle in as its idle bees (or off, if you're far)
        tx = h.door.x; ty = h.door.y; tz = h.door.z; sp = 4.4
        if (Math.hypot(b.x - tx, b.z - tz) < 0.5 && Math.abs(b.y - ty) < 0.5) b.mode = 'off'
      }
      // Steers toward its target, jittering like a bee does
      const dx = tx - b.x, dy = ty - b.y, dz = tz - b.z, dist = Math.hypot(dx, dy, dz) || 1
      const jx = Math.sin(b.ph * 0.9 + b.seed) * 1.4, jy = Math.sin(b.ph * 1.3 + b.seed * 2) * 1.1, jz = Math.cos(b.ph * 0.8 + b.seed * 3) * 1.4
      const want = Math.min(sp, dist * 3)
      b.vx += ((dx / dist) * want + jx - b.vx) * Math.min(1, dt * 5)
      b.vy += ((dy / dist) * want + jy - b.vy) * Math.min(1, dt * 5)
      b.vz += ((dz / dist) * want + jz - b.vz) * Math.min(1, dt * 5)
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt
      const gy = terrainHeight(b.x, b.z) + 0.25
      if (b.y < gy) { b.y = gy; b.vy = Math.abs(b.vy) * 0.3 }
      // Faces where it's going, tilts forward
      const yaw = Math.atan2(b.vx, b.vz), sp2 = Math.hypot(b.vx, b.vz)
      g.position.set(b.x, b.y, b.z)
      g.rotation.set(Math.min(0.5, sp2 * 0.08), yaw, Math.sin(b.ph * 0.5) * 0.15, 'YXZ')
      const Pz = b.pose
      Pz.t = now; Pz.seed = b.seed
      animate(b.rig, Pz)
      if (b.mode === 'chase') {
        const hd = Math.hypot(b.x - head.x, b.y - head.y, b.z - head.z)
        if (hd < nd) { nd = hd; nearest = b }
        // A sting
        if (hd < 0.5 && C.stingCd <= 0 && C.stings < 6) {
          C.stingCd = 0.9 + Math.random() * 0.5; C.stings++
          if (!isFree()) { useSurvival.getState().hurt(2, 'stung by bees') }
          spatialSound('sting', b.x, b.y, b.z, { gain: 0.5, flat: true })
          say(C.stings === 1 ? 'Ow! A bee stings you. Run, or get to the fire\'s smoke!' : 'Another sting!')
        }
      }
    }
    // The hum, from the nearest bee
    if (C.chasing && nearest && C.buzzT <= 0) { C.buzzT = 0.7; spatialSound('buzz' as 'creak', nearest.x, nearest.y, nearest.z, { gain: 0.8 }) }
    void beeAt
  })

  function startChase(hv: number) {
    const C = state, h = state.hives[hv]
    // Smoke from the fire calms them (and so does being indoors)
    if (Math.hypot(playerPos.x - CAMPFIRE_XZ.x, playerPos.z - CAMPFIRE_XZ.z) < 4.5) {
      say('You ease a comb of honey out of the hive. The fire\'s smoke keeps the bees calm. (+food)')
      return
    }
    C.chasing = true; C.chaseT = 0; C.stings = 0; C.stingCd = 0.6
    let n = 0
    for (const b of state.bees) {
      if (n >= 12) break
      if (b.mode === 'chase') continue
      b.mode = 'chase'; b.hive = hv
      if (b.x === 0 && b.z === 0 || b.y < -40) { b.x = h.door.x; b.y = h.door.y; b.z = h.door.z }
      b.vx = (Math.random() - 0.5) * 3; b.vy = 1 + Math.random() * 2; b.vz = (Math.random() - 0.5) * 3
      n++
    }
    spatialSound('buzz' as 'creak', h.door.x, h.door.y, h.door.z, { gain: 1.2 })
    say('You take a comb of honey, and the bees pour out of the hive after you! Run! (+food)')
  }

  return <primitive object={root} />
}
const _head = new THREE.Vector3()

for (const n of ['well_body', 'well_bucket', 'hive_body', 'hive_lid']) useGLTF.preload(P(n))
