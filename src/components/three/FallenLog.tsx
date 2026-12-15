import React, { useMemo } from 'react'
import * as THREE from 'three'
import { seededRNG } from '../../utils/rng'
import { barkTexture } from '../../utils/textures'
import { barkMaterial, remapBarkUV } from '../../world/realism'

/** Damp, older bark tint for wood lying on the forest floor. */
export const LOG_BARK = '#7f7062'

let _barkTex: THREE.CanvasTexture | null = null
export function getLogBarkTex() { return (_barkTex ??= barkTexture()) }

interface FallenLogProps {
  position: [number, number, number]
  rotY?: number
  scale?: number
  seed?: number
}

/** Size of a fallen log for a seed and scale (shared with the instanced outer-forest logs). */
export function fallenLogSize(seed: number, scale: number) {
  const rng = seededRNG(seed)
  return { length: (1.8 + rng() * 2.2) * scale, r: (0.14 + rng() * 0.1) * scale }
}

/**
 * A log lying along local +X from 0 to `length`, resting on y = 0.
 * It bends sideways (not up), so it lies along the ground instead of arching
 * above it, and it sinks a few centimetres into the leaf litter.
 */
export function buildFallenLogGeo(length: number, r: number, seed: number) {
  const rng = seededRNG(seed + 50)
  const N = 8
  const bend = (rng() - 0.5) * 0.12 * length
  const pts = Array.from({ length: N + 1 }, (_, i) => {
    const t = i / N
    return new THREE.Vector3(t * length, 0, Math.sin(t * Math.PI) * bend + (rng() - 0.5) * 0.03)
  })
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r, 14, false)
  // Taper toward the top end and add a little irregularity
  const pos = g.attributes.position as THREE.BufferAttribute
  const p1 = rng() * 10
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const t = Math.min(1, Math.max(0, x / length))
    const k = 1 - t * 0.18 + Math.sin(t * 9 + p1) * 0.025
    // scale the radial offset from the centre line
    const cz = Math.sin(t * Math.PI) * bend
    pos.setY(i, y * k)
    pos.setZ(i, cz + (z - cz) * k)
  }
  g.computeVertexNormals()
  remapBarkUV(g, true, length, r)
  // Rest on the ground, settled ~12% into the soil
  g.translate(0, r * 0.88, 0)
  return { geo: g, endR: r * 0.82, bend }
}

export function FallenLog({ position, rotY = 0, scale = 1, seed = 1 }: FallenLogProps) {
  const barkMat = useMemo(() => barkMaterial(LOG_BARK), [])
  const { length, r } = useMemo(() => fallenLogSize(seed, scale), [seed, scale])
  const { geo, endR } = useMemo(() => buildFallenLogGeo(length, r, seed), [length, r, seed])
  const capA = useMemo(() => new THREE.CircleGeometry(r, 14), [r])
  const capB = useMemo(() => new THREE.CircleGeometry(endR, 14), [endR])

  return (
    <group position={position} rotation={[0, rotY, 0]}>
      <mesh geometry={geo} material={barkMat} castShadow receiveShadow />
      {/* Cut ends with growth rings */}
      <group position={[0, r * 0.88, 0]}>
        <mesh geometry={capA} rotation={[0, -Math.PI / 2, 0]}>
          <meshStandardMaterial color="#2a1208" roughness={1} />
        </mesh>
        {[0.3, 0.55, 0.75, 0.9].map((f, i) => (
          <mesh key={i} position={[-0.002, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
            <ringGeometry args={[r * f - 0.005, r * f, 14]} />
            <meshBasicMaterial color="#3d1a0a" transparent opacity={0.6} />
          </mesh>
        ))}
      </group>
      <mesh geometry={capB} position={[length, r * 0.88, 0]} rotation={[0, Math.PI / 2, 0]}>
        <meshStandardMaterial color="#2a1208" roughness={1} />
      </mesh>
    </group>
  )
}
