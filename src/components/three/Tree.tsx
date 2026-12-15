import React, { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useForestStore } from '../../store/useForestStore'
import { seededRNG } from '../../utils/rng'
import { barkTexture, leafTexture } from '../../utils/textures'
import { barkMaterial, buildLeafCluster, leafMaterial, leafWind, remapBarkUV } from '../../world/realism'

// Scanned bark and leaf tints for the three tree variants
export const REAL_PALETTE = [
  { bark: '#948576', leaf: '#f2f6e8' },
  { bark: '#87796c', leaf: '#dfeccf' },
  { bark: '#9a8b7a', leaf: '#e8efd6' },
]

interface TreeProps {
  position: [number, number, number]
  scale: number
  variant: number
}

let _barkTex: THREE.CanvasTexture | null = null
let _leafTex: THREE.CanvasTexture | null = null
export function getBarkTex() { return (_barkTex ??= barkTexture()) }
export function getLeafTex() { return (_leafTex ??= leafTexture()) }

export function buildTrunkGeo(rng: () => number, height: number, baseR: number): THREE.LatheGeometry {
  const points: THREE.Vector2[] = []
  for (let i = 0; i <= 10; i++) {
    const t = i / 10
    let r = baseR
    if (t < 0.1)       r = baseR * (1.8 - t * 8)
    else if (t < 0.5)  r = baseR * (1 - t * 0.4)
    else                r = baseR * (0.55 - t * 0.1)
    r = Math.max(r, baseR * 0.08) + (rng() - 0.5) * baseR * 0.08
    points.push(new THREE.Vector2(r, t * height))
  }
  const g = new THREE.LatheGeometry(points, 12)
  remapBarkUV(g, false, height, baseR * 1.15)
  return g
}

export function buildBranchGeo(length: number, baseR: number): THREE.TubeGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(length * 0.3, length * 0.15, 0),
    new THREE.Vector3(length * 0.7, length * 0.3, length * 0.1),
    new THREE.Vector3(length, length * 0.4, 0),
  ])
  const g = new THREE.TubeGeometry(curve, 8, baseR, 6, false)
  remapBarkUV(g, true, length * 1.1, baseR)
  return g
}

/**
 * Build all icosahedron blobs for one canopy cluster into ONE merged geometry.
 * Visually identical — same 7 blobs + 1 inner fill, same positions/sizes.
 * Was 8 draw calls per cluster → now 1.
 */
export function buildCanopyGeo(position: THREE.Vector3, radius: number, rng: () => number, detail = 2): THREE.BufferGeometry {
  const icoBase = new THREE.IcosahedronGeometry(1, detail)
  const sphBase = new THREE.SphereGeometry(1, 8, 6)
  const geos: THREE.BufferGeometry[] = []

  // 7 blob icosahedrons
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2 + rng() * 0.5
    const dist  = radius * (0.3 + rng() * 0.5)
    const dy    = (rng() - 0.4) * radius * 0.6
    const r     = radius * (0.55 + rng() * 0.45)
    const rotX  = rng() * Math.PI
    const rotY  = rng() * Math.PI
    const rotZ  = rng() * Math.PI

    const clone = icoBase.clone()
    const m = new THREE.Matrix4()
    m.makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ))
    m.scale(new THREE.Vector3(r, r, r))
    m.setPosition(
      position.x + Math.sin(angle) * dist,
      position.y + dy,
      position.z + Math.cos(angle) * dist
    )
    clone.applyMatrix4(m)
    geos.push(clone)
  }

  // Inner fill sphere
  const inner = sphBase.clone()
  const mi = new THREE.Matrix4()
  mi.scale(new THREE.Vector3(radius * 0.65, radius * 0.65, radius * 0.65))
  mi.setPosition(position.x, position.y, position.z)
  inner.applyMatrix4(mi)
  geos.push(inner)

  icoBase.dispose()
  sphBase.dispose()

  return mergeGeos(geos)
}

export function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Convert any non-indexed geo to indexed first, ensure normals & UVs exist
  const ready = geos.map((g) => {
    // Ensure it has an index
    if (!g.index) {
      const count = (g.attributes.position as THREE.BufferAttribute).count
      const idx = new Uint32Array(count)
      for (let i = 0; i < count; i++) idx[i] = i
      g.setIndex(new THREE.BufferAttribute(idx, 1))
    }
    // Ensure normals
    if (!g.attributes.normal) g.computeVertexNormals()
    // Ensure UVs (fill with zeros if missing — canopy doesn't need precise UVs)
    if (!g.attributes.uv) {
      const count = (g.attributes.position as THREE.BufferAttribute).count
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
    }
    return g
  })

  let totalV = 0, totalI = 0
  for (const g of ready) {
    totalV += (g.attributes.position as THREE.BufferAttribute).count
    totalI += g.index!.count
  }

  const positions = new Float32Array(totalV * 3)
  const normals   = new Float32Array(totalV * 3)
  const uvs       = new Float32Array(totalV * 2)
  const indices   = new Uint32Array(totalI)
  let vo = 0, io = 0

  for (const g of ready) {
    const p  = g.attributes.position as THREE.BufferAttribute
    const n  = g.attributes.normal   as THREE.BufferAttribute
    const u  = g.attributes.uv       as THREE.BufferAttribute
    const ix = g.index!
    for (let i = 0; i < p.count; i++) {
      positions[(vo+i)*3]   = p.getX(i); positions[(vo+i)*3+1] = p.getY(i); positions[(vo+i)*3+2] = p.getZ(i)
      normals[(vo+i)*3]     = n.getX(i); normals[(vo+i)*3+1]   = n.getY(i); normals[(vo+i)*3+2]   = n.getZ(i)
      uvs[(vo+i)*2]         = u.getX(i); uvs[(vo+i)*2+1]       = u.getY(i)
    }
    for (let i = 0; i < ix.count; i++) indices[io+i] = ix.getX(i) + vo
    vo += p.count; io += ix.count
    g.dispose()
  }

  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  out.setAttribute('normal',   new THREE.BufferAttribute(normals,   3))
  out.setAttribute('uv',       new THREE.BufferAttribute(uvs,       2))
  out.setIndex(new THREE.BufferAttribute(indices, 1))
  return out
}

export default function Tree({ position, scale, variant }: TreeProps) {
  const groupRef   = useRef<THREE.Group>(null)
  const swayOffset = useMemo(() => position[0] * 0.31 + position[2] * 0.19, [position])

  const pal = REAL_PALETTE[variant % 3]

  const height = 3.2 * scale
  const baseR  = 0.18 * scale

  const barkMat   = useMemo(() => barkMaterial(pal.bark), [pal])
  const leafMat   = useMemo(() => leafMaterial(pal.leaf), [pal])

  const rng        = useMemo(() => seededRNG(variant * 100 + Math.floor(position[0]*10) + Math.floor(position[2]*10)), [variant, position])

  const branchData = useMemo(() => [
    { y: height * 0.45, rotY: rng() * Math.PI * 2, tipX: scale * 1.2, tipY: scale * 0.3 },
    { y: height * 0.60, rotY: rng() * Math.PI * 2, tipX: scale * 0.95, tipY: scale * 0.3 },
    { y: height * 0.75, rotY: rng() * Math.PI * 2, tipX: scale * 1.2, tipY: scale * 0.3 },
  ], [height, scale, rng])

  // Trunk and its three branches as ONE geometry (it was four draw calls per tree, and four more for the shadows)
  const barkGeo = useMemo(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
    const parts: THREE.BufferGeometry[] = [buildTrunkGeo(seededRNG(variant * 7 + 3), height, baseR)]
    branchData.forEach((b, i) => {
      const g = i % 2 === 0 ? buildBranchGeo(scale * 1.4, baseR * 0.4) : buildBranchGeo(scale * 1.1, baseR * 0.3)
      m.compose(new THREE.Vector3(0, b.y, 0), q.setFromAxisAngle(up, b.rotY), new THREE.Vector3(1, 1, 1))
      parts.push(g.applyMatrix4(m))
    })
    return mergeGeos(parts)
  }, [variant, height, baseR, scale, branchData])

  // The whole leafy crown (branch tips + top + middle) as one geometry: 1 draw call
  const crownGeo = useMemo(() => {
    const r = seededRNG(variant * 13 + Math.floor(scale * 10) + Math.floor(position[0] * 7))
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const parts = branchData.map((b) => {
      const g = buildLeafCluster(new THREE.Vector3(b.tipX, b.tipY, 0), scale * 0.68, r)
      m.compose(new THREE.Vector3(0, b.y, 0), q.setFromAxisAngle(up, b.rotY), new THREE.Vector3(1, 1, 1))
      return g.applyMatrix4(m)
    })
    parts.push(buildLeafCluster(new THREE.Vector3(0, height * 0.88, 0), scale * 1.4, r))
    parts.push(buildLeafCluster(new THREE.Vector3(scale * 0.3, height * 0.65, 0), scale * 1.0, r))
    return mergeGeos(parts)
  }, [variant, scale, height, branchData, position])

  useFrame((state) => {
    const energy = useForestStore.getState().energy
    if (!groupRef.current) return
    const t = state.clock.elapsedTime
    if (leafWind.last !== t) {       // once per frame, however many trees
      leafWind.value += Math.min(0.1, t - leafWind.last) * (1 + energy * 0.8)
      leafWind.last = t
    }
    const s = 0.012 + energy * 0.025
    groupRef.current.rotation.z = Math.sin(t * 0.55 + swayOffset) * s
    groupRef.current.rotation.x = Math.sin(t * 0.35 + swayOffset * 1.3) * s * 0.4
  })

  return (
    <group ref={groupRef} position={position}>
      {/* Trunk and branches */}
      <mesh geometry={barkGeo} material={barkMat} castShadow receiveShadow />

      {/* Leafy crown — real leaf photos on alpha-cut cards */}
      <mesh geometry={crownGeo} material={leafMat} castShadow receiveShadow />
    </group>
  )
}
