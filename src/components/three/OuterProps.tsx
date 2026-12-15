import { addAnimalObstacles, logObstacle, type Collider } from '../../world/layout'
import { onEscapeClearing } from '../../world/escapeRoute'
import { useMemo } from 'react'
import * as THREE from 'three'
import { seededRNG } from '../../utils/rng'
import { rockTexture, mushroomCapTexture } from '../../utils/textures'
import {
  getOuterTreeLayout, inCabinPlot, MYSTIC_TREE_XZ, WORLD_CENTER, WORLD_RADIUS,
} from '../../world/layout'
import { useGLTF } from '@react-three/drei'
import { buildFallenLogGeo, LOG_BARK } from './FallenLog'
import { mergeGeos } from './Tree'
import { barkMaterial, fernScan, FERN_URL, remapBarkUV } from '../../world/realism'

/**
 * Forest-floor props for the wider forest (26 m → edge): fallen logs, stumps,
 * rocks, mushroom clusters and ferns. Same shapes and materials as the props in
 * the clearing, but instanced, so hundreds of them cost about 15 draw calls.
 */

interface Spot { x: number; z: number; rotY: number; scale: number; variant: number }

const INNER_R = 24
const OUTER_R = WORLD_RADIUS + 8

function makeLayout() {
  const rng = seededRNG(4242)
  const trees = getOuterTreeLayout()
  // Coarse grid of tree positions for fast "too close to a trunk" checks
  const grid = new Map<string, { x: number; z: number; r: number }[]>()
  const key = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`
  for (const t of trees) {
    const k = key(t.x, t.z)
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k)!.push({ x: t.x, z: t.z, r: 0.45 * t.scale })
  }
  const nearTrunk = (x: number, z: number, pad: number) => {
    const gx = Math.floor(x / 4), gz = Math.floor(z / 4)
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const t of grid.get(`${gx + dx},${gz + dz}`) ?? [])
        if (Math.hypot(x - t.x, z - t.z) < t.r + pad) return true
    }
    return false
  }
  const ok = (x: number, z: number, pad: number) => {
    const r = Math.hypot(x - WORLD_CENTER.x, z - WORLD_CENTER.z)
    return r > INNER_R && r < OUTER_R &&
      Math.hypot(x - MYSTIC_TREE_XZ.x, z - MYSTIC_TREE_XZ.z) > 6 &&
      !inCabinPlot(x, z, 1) && !nearTrunk(x, z, pad) && !onEscapeClearing(x, z, pad + 0.6, 0)
  }
  const ring = () => {
    const a = rng() * Math.PI * 2
    // sqrt → even density over the ring's area
    const r = Math.sqrt(INNER_R * INNER_R + rng() * (OUTER_R * OUTER_R - INNER_R * INNER_R))
    return { x: WORLD_CENTER.x + Math.cos(a) * r, z: WORLD_CENTER.z + Math.sin(a) * r }
  }
  const scatter = (n: number, pad: number, variants: number, sMin: number, sMax: number) => {
    const out: Spot[] = []
    for (let i = 0; i < n; i++) {
      const { x, z } = ring()
      if (!ok(x, z, pad)) continue
      out.push({ x, z, rotY: rng() * Math.PI * 2, scale: sMin + rng() * (sMax - sMin), variant: Math.floor(rng() * variants) })
    }
    return out
  }
  /** Small groups around a centre — mushrooms and ferns grow in patches. */
  const patches = (n: number, per: number, spread: number, pad: number, variants: number, sMin: number, sMax: number) => {
    const out: Spot[] = []
    for (let i = 0; i < n; i++) {
      const c = ring()
      const count = Math.ceil(per * (0.5 + rng()))
      for (let k = 0; k < count; k++) {
        const x = c.x + (rng() + rng() - 1) * spread
        const z = c.z + (rng() + rng() - 1) * spread
        if (!ok(x, z, pad)) continue
        out.push({ x, z, rotY: rng() * Math.PI * 2, scale: sMin + rng() * (sMax - sMin), variant: Math.floor(rng() * variants) })
      }
    }
    return out
  }

  const out = {
    logs:      scatter(60, 1.2, 3, 0.75, 1.35),
    stumps:    scatter(55, 0.5, 3, 0.7, 1.3),
    rocks:     patches(70, 3, 0.9, 0.4, 3, 0.25, 0.85),
    mushrooms: patches(110, 4, 0.6, 0.25, 3, 0.55, 1.25),
    ferns:     patches(150, 3, 1.4, 0.3, 4, 0.7, 1.5),
  }
  // Animals walk round these (logs are 3 m long, centred, along their own X)
  if (!registered) {
    registered = true
    const obs: Collider[] = []
    for (const l of out.logs) {
      const h = 1.5 * l.scale, cx = Math.cos(l.rotY) * h, cz = -Math.sin(l.rotY) * h
      obs.push(...logObstacle(l.x - cx, l.z - cz, l.x + cx, l.z + cz, 0.2 * l.scale))
    }
    for (const s of out.stumps) obs.push({ x: s.x, z: s.z, r: 0.42 * s.scale })
    for (const r of out.rocks) if (r.scale > 0.4) obs.push({ x: r.x, z: r.z, r: 0.45 * r.scale })
    addAnimalObstacles(obs)
  }
  return out
}
let registered = false

// ── Unit geometries (scale 1), built like the clearing props ─────────────────
function logVariant(v: number) {
  const length = 3.0, r = 0.2
  const { geo, endR, bend } = buildFallenLogGeo(length, r, 700 + v)
  const capA = new THREE.CircleGeometry(r, 14).rotateY(-Math.PI / 2).translate(0, r * 0.88, 0)
  const capB = new THREE.CircleGeometry(endR, 14).rotateY(Math.PI / 2).translate(length, r * 0.88, 0)
  // Centre the log on its middle so rotation spins it in place
  const shift = (g: THREE.BufferGeometry) => g.translate(-length / 2, 0, -bend * 0.5)
  return { bark: shift(geo), caps: shift(mergeGeos([capA, capB])) }
}

function stumpVariant(v: number) {
  const rng = seededRNG(800 + v)
  const height = 0.35 + rng() * 0.3
  const baseR = 0.22 + rng() * 0.14
  const topR = baseR * (0.75 + rng() * 0.15)
  const body = new THREE.LatheGeometry([
    new THREE.Vector2(baseR * 1.3, 0), new THREE.Vector2(baseR * 1.1, height * 0.15),
    new THREE.Vector2(baseR * 0.95, height * 0.5), new THREE.Vector2(topR, height),
  ], 12)
  remapBarkUV(body, false, height * 1.2, baseR)
  const top = new THREE.CircleGeometry(topR, 14).rotateX(-Math.PI / 2).translate(0, height, 0)
  return { bark: body, top }
}

function rockVariant(v: number) {
  const g = new THREE.DodecahedronGeometry(0.5, 1)
  const pos = g.attributes.position as THREE.BufferAttribute
  const rng = seededRNG(900 + v)
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i,
      pos.getX(i) + (rng() - 0.5) * 0.12,
      pos.getY(i) * 0.65 + (rng() - 0.5) * 0.07,
      pos.getZ(i) + (rng() - 0.5) * 0.12)
  }
  g.computeVertexNormals()
  return g
}

function mushroomVariant(v: number) {
  const rng = seededRNG(1000 + v)
  const stemH = 0.25 + rng() * 0.2
  const stemR = 0.04 + rng() * 0.02
  const capR = 0.14 + rng() * 0.1
  const pts: THREE.Vector2[] = []
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    pts.push(new THREE.Vector2(capR * Math.sin(t * Math.PI) * (1 + Math.sin(t * Math.PI * 0.5) * 0.3), t * capR * 0.9))
  }
  const cap = new THREE.LatheGeometry(pts, 14).translate(0, stemH * 0.85, 0)
  const stem = new THREE.LatheGeometry([
    new THREE.Vector2(stemR * 1.3, 0), new THREE.Vector2(stemR * 1.1, stemH * 0.3),
    new THREE.Vector2(stemR * 0.9, stemH * 0.7), new THREE.Vector2(stemR * 1.1, stemH),
  ], 10)
  const gills = new THREE.ConeGeometry(capR * 0.75, capR * 0.18, 12, 1, true).rotateX(Math.PI).translate(0, stemH * 0.86, 0)
  return { cap, stem, gills }
}

// ── Instancing helper ────────────────────────────────────────────────────────
function Instanced({ geo, mat, spots, tilt = 0, shadow = false }: {
  geo: THREE.BufferGeometry; mat: THREE.Material; spots: Spot[]; tilt?: number; shadow?: boolean
}) {
  const place = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return
    const o = new THREE.Object3D()
    const rng = seededRNG(spots.length * 7 + 3)
    spots.forEach((s, i) => {
      o.position.set(s.x, 0, s.z)
      o.rotation.set((rng() - 0.5) * tilt, s.rotY, (rng() - 0.5) * tilt)
      o.scale.setScalar(s.scale)
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }
  if (!spots.length) return null
  return <instancedMesh ref={place} args={[geo, mat, spots.length]} castShadow={shadow} receiveShadow />
}

/** Splits spots by variant and renders each part of each variant instanced. */
function ByVariant<T extends Record<string, THREE.BufferGeometry>>({ spots, variants, mats, tilt }: {
  spots: Spot[]; variants: T[]; mats: Record<keyof T, THREE.Material>; tilt?: number
}) {
  return (
    <>
      {variants.map((parts, v) => {
        const mine = spots.filter((s) => s.variant === v)
        return Object.keys(parts).map((k) => (
          <Instanced key={`${v}-${k}`} geo={parts[k]} mat={mats[k as keyof T]} spots={mine} tilt={tilt} />
        ))
      })}
    </>
  )
}

export default function OuterProps() {
  const layout = useMemo(makeLayout, [])
  const fernGltf = useGLTF(FERN_URL)

  const { geos, mats } = useMemo(() => {
    const fern = fernScan(fernGltf)
    const rockTex = rockTexture()
    const capTex = mushroomCapTexture()
    return {
      geos: {
        logs: [0, 1, 2].map(logVariant),
        stumps: [0, 1, 2].map(stumpVariant),
        rocks: [0, 1, 2].map((v) => ({ rock: rockVariant(v) })),
        mushrooms: [0, 1, 2].map(mushroomVariant),
        // The four scanned fern_02 plants
        ferns: [0, 1, 2, 3].map((v) => ({ fern: fern.geos[v % fern.geos.length] })),
      },
      mats: {
        // Same looks as FallenLog / Stump / Rock / Mushroom / Fern
        bark:  barkMaterial(LOG_BARK),
        end:   new THREE.MeshStandardMaterial({ color: '#2a1208', roughness: 1 }),
        rock:  new THREE.MeshStandardMaterial({ map: rockTex, color: '#2a2a28', roughness: 0.92, metalness: 0.05, bumpMap: rockTex, bumpScale: 0.3 }),
        cap:   new THREE.MeshStandardMaterial({ map: capTex, color: '#7a1515', roughness: 0.75 }),
        stem:  new THREE.MeshStandardMaterial({ color: '#c8b89a', roughness: 0.9 }),
        gills: new THREE.MeshStandardMaterial({ color: '#f0d8c0', roughness: 0.95, side: THREE.BackSide }),
        fern:  fern.mat,
      },
    }
  }, [fernGltf])

  return (
    <group>
      <ByVariant spots={layout.logs} variants={geos.logs} mats={{ bark: mats.bark, caps: mats.end }} />
      <ByVariant spots={layout.stumps} variants={geos.stumps} mats={{ bark: mats.bark, top: mats.end }} />
      <ByVariant spots={layout.rocks} variants={geos.rocks} mats={{ rock: mats.rock }} tilt={0.3} />
      <ByVariant spots={layout.mushrooms} variants={geos.mushrooms} mats={{ cap: mats.cap, stem: mats.stem, gills: mats.gills }} tilt={0.25} />
      <ByVariant spots={layout.ferns} variants={geos.ferns} mats={{ fern: mats.fern }} />
    </group>
  )
}
