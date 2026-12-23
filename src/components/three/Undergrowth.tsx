import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { playerPos } from '../../world/shared'
import { useForestStore } from '../../store/useForestStore'
import { useGfx, type Level } from '../../world/quality'
import { seasonLook, seasonOverride } from '../../world/seasons'
import { getTreeLayout, terrainHeight, inCabinPlot, CAMPFIRE_XZ, SEAT_XZ, MYSTIC_TREE_XZ } from '../../world/layout'
import { inPlaceClearing } from '../../world/places'
import { onEscapeClearing } from '../../world/escapeRoute'
import { deepColliders } from '../../world/deepForest'
import { pondClearance, pondReady } from '../../world/pondGround'
/**
 * The forest floor's plants: real scanned models (Poly Haven, CC0) of grass
 * clumps, bushes, moss, wild flowers, nettles, weeds, bark, dry branches and
 * roots. They grow in patches, the way real ground cover does: grass in the
 * light between trees, moss and roots round the trunks, bushes here and there.
 *
 * Only the ground round you is filled. The world is cut into 16 m squares,
 * each square's plants come from its own seed (so it looks the same every time
 * you come back), and each kind of plant is one instanced mesh, refilled when
 * you step into a new square. Grass, flowers and bushes sway in the wind (on the GPU).
 */
const CELL = 16
/** How far plants are drawn, by graphics level (m). Small things stop sooner. */
const REACH: Record<Level, number> = { low: 26, medium: 36, high: 44 }
const DENSITY: Record<Level, number> = { low: 0.55, medium: 0.68, high: 0.85 }

type Place = 'open' | 'trunk' | 'any'
interface Kind {
  id: string
  /** Plants per m² where it grows best (before patchiness and graphics level) */
  per: number
  /** Size range (1 = the scan's real size) */
  scale: [number, number]
  /** Wind sway (0 = none) */
  sway: number
  where: Place
  /** Fraction of the draw distance it's seen to */
  reach: number
  /** How patchy: 0 even, 1 in clear patches */
  patch: number
  /** Which of the model's variants to use (default all) */
  use?: number[]
  /** Tinted by the season like grass */
  grassy?: boolean
  /** Keeps this far clear of the campfire, the seat and the cabin */
  clear: number
}
// (Measured from the scans: grass tufts 15-30 cm, flowers 15-40 cm, bushes 1.1-1.8 m.
//  Only the light variants are used; grass is grown to a forest's knee-high tufts.)
const KINDS: Kind[] = [
  { id: 'grass_medium_01', per: 1.1, scale: [1.6, 2.6], sway: 1, where: 'open', reach: 0.6, patch: 0.55, use: [0, 2, 3, 4, 5, 6, 7, 8], grassy: true, clear: 1.6 },
  { id: 'grass_medium_02', per: 0.35, scale: [1.3, 2.0], sway: 1, where: 'any', reach: 0.65, patch: 0.5, use: [0, 2, 4], grassy: true, clear: 1.6 },
  { id: 'weed_plant_02', per: 0.06, scale: [1.4, 2.0], sway: 0.7, where: 'any', reach: 0.5, patch: 0.7, grassy: true, clear: 2.5 },
  { id: 'celandine_01', per: 0.06, scale: [1.2, 1.6], sway: 0.6, where: 'open', reach: 0.5, patch: 0.85, use: [0, 1, 4], clear: 2.5 },
  { id: 'dandelion_01', per: 0.04, scale: [1.2, 1.6], sway: 0.8, where: 'open', reach: 0.5, patch: 0.85, use: [2, 3, 4], clear: 2.5 },
  { id: 'periwinkle_plant', per: 0.05, scale: [1.0, 1.5], sway: 0.3, where: 'trunk', reach: 0.5, patch: 0.75, use: [1, 4], clear: 2.5 },
  { id: 'nettle_plant', per: 0.04, scale: [2.0, 3.0], sway: 0.5, where: 'any', reach: 0.55, patch: 0.85, use: [0, 1, 4], grassy: true, clear: 3 },
  { id: 'bark_debris_01', per: 0.04, scale: [0.9, 1.4], sway: 0, where: 'trunk', reach: 0.45, patch: 0.5, clear: 2 },
  { id: 'dry_branches_medium_01', per: 0.014, scale: [0.8, 1.2], sway: 0, where: 'any', reach: 0.6, patch: 0.5, clear: 3 },
  { id: 'pine_roots', per: 0.01, scale: [0.6, 0.9], sway: 0, where: 'trunk', reach: 0.7, patch: 0.3, clear: 4 },
  { id: 'shrub_02', per: 0.02, scale: [0.6, 1.1], sway: 0.35, where: 'any', reach: 1, patch: 0.6, clear: 4 },
]
const URL = (id: string) => `/models/floor/${id}.glb`
/** (Dev) what the last refill of each kind did */
const fills: Record<string, unknown> = {}
for (const k of KINDS) useGLTF.preload(URL(k.id))

// ── Placement ────────────────────────────────────────────────────────────────
function rngOf(seed: number) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}
const hash = (a: number, b: number, c: number) => ((a * 73856093) ^ (b * 19349663) ^ (c * 83492791) ^ 0x5bd1e995) >>> 0
/** Soft value noise 0..1 (patches about `size` m across). */
function noise(x: number, z: number, size: number, seed: number) {
  const fx = x / size, fz = z / size
  const x0 = Math.floor(fx), z0 = Math.floor(fz)
  const tx = fx - x0, tz = fz - z0
  const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz)
  const v = (i: number, j: number) => (hash(x0 + i, z0 + j, seed) % 10007) / 10007
  const a = v(0, 0), b = v(1, 0), c = v(0, 1), d = v(1, 1)
  return (a + (b - a) * sx) * (1 - sz) + (c + (d - c) * sx) * sz
}
/** Inner (hand-made) forest trunks, in 8 m buckets, for "near a trunk" and "not inside one". */
const TB = 8
let trunkGrid: Map<string, { x: number; z: number; r: number }[]> | null = null
function innerTrunks(x: number, z: number) {
  if (!trunkGrid) {
    trunkGrid = new Map()
    for (const t of getTreeLayout()) {
      const k = `${Math.floor(t.x / TB)},${Math.floor(t.z / TB)}`
      let l = trunkGrid.get(k); if (!l) trunkGrid.set(k, (l = []))
      l.push({ x: t.x, z: t.z, r: 0.38 * t.scale })
    }
  }
  return trunkGrid.get(`${Math.floor(x / TB)},${Math.floor(z / TB)}`) ?? []
}
const _deep: { x: number; z: number; r: number }[] = []
/** Distance from (x, z) to the edge of the nearest trunk (m; 99 = none close). */
function trunkGap(x: number, z: number) {
  let best = 99
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const t of innerTrunks(x + i * TB, z + j * TB)) best = Math.min(best, Math.hypot(t.x - x, t.z - z) - t.r)
  }
  if (Math.hypot(x, z + 4) > 95) for (const t of deepColliders(x, z, _deep)) best = Math.min(best, Math.hypot(t.x - x, t.z - z) - t.r)
  return best
}
function keepClear(x: number, z: number, pad: number) {
  if (inCabinPlot(x, z, pad * 0.4)) return true
  if (Math.hypot(x - CAMPFIRE_XZ.x, z - CAMPFIRE_XZ.z) < pad + 0.8) return true
  if (Math.hypot(x - SEAT_XZ.x, z - SEAT_XZ.z) < pad * 0.6) return true
  if (Math.hypot(x - MYSTIC_TREE_XZ.x, z - MYSTIC_TREE_XZ.z) < 2.6 + pad * 0.3) return true
  if (inPlaceClearing(x, z, -1)) return true
  if (onEscapeClearing(x, z, 0, 1e9)) return true             // the road and its verges (not the path)
  if (pondReady() && pondClearance(x, z) < 3) return true
  return false
}
/** One plant: where, how big, which way, which variant. Packed as 5 floats. */
const cellCache = new Map<string, Float32Array[]>()
function cellPlants(cx: number, cz: number, level: Level): Float32Array[] {
  const key = `${cx},${cz},${level}`
  const hit = cellCache.get(key)
  if (hit) return hit
  const dens = DENSITY[level]
  const out = KINDS.map((k, ki) => {
    const r = rngOf(hash(cx, cz, ki + 17))
    const n = Math.round(k.per * dens * CELL * CELL * 1.6)
    const pts: number[] = []
    for (let i = 0; i < n; i++) {
      const x = cx * CELL + r() * CELL, z = cz * CELL + r() * CELL
      const roll = r(), sRoll = r(), yRoll = r(), vRoll = r()
      // Patches: grows where the noise is high
      const p = noise(x, z, 9 + ki * 1.7, ki * 31 + 5)
      if (roll > (1 - k.patch) + k.patch * (p * p * 2.2)) continue
      const gap = trunkGap(x, z)
      if (gap < 0.25) continue
      if (k.where === 'trunk' && gap > 2.2 + r() * 1.5) continue
      if (k.where === 'open' && gap < 0.9) continue
      if (keepClear(x, z, k.clear)) continue
      const s = k.scale[0] + sRoll * (k.scale[1] - k.scale[0])
      pts.push(x, terrainHeight(x, z) - 0.02, z, s * (yRoll < 0.5 ? 1 : -1), yRoll * Math.PI * 4 + vRoll * 1000)
    }
    return Float32Array.from(pts)
  })
  if (cellCache.size > 400) cellCache.delete(cellCache.keys().next().value!)
  cellCache.set(key, out)
  return out
}

// ── The models: each variant centred on its root ────────────────────────────
interface Part { geo: THREE.BufferGeometry; mat: THREE.Material }
interface Variant { parts: Part[]; radius: number }
function variantsOf(scene: THREE.Object3D, k: Kind): Variant[] {
  scene.updateMatrixWorld(true)
  const meshes: THREE.Mesh[] = []
  scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh) })
  // A variant is a top-level child (Poly Haven lays them out side by side); otherwise each mesh
  const groups = new Map<THREE.Object3D, THREE.Mesh[]>()
  for (const m of meshes) {
    let top: THREE.Object3D = m
    while (top.parent && top.parent !== scene && top.parent.parent) top = top.parent
    const l = groups.get(top) ?? []
    l.push(m); groups.set(top, l)
  }
  let list = [...groups.values()]
  if (k.use) list = k.use.map((i) => list[i]).filter(Boolean)
  return list.map((ms) => {
    const box = new THREE.Box3()
    for (const m of ms) box.expandByObject(m)
    const c = box.getCenter(new THREE.Vector3())
    const shift = new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z)
    const parts = ms.map((m) => {
      const geo = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(shift, m.matrixWorld))
      geo.computeBoundingSphere()
      return { geo, mat: plantMaterial(m.material as THREE.MeshStandardMaterial, k) }
    })
    return { parts, radius: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 }
  })
}
const matCache = new Map<THREE.Material, THREE.Material>()
const wind = { uTime: { value: 0 }, uEnergy: { value: 0.3 } }
function plantMaterial(src: THREE.MeshStandardMaterial, k: Kind) {
  const hit = matCache.get(src)
  if (hit) return hit
  const m = src.clone()
  m.side = THREE.DoubleSide
  // Leaves are matte: no glossy sky reflection washing out their colour
  m.roughnessMap = null; m.metalnessMap = null
  m.roughness = 0.95; m.metalness = 0; m.envMapIntensity = 0.35
  if (m.alphaTest > 0 || m.transparent) { m.transparent = false; m.alphaTest = 0.45 }
  m.userData.rfNoLift = true
  const sway = k.sway.toFixed(2)
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = wind.uTime
    sh.uniforms.uEnergy = wind.uEnergy
    sh.uniforms.uSeasonGrass = seasonLook.grass
    sh.uniforms.uSnow = seasonLook.snow
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uEnergy;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    float rfH = max(position.y, 0.0);
    vec2 rfP = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
    float rfW = sin(uTime * 1.6 + rfP.x * 0.31 + rfP.y * 0.23) * (0.06 + uEnergy * 0.08)
              + sin(uTime * 3.1 + rfP.x * 1.3 - rfP.y * 0.7) * 0.015;
    float rfK = ${sway} * rfH * rfH;
    transformed.x += rfW * rfK;
    transformed.z += rfW * 0.6 * rfK;
  }`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSeasonGrass;\nuniform float uSnow;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  ${k.grassy ? 'diffuseColor.rgb *= mix(vec3(1.0), uSeasonGrass, 0.55);' : ''}
  // A light frost in winter, strongest on the tips that face up; the plant keeps its colour
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.86), uSnow * ${k.grassy ? '0.2' : '0.12'});`)
  }
  m.customProgramCacheKey = () => `rf-plant-${k.sway}-${k.grassy ? 1 : 0}`
  matCache.set(src, m)
  return m
}

/** One kind of plant: its variants as instanced meshes, refilled around you. */
function PlantKind({ k, ki, level, cell }: { k: Kind; ki: number; level: Level; cell: { x: number; z: number } }) {
  const { scene } = useGLTF(URL(k.id))
  const variants = useMemo(() => variantsOf(scene, k), [scene, k])
  const meshes = useRef<(THREE.InstancedMesh | null)[][]>([])
  const reach = REACH[level] * k.reach
  // Room for the most plants any graphics level draws, so changing the level never rebuilds the meshes
  const cap = useMemo(() => {
    const cells = Math.pow(Math.ceil(REACH.high * k.reach / CELL) * 2 + 1, 2)
    return Math.max(16, Math.ceil(k.per * DENSITY.high * CELL * CELL * 1.6 * cells / Math.max(1, variants.length) * 1.15))
  }, [k, variants.length])

  useEffect(() => {
    // Each kind refills on its own frame (one after another), so stepping onto new ground never stalls a frame
    const timer = window.setTimeout(() => refill(), ki * 40)
    const refill = () => {
    const o = new THREE.Object3D()
    const counts = variants.map(() => 0)
    let raw = 0
    const R = Math.ceil(reach / CELL)
    const r2 = (reach + CELL * 0.5) * (reach + CELL * 0.5)
    // Fewer of them further off: all of them close by, a quarter at the edge of sight
    const near = reach * 0.4
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      const cx = cell.x + i, cz = cell.z + j
      const mx = (cx + 0.5) * CELL - playerPos.x, mz = (cz + 0.5) * CELL - playerPos.z
      if (mx * mx + mz * mz > r2) continue
      const pts = cellPlants(cx, cz, level)[ki]
      raw += pts.length / 5
      for (let p = 0; p < pts.length; p += 5) {
        const v = Math.floor(Math.abs(pts[p + 4] * 7.31)) % variants.length
        if (counts[v] >= cap) continue
        const dx = pts[p] - playerPos.x, dz = pts[p + 2] - playerPos.z
        const d = Math.sqrt(dx * dx + dz * dz)
        if (d > reach) continue
        if (d > near && ((pts[p + 4] * 97.13) % 1 + 1) % 1 > 1 - 0.75 * (d - near) / (reach - near)) continue
        const s = Math.abs(pts[p + 3])
        o.position.set(pts[p], pts[p + 1], pts[p + 2])
        o.rotation.set(0, pts[p + 4], 0)
        o.scale.set(pts[p + 3] < 0 ? -s : s, s * (0.85 + ((p * 13) % 7) * 0.05), s)
        o.updateMatrix()
        for (const m of meshes.current[v] ?? []) m?.setMatrixAt(counts[v], o.matrix)
        counts[v]++
      }
    }
    if (import.meta.env.DEV) fills[k.id] = { cell: `${cell.x},${cell.z}`, raw, drawn: counts.reduce((a, b) => a + b, 0), meshes: meshes.current.flat().filter(Boolean).length }
    variants.forEach((_, v) => {
      for (const m of meshes.current[v] ?? []) {
        if (!m) continue
        m.count = counts[v]
        m.instanceMatrix.needsUpdate = true
        m.computeBoundingSphere()
      }
    })
    }
    return () => window.clearTimeout(timer)
  }, [cell, variants, level, reach, cap, ki])

  return (
    <>
      {variants.map((v, vi) => v.parts.map((p, pi) => (
        <instancedMesh key={`${vi}-${pi}-${cap}`} args={[p.geo, p.mat, cap]} receiveShadow castShadow={false} frustumCulled
          ref={(m) => { if (m && meshes.current[vi]?.[pi] !== m) { (meshes.current[vi] ??= [])[pi] = m; m.count = 0 } }} />
      )))}
    </>
  )
}

export default function Undergrowth() {
  const level = useGfx((s) => s.level)
  const cellRef = useRef({ x: NaN, z: NaN })
  const [cell, setCell] = useState<{ x: number; z: number }>({ x: NaN, z: NaN })
  useFrame((state) => {
    if (import.meta.env.DEV) { const w = window as unknown as Record<string, unknown>; w.__rfScene ??= state.scene; w.__rfGl ??= state.gl }
    wind.uTime.value = state.clock.elapsedTime
    wind.uEnergy.value = useForestStore.getState().energy
    const cx = Math.floor(playerPos.x / CELL), cz = Math.floor(playerPos.z / CELL)
    if (cx !== cellRef.current.x || cz !== cellRef.current.z) {
      cellRef.current = { x: cx, z: cz }
      setCell({ x: cx, z: cz })
    }
  })
  if (!Number.isFinite(cell.x)) return null
  return <>{KINDS.map((k, i) => <PlantKind key={k.id} k={k} ki={i} level={level} cell={cell} />)}</>
}

// Dev only: for tests
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfFloor = {
  seasonOverride,
  KINDS, cellPlants, REACH, playerPos, fills,
  /** Why plants don't grow at (x, z): counts each reason over a 16 m square. */
  why: (x: number, z: number) => {
    const out: Record<string, number> = { ok: 0, trunk: 0, cabin: 0, fire: 0, place: 0, road: 0, pond: 0 }
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      const px = x + i - 8, pz = z + j - 8
      if (trunkGap(px, pz) < 0.25) out.trunk++
      else if (inCabinPlot(px, pz, 1)) out.cabin++
      else if (Math.hypot(px - CAMPFIRE_XZ.x, pz - CAMPFIRE_XZ.z) < 3) out.fire++
      else if (inPlaceClearing(px, pz, -1)) out.place++
      else if (onEscapeClearing(px, pz, 0, 1e9)) out.road++
      else if (pondReady() && pondClearance(px, pz) < 3) out.pond++
      else out.ok++
    }
    return out
  },
}
