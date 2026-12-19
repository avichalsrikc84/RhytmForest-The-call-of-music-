import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { getThings, ready, groundY, nestBird, nestScale, type Thing } from '../../world/forestThings'
import { NEST_OUT, NEST_UP } from './forestThingsLook'
import { playerPos } from '../../world/shared'
import { daylight } from '../../world/timeOfDay'
import { loadRig, warmRig } from './Critters'
import { makeRig, animate, newPose, type RigInst, type Pose } from './critterRig'

/**
 * The songbirds (robin, blue jay, cardinal, magpie) live in their nests, high in the
 * trees: each nest has one bird sitting in it by day. It breathes, glances about,
 * watches you when you come near, tidies its nest and chirps with its head up. At night the
 * nest is empty (just the eggs), and a nest you've peeked into is empty for a while:
 * the bird has flown off.
 *
 * Only the few nests near you have a bird built at any moment.
 */
const SLOTS = 4
interface NSlot {
  group: THREE.Group
  fit: THREE.Group | null
  rig: RigInst | null
  nest: Thing | null
  token: number
  ready: boolean
  pose: Pose
  seed: number
  headYaw: number
  alertK: number
  x: number; y: number; z: number; yaw: number
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export default function NestBirds() {
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const scene = useThree((s) => s.scene)
  const root = useMemo(() => new THREE.Group(), [])
  const nests = useMemo(() => getThings().filter((t) => t.type === 'nest'), [])
  const slots = useMemo<NSlot[]>(() => Array.from({ length: SLOTS }, () => ({
    group: new THREE.Group(), fit: null, rig: null, nest: null, token: 0, ready: false, pose: newPose(), seed: Math.random() * 100,
    headYaw: 0, alertK: 0, x: 0, y: 0, z: 0, yaw: 0,
  })), [])
  const st = useMemo(() => ({ next: 0 }), [])

  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfNests = { slots, nests }
    for (const s of slots) { s.group.visible = false; root.add(s.group) }
    return () => { for (const s of slots) root.remove(s.group) }
  }, [root, slots])

  const where = (t: Thing) => {
    const ns = nestScale(t)
    return {
      x: t.x + Math.sin(t.rot) * NEST_OUT * ns,
      y: groundY(t) + t.h + (NEST_UP + 0.02) * ns,
      z: t.z + Math.cos(t.rot) * NEST_OUT * ns,
    }
  }

  function release(s: NSlot) {
    s.token++
    s.ready = false
    s.nest = null
    s.group.visible = false
    if (s.fit) { s.group.remove(s.fit); s.fit = null }
    s.rig = null
  }

  function fill(s: NSlot, t: Thing) {
    const b = nestBird(t)
    s.nest = t
    s.ready = false
    const token = ++s.token
    const w = where(t)
    s.x = w.x; s.y = w.y; s.z = w.z; s.yaw = t.rot
    s.pose = newPose(); s.pose.phase = Math.random()
    s.headYaw = 0; s.alertK = 0
    void loadRig(b.file, b.size).then(async (def) => {
      if (token !== s.token) return
      const rig = makeRig(def)
      s.group.add(rig.group)
      s.fit = rig.group
      s.rig = rig
      await warmRig(b.file, gl, rig.group, camera, scene)
      if (token !== s.token) { s.group.remove(rig.group); return }
      s.ready = true
    })
  }

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const day = daylight.fireflies < 0.45
    const px = playerPos.x, pz = playerPos.z
    const t = performance.now() / 1000

    // Which nests near you have a bird (a few times a second)
    if (t > st.next) {
      st.next = t + 0.6
      for (const s of slots) {
        if (!s.nest) continue
        const d = Math.hypot(s.nest.x - px, s.nest.z - pz)
        if (!day || d > 60 || !ready(s.nest)) release(s)
      }
      if (day) {
        const taken = new Set(slots.map((s) => s.nest?.id))
        const free = slots.find((s) => !s.nest)
        if (free) {
          let best: Thing | null = null, bd = 42
          for (const n of nests) {
            if (taken.has(n.id) || !ready(n)) continue
            const d = Math.hypot(n.x - px, n.z - pz)
            if (d < bd) { bd = d; best = n }
          }
          if (best) fill(free, best)
        }
      }
    }

    for (const s of slots) {
      if (!s.nest || !s.ready || !s.rig) { s.group.visible = false; continue }
      s.group.visible = true
      const P = s.pose
      P.t = t; P.seed = s.seed
      P.move = 0; P.hopK = -1; P.crouch = 0
      const dx = px - s.x, dz = pz - s.z, pd = Math.hypot(dx, dz)
      // Sits facing out of the nest; turns its head to watch you when you come near
      const near = pd < 14
      s.alertK += ((near ? 1 : 0) - s.alertK) * Math.min(1, dt * 4)
      const look = Math.max(-0.95, Math.min(0.95, wrap(Math.atan2(dx, dz) - s.yaw)))
      const glance = Math.sin(t * 0.5 + s.seed) * 0.5 * Math.max(0, Math.sin(t * 0.2 + s.seed * 2))
      const want = s.alertK > 0.3 ? look : glance
      s.headYaw += (want - s.headYaw) * Math.min(1, dt * 4)
      P.headYaw = s.headYaw
      P.alert = s.alertK * 0.5
      // Now and then it pecks about, tidying the twigs; now and then it lifts its head to sing
      P.forage = Math.pow(Math.max(0, Math.sin(t * 0.37 + s.seed * 1.7)), 14)
      const sing = Math.pow(Math.max(0, Math.sin(t * 0.23 + s.seed * 0.6)), 20)
      P.headPitch = -0.28 * sing
      animate(s.rig, P)
      s.group.position.set(s.x, s.y, s.z)
      s.group.rotation.set(0, s.yaw, 0)
    }
  })

  return <primitive object={root} />
}
