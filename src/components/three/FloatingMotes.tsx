import React, { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

export default function FloatingMotes() {
  const meshRef = useRef<THREE.InstancedMesh>(null)
  const COUNT = 60
  const dummy = useMemo(() => new THREE.Object3D(), [])

  const data = useMemo(() => {
    const rng = seeded(77)
    return Array.from({ length: COUNT }, () => ({
      x: (rng() - 0.5) * 24,
      y: rng() * 6,
      z: (rng() - 0.5) * 16,
      vy: 0.015 + rng() * 0.02,
      vx: (rng() - 0.5) * 0.008,
      phase: rng() * Math.PI * 2,
      size: 0.015 + rng() * 0.025,
      maxY: 5 + rng() * 4,
    }))
  }, [])

  useFrame((state) => {
    if (!meshRef.current) return
    const t = state.clock.elapsedTime
    for (let i = 0; i < COUNT; i++) {
      const d = data[i]
      const timeOffset = (t * d.vy + d.phase) % 1
      const y = d.y + timeOffset * d.maxY
      const x = d.x + Math.sin(t * 0.3 + d.phase) * 1.5

      dummy.position.set(x, y % (d.maxY + d.y), d.z)
      dummy.scale.setScalar(d.size)
      dummy.updateMatrix()
      meshRef.current.setMatrixAt(i, dummy.matrix)
    }
    meshRef.current.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, COUNT]}>
      <sphereGeometry args={[1, 4, 4]} />
      <meshBasicMaterial color="#c8f0d8" transparent opacity={0.35} depthWrite={false} />
    </instancedMesh>
  )
}

function seeded(seed: number) {
  return function () {
    seed = (seed * 16807 + 0) % 2147483647
    return (seed - 1) / 2147483646
  }
}
