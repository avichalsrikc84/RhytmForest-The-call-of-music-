import React, { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { seededRNG } from '../../utils/rng'
import { useForestStore } from '../../store/useForestStore'
import { useGLTF } from '@react-three/drei'
import { fernScan, FERN_URL } from '../../world/realism'

interface FernProps {
  position: [number, number, number]
  scale?: number
  seed?: number
}

/**
 * Build all leaflets of a fern into a SINGLE merged BufferGeometry.
 * Visually identical to the old per-mesh approach — same positions,
 * same rotations, same sizes. But 1 draw call per fern instead of ~100.
 */
export function buildFernGeometry(scale: number, seed: number): THREE.BufferGeometry {
  const rng = seededRNG(seed)
  const frondCount = 5 + Math.floor(rng() * 4)
  const frondLen   = (0.4 + rng() * 0.3) * scale

  const rng2    = seededRNG(seed + 1)
  const fronds  = Array.from({ length: frondCount }, (_, i) => ({
    angle:  (i / frondCount) * Math.PI * 2 + rng2() * 0.4,
    length: frondLen * (0.8 + rng2() * 0.4),
    seed:   seed * 5 + i,
  }))

  const geometries: THREE.BufferGeometry[] = []
  const baseLeafGeo = new THREE.PlaneGeometry(1, 1, 1, 2)   // unit plane, scaled per leaflet

  for (const frond of fronds) {
    const frRng  = seededRNG(frond.seed)
    const count  = 8 + Math.floor(frRng() * 5)

    for (let i = 0; i < count; i++) {
      const t        = (i + 1) / (count + 1)
      const stemX    = Math.sin(frond.angle) * t * frond.length
      const stemZ    = Math.cos(frond.angle) * t * frond.length
      const stemY    = Math.sin(t * Math.PI * 0.6) * frond.length * 0.3
      const leafLen  = (1 - t) * frond.length * 0.28 + 0.04
      const leafW    = leafLen * 0.4
      const side     = i % 2 === 0 ? 1 : -1
      const leafAngle= frond.angle + side * Math.PI / 2.2 + (frRng() - 0.5) * 0.3

      // Clone, scale, then apply full transform as a matrix
      const clone = baseLeafGeo.clone()

      // Scale the positions in-place
      const pos = clone.attributes.position as THREE.BufferAttribute
      for (let v = 0; v < pos.count; v++) {
        pos.setX(v, pos.getX(v) * leafW)
        pos.setY(v, pos.getY(v) * leafLen)
      }
      clone.computeVertexNormals()

      // Apply rotation and translation via matrix
      const m = new THREE.Matrix4()
      m.makeRotationFromEuler(
        new THREE.Euler(-Math.PI / 2 + t * 0.6, leafAngle, t * 0.3)
      )
      m.setPosition(stemX, stemY, stemZ)
      clone.applyMatrix4(m)

      geometries.push(clone)
    }
  }

  baseLeafGeo.dispose()

  if (!geometries.length) return new THREE.BufferGeometry()

  // Merge all leaflets into one geometry
  const merged = mergeGeometries(geometries)
  geometries.forEach((g) => g.dispose())
  return merged
}

/** Minimal geometry merger — avoids importing BufferGeometryUtils */
function mergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Ensure every geo has index, normals, UVs before merging
  const ready = geos.map((g) => {
    if (!g.index) {
      const count = (g.attributes.position as THREE.BufferAttribute).count
      const idx = new Uint32Array(count)
      for (let i = 0; i < count; i++) idx[i] = i
      g.setIndex(new THREE.BufferAttribute(idx, 1))
    }
    if (!g.attributes.normal) g.computeVertexNormals()
    if (!g.attributes.uv) {
      const count = (g.attributes.position as THREE.BufferAttribute).count
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
    }
    return g
  })

  let totalVerts = 0
  let totalFaces = 0
  for (const g of ready) {
    totalVerts += (g.attributes.position as THREE.BufferAttribute).count
    totalFaces += (g.index!.count) / 3
  }

  const positions = new Float32Array(totalVerts * 3)
  const normals   = new Float32Array(totalVerts * 3)
  const uvs       = new Float32Array(totalVerts * 2)
  const indices   = new Uint32Array(totalFaces * 3)

  let vOffset = 0
  let iOffset = 0

  for (const g of ready) {
    const pos = g.attributes.position as THREE.BufferAttribute
    const nor = g.attributes.normal   as THREE.BufferAttribute
    const uv  = g.attributes.uv       as THREE.BufferAttribute
    const idx = g.index!

    for (let i = 0; i < pos.count; i++) {
      positions[(vOffset + i) * 3]     = pos.getX(i)
      positions[(vOffset + i) * 3 + 1] = pos.getY(i)
      positions[(vOffset + i) * 3 + 2] = pos.getZ(i)
      normals[(vOffset + i) * 3]       = nor.getX(i)
      normals[(vOffset + i) * 3 + 1]   = nor.getY(i)
      normals[(vOffset + i) * 3 + 2]   = nor.getZ(i)
      uvs[(vOffset + i) * 2]           = uv.getX(i)
      uvs[(vOffset + i) * 2 + 1]       = uv.getY(i)
    }
    for (let i = 0; i < idx.count; i++) {
      indices[iOffset + i] = idx.getX(i) + vOffset
    }
    vOffset += pos.count
    iOffset += idx.count
    g.dispose()
  }

  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  merged.setAttribute('normal',   new THREE.BufferAttribute(normals,   3))
  merged.setAttribute('uv',       new THREE.BufferAttribute(uvs,       2))
  merged.setIndex(new THREE.BufferAttribute(indices, 1))
  return merged
}

export function Fern({ position, scale = 1, seed = 1 }: FernProps) {
  const groupRef    = useRef<THREE.Group>(null)
  const swayOffset  = useMemo(() => position[0] * 0.5 + position[2] * 0.3, [position])

  // Photo-scanned fern (one of four plants), 1 draw call
  const gltf = useGLTF(FERN_URL)
  const { geo, mat } = useMemo(() => {
    const f = fernScan(gltf)
    return { geo: f.geos[seed % f.geos.length], mat: f.mat }
  }, [gltf, seed])
  const rotY = useMemo(() => seededRNG(seed + 3)() * Math.PI * 2, [seed])

  useFrame((state) => {
    const energy = useForestStore.getState().energy
    if (!groupRef.current) return
    const t    = state.clock.elapsedTime
    const sway = 0.02 + energy * 0.05
    groupRef.current.rotation.z = Math.sin(t * 1.4 + swayOffset) * sway
    groupRef.current.rotation.x = Math.sin(t * 1.1 + swayOffset * 0.8) * sway * 0.5
  })

  return (
    <group ref={groupRef} position={position}>
      <mesh geometry={geo} material={mat} rotation={[0, rotY, 0]} scale={scale * 1.15} castShadow receiveShadow />
    </group>
  )
}
