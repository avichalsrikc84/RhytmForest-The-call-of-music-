import React, { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { seededRNG } from '../../utils/rng'
import { barkTexture, rockTexture } from '../../utils/textures'
import { useForestStore } from '../../store/useForestStore'
import { drumFire } from '../../world/rhythm'
import { useCraft } from '../../world/crafting'

let _barkTex: THREE.CanvasTexture | null = null
let _rockTex: THREE.CanvasTexture | null = null
function getBarkTex() { return (_barkTex ??= barkTexture()) }
function getRockTex() { return (_rockTex ??= rockTexture()) }

interface Props {
  position: [number, number, number]
}

function FlameLayer({ height, radius, color, speed, phase }: {
  height: number; radius: number; color: string; speed: number; phase: number
}) {
  const meshRef = useRef<THREE.Mesh>(null)

  // Irregular flame shape
  const geo = useMemo(() => {
    const g = new THREE.ConeGeometry(radius, height, 7, 4, true)
    const pos = g.attributes.position as THREE.BufferAttribute
    const rng = seededRNG(Math.floor(radius * 100))
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i)
      const t = (y + height / 2) / height
      pos.setX(i, pos.getX(i) + (rng() - 0.5) * radius * 0.4 * t)
      pos.setZ(i, pos.getZ(i) + (rng() - 0.5) * radius * 0.4 * t)
    }
    g.computeVertexNormals()
    return g
  }, [radius, height])

  useFrame((state) => {
    if (!meshRef.current) return
    const t = state.clock.elapsedTime
    meshRef.current.scale.x = 0.82 + Math.sin(t * speed + phase) * 0.14
    meshRef.current.scale.z = 0.82 + Math.cos(t * speed * 0.9 + phase) * 0.12
    // Flames leap higher with your drum combo, and jump on each hit
    const leap = 1 + drumFire.flare * 0.45 + drumFire.burst * 0.35 + drumFire.blaze * 0.7
    meshRef.current.scale.y = (0.88 + Math.sin(t * speed * 1.1 + phase * 1.3) * 0.14) * leap
    meshRef.current.position.y = (height / 2) * leap
    meshRef.current.rotation.y += 0.01
  })

  return (
    <mesh ref={meshRef} geometry={geo} position={[0, height / 2, 0]}>
      <meshBasicMaterial color={color} transparent opacity={0.88} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  )
}

export default function Campfire({ position }: Props) {
  const glowRef = useRef<THREE.PointLight>(null)
  const secondGlowRef = useRef<THREE.PointLight>(null)
  const emberGroupRef = useRef<THREE.Group>(null)

  const barkTex = useMemo(() => getBarkTex(), [])
  const rockTex = useMemo(() => getRockTex(), [])

  const embers = useMemo(() => {
    const rng = seededRNG(99)
    return Array.from({ length: 24 }, () => ({
      x: (rng() - 0.5) * 0.9,
      y: 0.1 + rng() * 0.4,
      z: (rng() - 0.5) * 0.9,
      speed: 0.25 + rng() * 0.55,
      phase: rng() * Math.PI * 2,
      size: 0.012 + rng() * 0.018,
      hue: 20 + rng() * 30,
    }))
  }, [])

  // Log geometries — real TubeGeometry bent logs
  const logs = useMemo(() => {
    return [
      { angle: 0,              len: 1.1, r: 0.07, seed: 1 },
      { angle: Math.PI * 0.6,  len: 1.0, r: 0.065, seed: 2 },
      { angle: Math.PI * 1.3,  len: 1.05, r: 0.06, seed: 3 },
    ].map((l) => {
      const rng = seededRNG(l.seed)
      const pts = [
        new THREE.Vector3(-l.len / 2, 0, 0),
        new THREE.Vector3(-l.len * 0.1, 0.03, 0),
        new THREE.Vector3(l.len / 2, 0, 0),
      ]
      const curve = new THREE.CatmullRomCurve3(pts)
      return {
        geo: new THREE.TubeGeometry(curve, 8, l.r, 7, false),
        angle: l.angle + rng() * 0.3,
        tilt: (rng() - 0.5) * 0.15,
      }
    })
  }, [])

  // Stone ring — irregular dodecahedrons
  const stones = useMemo(() => {
    const rng = seededRNG(77)
    return Array.from({ length: 10 }, (_, i) => {
      const angle = (i / 10) * Math.PI * 2 + rng() * 0.2
      const dist = 0.62 + (rng() - 0.5) * 0.1
      const geo = new THREE.DodecahedronGeometry(0.095 + rng() * 0.04, 0)
      const pos = geo.attributes.position as THREE.BufferAttribute
      for (let j = 0; j < pos.count; j++) {
        pos.setY(j, pos.getY(j) * 0.55)
      }
      geo.computeVertexNormals()
      return {
        x: Math.sin(angle) * dist,
        z: Math.cos(angle) * dist,
        rotY: rng() * Math.PI * 2,
        geo,
      }
    })
  }, [])


  useFrame((state) => {
    const { energy, isPlaying } = useForestStore.getState()
    const t = state.clock.elapsedTime
    // Energy-driven intensity — fires up when music is high energy
    const energyBoost = isPlaying ? energy : 0.4
    // Your drumming feeds the fire: it grows with your combo and leaps on every hit
    drumFire.burst *= 0.88
    // A fire bundle you threw on: a big, roaring blaze for a few minutes
    const blaze = Date.now() < useCraft.getState().blazeUntil ? 1 : 0
    drumFire.blaze = (drumFire.blaze ?? 0) + (blaze - (drumFire.blaze ?? 0)) * 0.02
    const drum = drumFire.flare * 1.4 + drumFire.burst * 1.3 + drumFire.blaze * 2.2
    if (glowRef.current) {
      glowRef.current.intensity = (1.4 + energyBoost * 1.4) + Math.sin(t * 6.3) * 0.5 + Math.cos(t * 9.1) * 0.25 + drum
    }
    if (secondGlowRef.current) {
      secondGlowRef.current.intensity = (0.4 + energyBoost * 0.5) + Math.sin(t * 4.1 + 1.2) * 0.3
    }
    if (emberGroupRef.current) {
      emberGroupRef.current.children.forEach((child, i) => {
        const e = embers[i]
        if (!e) return
        const phase = ((t * e.speed + e.phase) % 2.5)
        child.position.y = e.y + phase * 1.4
        child.position.x = e.x + Math.sin(t * 1.8 + e.phase) * 0.25
        child.position.z = e.z + Math.cos(t * 1.5 + e.phase * 0.7) * 0.2
        const alpha = Math.max(0, 1 - phase / 2)
        const mesh = child as THREE.Mesh
        const mat = mesh.material as THREE.MeshBasicMaterial
        if (mat.opacity !== undefined) mat.opacity = alpha
        const sc = (1 - phase / 3) * e.size
        child.scale.setScalar(Math.max(0, sc))
      })
    }
  })

  return (
    <group position={position}>
      {/* Stone ring */}
      {stones.map((s, i) => (
        <mesh key={i} geometry={s.geo} position={[s.x, 0.05, s.z]} rotation={[0, s.rotY, 0]} receiveShadow>
          <meshStandardMaterial map={rockTex} color="#252520" roughness={0.95} metalness={0.05} />
        </mesh>
      ))}

      {/* Ash bed */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <circleGeometry args={[0.52, 20]} />
        <meshStandardMaterial color="#1a1810" roughness={1} />
      </mesh>

      {/* Logs */}
      {logs.map((l, i) => (
        <group key={i} rotation={[l.tilt, l.angle, 0]}>
          <mesh geometry={l.geo} castShadow receiveShadow>
            <meshStandardMaterial
              map={barkTex}
              color="#1c0e06"
              roughness={0.97}
              bumpMap={barkTex}
              bumpScale={0.3}
            />
          </mesh>
          {/* Glowing ember end */}
          <mesh position={[0.52, 0, 0]}>
            <circleGeometry args={[l.geo.parameters?.radius ?? 0.07, 8]} />
            <meshBasicMaterial color="#ff4400" transparent opacity={0.7} />
          </mesh>
        </group>
      ))}

      {/* Flame layers — outer to inner */}
      <FlameLayer height={0.65} radius={0.26} color="#c43a00" speed={7.5} phase={0} />
      <FlameLayer height={0.72} radius={0.19} color="#e85d00" speed={9.1} phase={1.1} />
      <FlameLayer height={0.8}  radius={0.13} color="#ff9500" speed={11.3} phase={2.0} />
      <FlameLayer height={0.72} radius={0.08} color="#ffe066" speed={13.5} phase={0.5} />
      {/* Blue base */}
      <mesh position={[0, 0.06, 0]}>
        <sphereGeometry args={[0.09, 8, 6]} />
        <meshBasicMaterial color="#4080ff" transparent opacity={0.55} depthWrite={false} />
      </mesh>

      {/* Embers */}
      <group ref={emberGroupRef}>
        {embers.map((e, i) => (
          <mesh key={i} position={[e.x, e.y, e.z]}>
            <sphereGeometry args={[1, 4, 4]} />
            <meshBasicMaterial
              color={`hsl(${e.hue}, 95%, 65%)`}
              transparent
              opacity={0.9}
            />
          </mesh>
        ))}
      </group>

      {/* Primary fire light */}
      <pointLight ref={glowRef} position={[0, 0.9, 0]} color="#ff6a1a" intensity={1.8} distance={16} castShadow />
      {/* Secondary warm fill */}
      <pointLight ref={secondGlowRef} position={[0, 0.3, 0]} color="#ff3d00" intensity={0.6} distance={6} />

      {/* Ground heat glow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <circleGeometry args={[2.2, 32]} />
        <meshBasicMaterial color="#ff5500" transparent opacity={0.055} depthWrite={false} />
      </mesh>
    </group>
  )
}
