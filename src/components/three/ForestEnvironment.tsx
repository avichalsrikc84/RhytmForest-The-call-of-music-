import React, { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useForestStore } from '../../store/useForestStore'
import { seededRNG } from '../../utils/rng'
import { getTreeLayout, terrainHeight, CAMPFIRE_XZ, inCabinPlot, SEAT_XZ, MYSTIC_TREE_XZ, addAnimalObstacles, logObstacle, type Collider } from '../../world/layout'
import Cabin from './Cabin'
import Tree from './Tree'
import Ground from './Ground'
import MistLayer from './MistLayer'
import Campfire from './Campfire'
import { RockCluster } from './Rock'
import { MushroomRing, MushroomClump, type MushroomKind } from './Mushroom'
import { FallenLog, fallenLogSize } from './FallenLog'
import { Fern } from './Fern'
import { Stump } from './Stump'
import MysticTree from './MysticTree'
import OuterForest from './OuterForest'
import OuterProps from './OuterProps'
import SeatLog from './SeatLog'

const onGround = (x: number, z: number): [number, number, number] => [x, terrainHeight(x, z), z]

let registered = false

export default function ForestEnvironment() {
  const groupRef = useRef<THREE.Group>(null)

  useFrame((state) => {
    if (!groupRef.current) return
    const energy = useForestStore.getState().energy
    const t = state.clock.elapsedTime
    groupRef.current.rotation.z = Math.sin(t * 0.25) * energy * 0.002
  })

  const treeData = useMemo(() => getTreeLayout(), [])

  // ── Prop placement ─────────────────────────────────────────────────────────
  const props = useMemo(() => {
    const rng = seededRNG(123)
    const avoid = (x: number, z: number) =>
      Math.sqrt(x * x + z * z) < 3.5 // keep campfire area clear

    const rockClusters: { cx: number; cz: number; seed: number }[] = []
    const mushRings: { cx: number; cz: number; seed: number }[] = []
    const logs: { x: number; z: number; rotY: number; sc: number; seed: number }[] = []
    const ferns: { x: number; z: number; sc: number; seed: number }[] = []
    const stumps: { x: number; z: number; sc: number; seed: number }[] = []

    for (let i = 0; i < 18; i++) {
      const cx = (rng() - 0.5) * 32
      const cz = (rng() - 0.5) * 24 - 2
      if (!avoid(cx, cz)) rockClusters.push({ cx, cz, seed: i + 1 })
    }
    // (The old mushroom clusters round the campfire are gone. Their random
    // numbers are still drawn, so every other prop keeps its old spot.)
    for (let i = 0; i < 8; i++) { rng(); rng() }
    for (let i = 0; i < 20; i++) {
      const x = (rng() - 0.5) * 30, z = (rng() - 0.5) * 24 - 2
      if (!avoid(x, z)) rng()
    }
    for (let i = 0; i < 10; i++) {
      const x = (rng() - 0.5) * 28
      const z = (rng() - 0.5) * 22 - 2
      if (avoid(x, z)) continue
      // Random numbers are drawn exactly as before, so ferns and stumps keep their spots.
      const rotY = rng() * Math.PI * 2, sc = 0.7 + rng() * 0.9
      // Only every third log is kept: fewer logs, less clutter
      if (i % 3 === 0) logs.push({ x, z, rotY, sc, seed: i + 300 })
    }
    for (let i = 0; i < 50; i++) {
      const x = (rng() - 0.5) * 36
      const z = (rng() - 0.5) * 28 - 2
      if (!avoid(x, z)) ferns.push({ x, z, sc: 0.6 + rng() * 1.0, seed: i + 400 })
    }
    for (let i = 0; i < 7; i++) {
      const x = (rng() - 0.5) * 24
      const z = (rng() - 0.5) * 20 - 2
      if (!avoid(x, z)) stumps.push({ x, z, sc: 0.6 + rng() * 0.8, seed: i + 500 })
    }

    // Clear the cabin's plot afterwards, so every other prop keeps its old spot
    const clear = <T extends { x?: number; z?: number; cx?: number; cz?: number }>(a: T[]) =>
      a.filter((p) => !inCabinPlot((p.x ?? p.cx)!, (p.z ?? p.cz)!, 0.4))

    // ── Mushrooms: out in the woods, in the shade at the foot of trees, rocks,
    // fallen logs and stumps, never near the campfire, the cabin or the seat ──
    const mr = seededRNG(777)
    const clumps: { x: number; z: number; kind: MushroomKind; n: number; seed: number }[] = []
    const okSpot = (x: number, z: number) =>
      Math.hypot(x - CAMPFIRE_XZ.x, z - CAMPFIRE_XZ.z) > 8 && Math.hypot(x - SEAT_XZ.x, z - SEAT_XZ.z) > 4 &&
      Math.hypot(x - MYSTIC_TREE_XZ.x, z - MYSTIC_TREE_XZ.z) > 4.5 && !inCabinPlot(x, z, 1.2) &&
      clumps.every((c) => Math.hypot(c.x - x, c.z - z) > 2.6)
    const grow = (ax: number, az: number, r0: number, kinds: MushroomKind[], chance: number) => {
      if (mr() > chance) return
      // On the shady (north-ish) side more often than not
      const a = (mr() < 0.65 ? -Math.PI / 2 : 0) + (mr() - 0.5) * Math.PI * 1.6
      const r = r0 + 0.2 + mr() * 0.5
      const x = ax + Math.cos(a) * r, z = az + Math.sin(a) * r
      if (!okSpot(x, z)) return
      const kind = kinds[Math.floor(mr() * kinds.length)]
      clumps.push({ x, z, kind, n: kind === 'pale' ? 4 + Math.floor(mr() * 4) : 1 + Math.floor(mr() * 3), seed: 900 + clumps.length })
    }
    for (const tr of treeData) grow(tr.x, tr.z, 0.38 * tr.scale, ['bolete', 'bolete', 'toadstool'], 0.5)
    for (const l of logs) grow(l.x, l.z, 0.5 * l.sc, ['pale', 'pale', 'bolete'], 0.9)
    for (const s of stumps) grow(s.x, s.z, 0.35 * s.sc, ['pale'], 0.85)
    for (const r of rockClusters) grow(r.cx, r.cz, 0.7, ['bolete', 'pale', 'toadstool'], 0.35)
    // One or two fairy rings in open ground, well away from the fire
    for (let k = 0; k < 14 && mushRings.length < 2; k++) {
      const a = mr() * Math.PI * 2, r = 13 + mr() * 12
      const x = Math.cos(a) * r, z = -4 + Math.sin(a) * r
      if (okSpot(x, z) && treeData.every((tr) => Math.hypot(tr.x - x, tr.z - z) > 2.5)) mushRings.push({ cx: x, cz: z, seed: 100 + k })
    }

    // Animals walk round the rocks, logs and stumps (instead of through them)
    if (!registered) {
      registered = true
      const obs: Collider[] = []
      for (const rc of clear(rockClusters)) {
        // (The same rocks RockCluster draws)
        const r = seededRNG(rc.seed)
        const n = 2 + Math.floor(r() * 4)
        for (let i = 0; i < n; i++) { const x = rc.cx + (r() - 0.5) * 1.6, z = rc.cz + (r() - 0.5) * 1.6, s = 0.2 + r() * 0.55; obs.push({ x, z, r: 0.5 * s }) }
      }
      for (const l of clear(logs)) {
        const { length, r } = fallenLogSize(l.seed, l.sc)
        obs.push(...logObstacle(l.x, l.z, l.x + Math.cos(l.rotY) * length, l.z - Math.sin(l.rotY) * length, r))
      }
      for (const s of clear(stumps)) obs.push({ x: s.x, z: s.z, r: 0.36 * s.sc * 1.3 })
      addAnimalObstacles(obs)
    }

    return {
      rockClusters: clear(rockClusters), mushRings, clumps,
      logs: clear(logs), ferns: clear(ferns), stumps: clear(stumps),
    }
  }, [treeData])

  return (
    <group ref={groupRef}>
      <Ground />
      <MistLayer />
      <Campfire position={onGround(CAMPFIRE_XZ.x, CAMPFIRE_XZ.z)} />
      <SeatLog />
      <Cabin />

      {treeData.map((t, i) => (
        <Tree key={i} position={onGround(t.x, t.z)} scale={t.scale} variant={t.variant} />
      ))}

      {props.rockClusters.map((r, i) => (
        <RockCluster key={i} cx={r.cx} cz={r.cz} seed={r.seed} />
      ))}

      {props.mushRings.map((m, i) => (
        <MushroomRing key={i} cx={m.cx} cz={m.cz} seed={m.seed} />
      ))}

      {props.clumps.map((m, i) => (
        <MushroomClump key={i} x={m.x} z={m.z} kind={m.kind} n={m.n} seed={m.seed} />
      ))}

      {props.logs.map((l, i) => (
        <FallenLog key={i} position={onGround(l.x, l.z)} rotY={l.rotY} scale={l.sc} seed={l.seed} />
      ))}

      {props.ferns.map((f, i) => (
        <Fern key={i} position={onGround(f.x, f.z)} scale={f.sc} seed={f.seed} />
      ))}

      {props.stumps.map((s, i) => (
        <Stump key={i} position={onGround(s.x, s.z)} scale={s.sc} seed={s.seed} />
      ))}

      <MysticTree />
      <OuterForest />
      <OuterProps />
    </group>
  )
}
