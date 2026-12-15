import { Suspense, useMemo, useRef, useState, useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Mushroom } from './Mushroom'
import { Rock } from './Rock'
import { Fern } from './Fern'
import { buildFallenLogGeo, LOG_BARK } from './FallenLog'
import { barkMaterial } from '../../world/realism'
import { useCraft, MATERIAL_NAMES, type Material } from '../../world/crafting'
import { playerPos } from '../../world/shared'
import { getColliders, inCabinPlot, CAMPFIRE_XZ, WORLD_CENTER, MYSTIC_TREE_XZ } from '../../world/layout'
import { seasonNow } from '../../world/seasons'
import { useNight } from '../../world/night'
import { useSongTrees } from '../../world/songTrees'
import { useForestStore } from '../../store/useForestStore'
import { playPickup } from './footsteps'
import { gameClock } from '../../world/timeOfDay'

/**
 * Things to gather in the forest: firewood, river stones, mushrooms, berries,
 * herbs, pinecones, and (rarely, by the Mystic Tree) a glowing mushroom.
 * Walk over one to pick it up. What grows depends on the season, and new
 * ones appear over time. A faint sparkle shows where they are.
 */

type Kind = Exclude<Material, 'feather' | 'acorn' | 'antler'>
interface Pickup { id: string; kind: Kind; x: number; z: number; seed: number }

const KEY = 'rf.pickups.v1'
const TARGET = 16
const REACH = 0.95

/** How common each kind is this season. */
function weights(): [Kind, number][] {
  const s = seasonNow.season
  return [
    ['wood', 3], ['stone', 2],
    ['mushroom', s === 'autumn' ? 3 : s === 'winter' ? 0 : 1.2],
    ['berries', s === 'summer' ? 2.5 : s === 'autumn' ? 2 : 0],
    ['herbs', s === 'spring' ? 3 : s === 'summer' ? 2 : s === 'autumn' ? 0.8 : 0],
    ['pinecone', s === 'autumn' ? 2 : s === 'winter' ? 2.5 : 0.6],
  ]
}

function pickKind(): Kind {
  const w = weights().filter(([, n]) => n > 0)
  let r = Math.random() * w.reduce((s, [, n]) => s + n, 0)
  for (const [k, n] of w) { r -= n; if (r <= 0) return k }
  return 'wood'
}

function freeSpot(): { x: number; z: number } | null {
  for (let i = 0; i < 30; i++) {
    const a = Math.random() * Math.PI * 2, r = 4 + Math.sqrt(Math.random()) * 20
    const x = WORLD_CENTER.x + Math.cos(a) * r, z = WORLD_CENTER.z + Math.sin(a) * r
    if (inCabinPlot(x, z, 1)) continue
    if (Math.hypot(x - CAMPFIRE_XZ.x, z - CAMPFIRE_XZ.z) < 2.2) continue
    if (getColliders().some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 0.5)) continue
    return { x, z }
  }
  return null
}

/** Mushrooms grow in the shade at the foot of a tree, out in the woods (never by the campfire). */
function treeFootSpot(): { x: number; z: number } | null {
  const trees = getColliders().filter((c) => c.r > 0.25 && c.r < 1.2)
  for (let i = 0; i < 30 && trees.length; i++) {
    const c = trees[Math.floor(Math.random() * trees.length)]
    const fromFire = Math.hypot(c.x - CAMPFIRE_XZ.x, c.z - CAMPFIRE_XZ.z)
    if (fromFire < 9 || fromFire > 48) continue
    const a = Math.random() * Math.PI * 2, r = c.r + 0.35 + Math.random() * 0.5
    const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r
    if (inCabinPlot(x, z, 1)) continue
    if (getColliders().some((o) => o !== c && Math.hypot(x - o.x, z - o.z) < o.r + 0.4)) continue
    return { x, z }
  }
  return freeSpot()
}

function make(kind: Kind): Pickup | null {
  let spot: { x: number; z: number } | null
  if (kind === 'glowshroom') {
    const a = Math.random() * Math.PI * 2
    spot = { x: MYSTIC_TREE_XZ.x + Math.cos(a) * 3.2, z: MYSTIC_TREE_XZ.z + Math.sin(a) * 3.2 }
  } else spot = kind === 'mushroom' ? treeFootSpot() : freeSpot()
  if (!spot) return null
  return { id: Math.random().toString(36).slice(2, 9), kind, ...spot, seed: Math.floor(Math.random() * 1e6) }
}

function load(): Pickup[] {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as { day: string; list: Pickup[] } | null
    if (s && Array.isArray(s.list)) return s.list
  } catch { /* fresh */ }
  return []
}
/** The forest's day (things regrow each morning on the game clock). */
const today = () => `day-${gameClock.day}`
function save(list: Pickup[]) {
  try { localStorage.setItem(KEY, JSON.stringify({ day: today(), list })) } catch { /* full */ }
}

// ── Looks ────────────────────────────────────────────────────────────────────
function Firewood({ seed }: { seed: number }) {
  const parts = useMemo(() => {
    const a = buildFallenLogGeo(0.62, 0.035, seed).geo
    const b = buildFallenLogGeo(0.5, 0.03, seed + 1).geo
    return { a, b, mat: barkMaterial(LOG_BARK) }
  }, [seed])
  return (
    <group rotation={[0, (seed % 628) / 100, 0]}>
      <mesh geometry={parts.a} material={parts.mat} position={[-0.31, 0, 0]} castShadow />
      <mesh geometry={parts.b} material={parts.mat} position={[-0.2, 0.05, 0.03]} rotation={[0, 0.5, 0]} castShadow />
    </group>
  )
}

const _berryMat = new THREE.MeshStandardMaterial({ color: '#7d0f24', roughness: 0.35, metalness: 0 })
_berryMat.userData.rfNoLift = true
const _berryGeo = new THREE.SphereGeometry(0.016, 10, 8)
function Berries({ seed }: { seed: number }) {
  const pts = useMemo(() => Array.from({ length: 11 }, (_, i) => {
    const a = i * 2.4 + seed, r = 0.03 + (i % 3) * 0.018
    return [Math.cos(a) * r, 0.2 + (i % 4) * 0.018, Math.sin(a) * r] as [number, number, number]
  }), [seed])
  return (
    <group>
      <Fern position={[0, 0, 0]} scale={0.45} seed={seed % 4} />
      {pts.map((p, i) => <mesh key={i} geometry={_berryGeo} material={_berryMat} position={p} castShadow />)}
    </group>
  )
}

const _coneMat = new THREE.MeshStandardMaterial({ color: '#5a3a1e', roughness: 0.9 })
_coneMat.userData.rfNoLift = true
const _coneGeo = (() => {
  // Overlapping scales: a lathe profile with ridges, twisted slightly
  const pts: THREE.Vector2[] = []
  for (let i = 0; i <= 16; i++) {
    const t = i / 16
    const r = Math.sin(Math.PI * Math.pow(t, 0.8)) * 0.032 * (1 + 0.25 * Math.abs(Math.sin(t * Math.PI * 7)))
    pts.push(new THREE.Vector2(Math.max(0.002, r), t * 0.09))
  }
  const g = new THREE.LatheGeometry(pts, 10)
  g.rotateZ(Math.PI / 2).translate(-0.045, 0.028, 0)
  return g
})()

const _glowMat = new THREE.MeshStandardMaterial({ color: '#5cf0ff', emissive: '#2bd8ff', emissiveIntensity: 2.2, roughness: 0.5 })
_glowMat.userData.rfNoLift = true

function Look({ p }: { p: Pickup }) {
  switch (p.kind) {
    case 'wood': return <Firewood seed={p.seed} />
    case 'stone': return <Rock position={[0, 0, 0]} scale={0.18} seed={p.seed % 50} />
    case 'mushroom': return <Mushroom position={[0, 0, 0]} scale={0.55} seed={p.seed % 50} />
    case 'berries': return <Berries seed={p.seed} />
    case 'herbs': return <Fern position={[0, 0, 0]} scale={0.38} seed={p.seed % 4} />
    case 'pinecone': return <mesh geometry={_coneGeo} material={_coneMat} rotation={[0, (p.seed % 628) / 100, 0]} castShadow />
    case 'glowshroom': return (
      <group>
        <Mushroom position={[0, 0, 0]} scale={0.6} seed={7} />
        {/* (No light of its own: a light appearing or vanishing on pickup made every shader rebuild) */}
        <mesh material={_glowMat} position={[0, 0.17, 0]}><sphereGeometry args={[0.05, 12, 10]} /></mesh>
      </group>
    )
  }
}

// One shared sparkle texture
const _spark = (() => {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const x = c.getContext('2d')!
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,250,220,1)'); g.addColorStop(0.25, 'rgba(255,230,150,0.55)'); g.addColorStop(1, 'rgba(255,220,120,0)')
  x.fillStyle = g; x.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
})()

function Item({ p }: { p: Pickup }) {
  const spark = useRef<THREE.Sprite>(null)
  const mat = useMemo(() => {
    const m = new THREE.SpriteMaterial({ map: _spark, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6 })
    m.userData.rfNoLift = true
    return m
  }, [])
  const phase = useMemo(() => (p.seed % 100) / 16, [p.seed])
  useFrame((state) => {
    const s = spark.current
    if (!s) return
    const t = state.clock.elapsedTime
    const d = Math.hypot(p.x - playerPos.x, p.z - playerPos.z)
    // A faint twinkle, a little brighter as you come close
    mat.opacity = (0.25 + 0.25 * Math.max(0, Math.sin(t * 2.2 + phase))) * (d < 14 ? 1 : 0.5)
    s.scale.setScalar(0.28 + 0.06 * Math.sin(t * 3 + phase))
  })
  return (
    <group position={[p.x, 0, p.z]}>
      <Suspense fallback={null}><Look p={p} /></Suspense>
      <sprite ref={spark} material={mat} position={[0, 0.35, 0]} />
    </group>
  )
}

export default function Gatherables() {
  const [list, setList] = useState<Pickup[]>(() => {
    const l = load()
    return l.length ? l : []
  })
  const ref = useRef(list)
  ref.current = list

  // Top up: a full set at the start of a new day; one new find every 90 s
  useEffect(() => {
    const fill = (n: number) => setList((cur) => {
      const next = [...cur]
      for (let i = 0; i < n && next.length < TARGET; i++) {
        const p = make(pickKind())
        if (p) next.push(p)
      }
      // The glowing mushroom by the Mystic Tree: one a day
      if (!next.some((p) => p.kind === 'glowshroom') && Math.random() < 0.5) { const g = make('glowshroom'); if (g) next.push(g) }
      save(next)
      return next
    })
    let stored: { day: string } | null = null
    try { stored = JSON.parse(localStorage.getItem(KEY) || 'null') } catch { stored = null }
    if (!stored || stored.day !== today()) fill(TARGET)
    else if (ref.current.length < TARGET) fill(4)
    // A new forest day: the woods fill up again; otherwise one new find now and then
    let day = today()
    const id = window.setInterval(() => {
      if (today() !== day) { day = today(); fill(TARGET) } else fill(1)
    }, 30000)
    return () => clearInterval(id)
  }, [])

  // Pick up what you walk over
  useFrame(() => {
    if (!useNight.getState().awake || useForestStore.getState().seated) return
    const cur = ref.current
    for (const p of cur) {
      if (Math.abs(p.x - playerPos.x) > REACH || Math.abs(p.z - playerPos.z) > REACH) continue
      if (Math.hypot(p.x - playerPos.x, p.z - playerPos.z) > REACH) continue
      const next = cur.filter((q) => q.id !== p.id)
      ref.current = next
      setList(next)
      save(next)
      const craft = useCraft.getState()
      craft.add(p.kind)
      playPickup()
      useSongTrees.getState().showToast(`+1 ${MATERIAL_NAMES[p.kind]} (${useCraft.getState().bag[p.kind]} in your bag)`)
      break
    }
  })

  return <>{list.map((p) => <Item key={p.id} p={p} />)}</>
}
