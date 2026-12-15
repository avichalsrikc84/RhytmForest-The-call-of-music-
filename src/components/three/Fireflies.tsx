import React, { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useForestStore } from '../../store/useForestStore'
import { daylight } from '../../world/timeOfDay'
import { keepOutOfCabin } from './Creatures'

export default function Fireflies() {
  const meshRef = useRef<THREE.InstancedMesh>(null)
  const COUNT   = 80

  const data = useMemo(() => {
    const rng = seeded(55)
    return Array.from({ length: COUNT }, () => ({
      x:          (rng() - 0.5) * 28,
      y:           0.3 + rng() * 4,
      z:          (rng() - 0.5) * 20 - 2,
      speedX:     (rng() - 0.5) * 0.6,
      speedY:     (rng() - 0.5) * 0.3,
      speedZ:     (rng() - 0.5) * 0.4,
      phase:       rng() * Math.PI * 2,
      blinkSpeed:  1.5 + rng() * 3,
      hue:         90 + rng() * 70,
    }))
  }, [])

  const dummy  = useMemo(() => new THREE.Object3D(), [])
  const colors = useMemo(() => new Float32Array(COUNT * 3), [])

  // Pre-compute base RGB per firefly — only hue varies, saturation/lightness fixed
  const baseColors = useMemo(() => {
    const col = new THREE.Color()
    return data.map((d) => {
      col.setHSL(d.hue / 360, 0.85, 0.65)
      return { r: col.r, g: col.g, b: col.b }
    })
  }, [data])

  useFrame((state) => {
    const energy = useForestStore.getState().energy
    if (!meshRef.current) return
    const t = state.clock.elapsedTime

    for (let i = 0; i < COUNT; i++) {
      const d     = data[i]
      const bc    = baseColors[i]
      const blink = (Math.sin(t * d.blinkSpeed + d.phase) + 1) / 2
      // Fireflies only come out after sunset
      const scale = blink * (0.04 + energy * 0.03) * daylight.fireflies

      dummy.position.set(
        d.x + Math.sin(t * d.speedX * 0.5 + d.phase) * 3,
        d.y + Math.sin(t * d.speedY * 0.7 + d.phase * 1.3) * 1.5,
        d.z + Math.cos(t * d.speedZ * 0.5 + d.phase * 0.8) * 2
      )
      // Never inside the cabin
      keepOutOfCabin(dummy.position)
      dummy.scale.setScalar(scale)
      dummy.updateMatrix()
      meshRef.current.setMatrixAt(i, dummy.matrix)

      // Multiply pre-computed colour by blink — no object allocation
      colors[i * 3]     = bc.r * blink
      colors[i * 3 + 1] = bc.g * blink
      colors[i * 3 + 2] = bc.b * blink
    }

    meshRef.current.instanceMatrix.needsUpdate = true
    if (meshRef.current.instanceColor) {
      meshRef.current.instanceColor.needsUpdate = true
    }
  })

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, COUNT]}>
      <sphereGeometry args={[1, 6, 6]} />
      <meshBasicMaterial vertexColors />
    </instancedMesh>
  )
}

function seeded(seed: number) {
  return function () {
    seed = (seed * 16807 + 0) % 2147483647
    return (seed - 1) / 2147483646
  }
}
