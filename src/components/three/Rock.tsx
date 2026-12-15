import React, { useMemo } from 'react'
import * as THREE from 'three'
import { seededRNG } from '../../utils/rng'
import { rockTexture } from '../../utils/textures'
import { terrainHeight } from '../../world/layout'

let _rockTex: THREE.CanvasTexture | null = null
function getRockTex() { return (_rockTex ??= rockTexture()) }

function distortGeo(geo: THREE.BufferGeometry, seed: number, amount: number) {
  const rng = seededRNG(seed)
  const pos = geo.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(
      i,
      pos.getX(i) + (rng() - 0.5) * amount,
      pos.getY(i) + (rng() - 0.5) * amount * 0.6,
      pos.getZ(i) + (rng() - 0.5) * amount,
    )
  }
  geo.computeVertexNormals()
  return geo
}

interface RockProps {
  position: [number, number, number]
  scale?: number
  seed?: number
}

export function Rock({ position, scale = 1, seed = 1 }: RockProps) {
  const tex = useMemo(() => getRockTex(), [])
  const rng = useMemo(() => seededRNG(seed), [seed])

  const geo = useMemo(() => {
    const base = new THREE.DodecahedronGeometry(0.5 * scale, 1)
    // Flatten slightly
    const pos = base.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, pos.getY(i) * 0.65)
    }
    distortGeo(base, seed, 0.12 * scale)
    return base
  }, [scale, seed])

  const rotY = useMemo(() => rng() * Math.PI * 2, [rng])
  const rotZ = useMemo(() => (rng() - 0.5) * 0.3, [rng])

  return (
    <mesh
      geometry={geo}
      position={position}
      rotation={[0, rotY, rotZ]}
      castShadow
      receiveShadow
    >
      <meshStandardMaterial
        map={tex}
        color="#2a2a28"
        roughness={0.92}
        metalness={0.05}
        bumpMap={tex}
        bumpScale={0.3}
      />
    </mesh>
  )
}

/** A cluster of 2-5 rocks */
export function RockCluster({ cx, cz, seed = 1 }: { cx: number; cz: number; seed?: number }) {
  const rocks = useMemo(() => {
    const rng = seededRNG(seed)
    const count = 2 + Math.floor(rng() * 4)
    return Array.from({ length: count }, (_, i) => ({
      x: cx + (rng() - 0.5) * 1.6,
      z: cz + (rng() - 0.5) * 1.6,
      y: 0,
      scale: 0.2 + rng() * 0.55,
      seed: seed * 10 + i,
    }))
  }, [cx, cz, seed])

  return (
    <>
      {rocks.map((r, i) => (
        <Rock key={i} position={[r.x, terrainHeight(r.x, r.z), r.z]} scale={r.scale} seed={r.seed} />
      ))}
    </>
  )
}
