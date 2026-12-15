import React, { useMemo } from 'react'
import * as THREE from 'three'
import { seededRNG } from '../../utils/rng'
import { barkMaterial, remapBarkUV } from '../../world/realism'
import { LOG_BARK } from './FallenLog'

interface StumpProps {
  position: [number, number, number]
  scale?: number
  seed?: number
}

export function Stump({ position, scale = 1, seed = 1 }: StumpProps) {
  const barkMat = useMemo(() => barkMaterial(LOG_BARK), [])
  const rng = useMemo(() => seededRNG(seed), [seed])

  const height = (0.35 + rng() * 0.3) * scale
  const baseR = (0.22 + rng() * 0.14) * scale
  const topR = baseR * (0.75 + rng() * 0.15)
  const rotY = rng() * Math.PI * 2

  const stumpGeo = useMemo(() => {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(baseR * 1.3, 0),
      new THREE.Vector2(baseR * 1.1, height * 0.15),
      new THREE.Vector2(baseR * 0.95, height * 0.5),
      new THREE.Vector2(topR, height),
    ]
    return remapBarkUV(new THREE.LatheGeometry(pts, 12), false, height * 1.2, baseR)
  }, [baseR, topR, height])

  // Concentric ring cap
  const capGeo = useMemo(() => new THREE.CircleGeometry(topR, 12), [topR])

  return (
    <group position={position} rotation={[0, rotY, 0]}>
      <mesh geometry={stumpGeo} material={barkMat} castShadow receiveShadow />
      {/* Top face */}
      <mesh geometry={capGeo} position={[0, height, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <meshStandardMaterial color="#2a1208" roughness={1} />
      </mesh>
      {/* Tree rings */}
      {[0.25, 0.5, 0.72, 0.88].map((f, i) => (
        <mesh key={i} position={[0, height + 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[topR * f - 0.004, topR * f + 0.002, 12]} />
          <meshBasicMaterial color="#3d1a0a" transparent opacity={0.7} />
        </mesh>
      ))}
      {/* Moss on top */}
      <mesh position={[0, height + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[topR * 0.6, 10]} />
        <meshStandardMaterial color="#1f4a28" roughness={1} transparent opacity={0.65} />
      </mesh>
    </group>
  )
}
