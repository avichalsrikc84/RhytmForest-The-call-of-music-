import React, { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { useForestStore } from '../../store/useForestStore'
import { seededRNG } from '../../utils/rng'
import { terrainHeight, MYSTIC_TREE_XZ } from '../../world/layout'
import { barkMaterial, buildLeafCluster, leafMaterial, remapBarkUV } from '../../world/realism'
import { mergeGeos } from './Tree'
import { night } from '../../world/night'

/** Old, dark scanned bark for the ancient tree */
const MYSTIC_BARK = '#6f6156'

/** Golden-tinted real leaves that glow softly (own material, so the pulse is its own) */
function goldLeaves() {
  const m = leafMaterial('#ffe28e')
  m.emissive.set('#c8a200')
  m.emissiveIntensity = 0.2
  return m
}

/** Glowing rune disc on the trunk */
function RuneDisc({ y, radius, phase }: { y: number; radius: number; phase: number }) {
  const meshRef = useRef<THREE.Mesh>(null)
  useFrame((state) => {
    if (!meshRef.current) return
    const t = state.clock.elapsedTime
    const mat = meshRef.current.material as THREE.MeshBasicMaterial
    mat.opacity = 0.35 + Math.sin(t * 1.4 + phase) * 0.3
    meshRef.current.rotation.y = t * 0.25 + phase
  })
  return (
    <mesh ref={meshRef} position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[radius - 0.04, radius, 48]} />
      <meshBasicMaterial color="#ffe066" transparent opacity={0.5} depthWrite={false} />
    </mesh>
  )
}

/** Floating rune symbol */
function RuneGlyph({ position, phase }: { position: [number, number, number]; phase: number }) {
  const meshRef = useRef<THREE.Mesh>(null)
  useFrame((state) => {
    if (!meshRef.current) return
    const t = state.clock.elapsedTime
    meshRef.current.position.y = position[1] + Math.sin(t * 0.9 + phase) * 0.12
    const mat = meshRef.current.material as THREE.MeshBasicMaterial
    mat.opacity = 0.4 + Math.sin(t * 1.1 + phase) * 0.35
  })
  return (
    <mesh ref={meshRef} position={position}>
      <planeGeometry args={[0.22, 0.22]} />
      <meshBasicMaterial color="#ffd700" transparent opacity={0.6} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  )
}

/** Golden leaf cluster — canopy blob with golden tint */
function GoldenCanopyBlob({ position, radius, phase }: {
  position: [number, number, number]; radius: number; phase: number
}) {
  const meshRef = useRef<THREE.Mesh>(null)
  useFrame((state) => {
    if (!meshRef.current) return
    const t = state.clock.elapsedTime
    meshRef.current.scale.setScalar(1 + Math.sin(t * 0.7 + phase) * 0.04)
    const mat = meshRef.current.material as THREE.MeshStandardMaterial
    mat.emissiveIntensity = 0.18 + Math.sin(t * 1.2 + phase) * 0.1
  })
  return (
    <mesh ref={meshRef} position={position} castShadow>
      <icosahedronGeometry args={[radius, 2]} />
      <meshStandardMaterial
        color="#1a3a1a"
        emissive="#c8a200"
        emissiveIntensity={0.2}
        roughness={0.8}
      />
    </mesh>
  )
}

/** Falling golden music notes from sky */
function FallingNotes({ active }: { active: boolean }) {
  const groupRef = useRef<THREE.Group>(null)
  const COUNT = 28
  const rng = useMemo(() => seededRNG(888), [])

  const notes = useMemo(() => Array.from({ length: COUNT }, (_, i) => ({
    x:     (rng() - 0.5) * 14,
    startY: 22 + rng() * 10,
    z:     (rng() - 0.5) * 10,
    speed: 2.5 + rng() * 3,
    phase: rng() * Math.PI * 2,
    size:  0.12 + rng() * 0.14,
    rot:   rng() * Math.PI * 2,
  })), [])

  useFrame((state) => {
    if (!groupRef.current || !active) return
    const t = state.clock.elapsedTime
    groupRef.current.children.forEach((child, i) => {
      const n = notes[i]
      if (!n) return
      const elapsed = ((t * n.speed * 0.5 + n.phase) % 3)
      child.position.y = n.startY - elapsed * 12
      child.position.x = n.x + Math.sin(t * 0.8 + n.phase) * 0.6
      child.rotation.z = n.rot + t * 0.5
      const alpha = elapsed < 2.5 ? Math.min(1, elapsed * 2) * (1 - elapsed / 3) : 0
      const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial
      if (mat) mat.opacity = alpha
    })
  })

  if (!active) return null

  return (
    <group ref={groupRef}>
      {notes.map((n, i) => (
        <mesh key={i} position={[n.x, n.startY, n.z]}>
          <planeGeometry args={[n.size, n.size * 1.3]} />
          <meshBasicMaterial color="#ffd700" transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  )
}

/** Root buttress */
function RootButtress({ angle, length, width }: { angle: number; length: number; width: number }) {
  const geo = useMemo(() => {
    const shape = new THREE.Shape()
    shape.moveTo(0, 0)
    shape.lineTo(width, 0)
    shape.quadraticCurveTo(width * 0.6, length * 0.5, width * 0.3, length)
    shape.lineTo(0, length)
    shape.quadraticCurveTo(width * 0.2, length * 0.5, 0, 0)
    const extrudeSettings = { depth: 0.18, bevelEnabled: true, bevelSize: 0.04, bevelSegments: 2 }
    return new THREE.ExtrudeGeometry(shape, extrudeSettings)
  }, [length, width])

  const bark = useMemo(() => barkMaterial(MYSTIC_BARK), [])

  return (
    <group rotation={[0, angle, 0]} position={[0, 0, 0]}>
      <mesh geometry={geo} material={bark} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} castShadow receiveShadow />
    </group>
  )
}

export default function MysticTree() {
  const trunkTopRef   = useRef<THREE.Mesh>(null)
  const glowOrbRef    = useRef<THREE.Mesh>(null)
  const crownLight    = useRef<THREE.PointLight>(null)
  const rootLight     = useRef<THREE.PointLight>(null)
  const birdPhase     = useForestStore((s) => s.birdPhase)
  const birdSongTitle = useForestStore((s) => s.birdSongTitle)
  const bark          = useMemo(() => barkMaterial(MYSTIC_BARK), [])
  const leaves        = useMemo(goldLeaves, [])

  const isActive   = birdPhase === 'perched' || birdPhase === 'song_descending'
  const notesActive = birdPhase === 'song_descending'

  // Tree dimensions — large, ancient
  const H = 11       // trunk height
  const BR = 0.55    // base radius

  // Trunk — multi-segment lathe with deep gnarls
  const trunkGeo = useMemo(() => {
    const rng = seededRNG(7777)
    const pts: THREE.Vector2[] = []
    const segs = 18
    for (let i = 0; i <= segs; i++) {
      const t = i / segs
      let r = BR
      if (t < 0.08) r = BR * (2.6 - t * 20)          // big root flare
      else if (t < 0.35) r = BR * (1.1 - t * 0.5)
      else r = BR * (0.6 - t * 0.18)
      r = Math.max(r, BR * 0.12)
      r += (rng() - 0.5) * 0.06
      pts.push(new THREE.Vector2(r, t * H))
    }
    return remapBarkUV(new THREE.LatheGeometry(pts, 14), false, H, BR * 1.3)
  }, [])

  // Main branches — 5 thick twisted arms
  const branches = useMemo(() => {
    const rng = seededRNG(9999)
    return Array.from({ length: 5 }, (_, i) => {
      const angle = (i / 5) * Math.PI * 2 + rng() * 0.3
      const startY = H * (0.42 + rng() * 0.2)
      const len    = 2.8 + rng() * 2.2
      const pts    = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(Math.sin(angle) * len * 0.4, len * 0.25 + rng() * 0.4, Math.cos(angle) * len * 0.4),
        new THREE.Vector3(Math.sin(angle) * len * 0.75, len * 0.45 + rng() * 0.3, Math.cos(angle) * len * 0.75),
        new THREE.Vector3(Math.sin(angle) * len, len * 0.55 + rng() * 0.4, Math.cos(angle) * len),
      ]
      const r = BR * (0.28 - i * 0.02)
      return {
        geo: remapBarkUV(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, Math.max(r, 0.08), 7, false), true, len * 1.2, Math.max(r, 0.08)),
        startY,
        tipX: Math.sin(angle) * len,
        tipY: startY + len * 0.55,
        tipZ: Math.cos(angle) * len,
      }
    })
  }, [])

  // Canopy blobs
  const canopyBlobs = useMemo(() => {
    const rng = seededRNG(5555)
    return Array.from({ length: 18 }, () => ({
      x:  (rng() - 0.5) * 9,
      y:  H * 0.6 + rng() * H * 0.5,
      z:  (rng() - 0.5) * 9,
      r:  0.9 + rng() * 1.4,
      ph: rng() * Math.PI * 2,
    }))
  }, [])

  // The whole golden crown (branch tips + canopy cloud) as one leaf-card mesh
  const crownGeo = useMemo(() => {
    const rng = seededRNG(6060)
    const parts = branches.map((b, i) =>
      buildLeafCluster(new THREE.Vector3(b.tipX, b.tipY, b.tipZ), (1.1 + i * 0.15) * 1.3, rng))
    for (const b of canopyBlobs) parts.push(buildLeafCluster(new THREE.Vector3(b.x, b.y, b.z), b.r * 1.3, rng))
    return mergeGeos(parts)
  }, [branches, canopyBlobs])

  // Root buttresses
  const buttresses = useMemo(() => Array.from({ length: 7 }, (_, i) => ({
    angle: (i / 7) * Math.PI * 2,
    length: 1.6 + (i % 3) * 0.4,
    width: 0.35 + (i % 2) * 0.15,
  })), [])

  // Rune rings on trunk
  const runeRings = useMemo(() => [
    { y: H * 0.15, radius: BR * 1.3, phase: 0 },
    { y: H * 0.32, radius: BR * 0.95, phase: 1.1 },
    { y: H * 0.52, radius: BR * 0.72, phase: 2.3 },
  ], [])

  // Floating glyphs
  const glyphs = useMemo(() => {
    const rng = seededRNG(4444)
    return Array.from({ length: 8 }, (_, i) => {
      const angle = (i / 8) * Math.PI * 2
      const r = BR * (1.5 + rng() * 2)
      const y = H * (0.1 + rng() * 0.5)
      return {
        position: [Math.sin(angle) * r, y, Math.cos(angle) * r] as [number, number, number],
        phase: rng() * Math.PI * 2,
      }
    })
  }, [])

  useFrame((state) => {
    const t = state.clock.elapsedTime
    // The ritual makes the whole tree blaze gold (night.ritual goes past 1 at the end)
    const rit = night.ritual
    leaves.emissiveIntensity = 0.18 + Math.sin(t * 1.2) * 0.08 + (isActive ? 0.12 : 0) + Math.min(1.4, rit * 0.7) * (1 + Math.sin(t * 6) * 0.1)
    if (rootLight.current) rootLight.current.intensity = Math.min(1.5, rit) * 5 * (1 + Math.sin(t * 5) * 0.12)
    if (crownLight.current) crownLight.current.intensity = (isActive ? 3.5 : 0.8) + Math.min(1.5, rit) * 3.5
    // Glow orb at crown pulses
    if (glowOrbRef.current) {
      glowOrbRef.current.scale.setScalar(1 + Math.sin(t * 1.2) * 0.08)
      const mat = glowOrbRef.current.material as THREE.MeshBasicMaterial
      mat.opacity = (isActive ? 0.65 : 0.3) + Math.sin(t * 1.5) * 0.15
    }
  })

  // Position — back-left of scene, dominating the horizon
  const POS: [number, number, number] = [MYSTIC_TREE_XZ.x, terrainHeight(MYSTIC_TREE_XZ.x, MYSTIC_TREE_XZ.z), MYSTIC_TREE_XZ.z]

  return (
    <group position={POS}>
      {/* Root buttresses */}
      {buttresses.map((b, i) => (
        <RootButtress key={i} angle={b.angle} length={b.length} width={b.width} />
      ))}

      {/* Main trunk */}
      <mesh geometry={trunkGeo} material={bark} castShadow receiveShadow />

      {/* Branches */}
      {branches.map((b, i) => (
        <group key={i} position={[0, b.startY, 0]}>
          <mesh geometry={b.geo} material={bark} castShadow />
        </group>
      ))}

      {/* Golden crown — real leaf photos on alpha-cut cards, one draw call */}
      <mesh geometry={crownGeo} material={leaves} castShadow receiveShadow />

      {/* Rune rings */}
      {runeRings.map((r, i) => (
        <RuneDisc key={i} y={r.y} radius={r.radius} phase={r.phase} />
      ))}

      {/* Floating glyphs */}
      {glyphs.map((g, i) => (
        <RuneGlyph key={i} position={g.position} phase={g.phase} />
      ))}

      {/* Crown glow orb */}
      <mesh ref={glowOrbRef} position={[0, H * 1.05, 0]}>
        <sphereGeometry args={[1.1, 16, 12]} />
        <meshBasicMaterial color="#ffd700" transparent opacity={0.3} depthWrite={false} />
      </mesh>

      {/* Crown light — golden when active */}
      <pointLight
        ref={crownLight}
        position={[0, H * 1.05, 0]}
        color={isActive ? '#ffd700' : '#8b7a20'}
        intensity={isActive ? 3.5 : 0.8}
        distance={28}
      />
      {/* The ritual: a golden light rising from the roots as the tree answers */}
      <pointLight ref={rootLight} position={[0, 1.2, 0]} color="#ffd36a" intensity={0} distance={16} decay={1.6} />

      {/* Base ground glow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <circleGeometry args={[4.5, 32]} />
        <meshBasicMaterial color="#c8a000" transparent opacity={isActive ? 0.12 : 0.04} depthWrite={false} />
      </mesh>

      {/* Falling notes from sky */}
      <FallingNotes active={notesActive} />

      {/* Song title above tree when bird perches */}
      {(birdPhase === 'perched' || birdPhase === 'song_descending') && birdSongTitle && (
        <Html position={[0, H * 1.3, 0]} center distanceFactor={14}>
          <div style={{
            fontFamily: 'Cinzel, serif',
            color: '#ffd700',
            fontSize: '13px',
            fontWeight: 600,
            letterSpacing: '0.08em',
            textShadow: '0 0 20px #ffd700, 0 0 40px #ffd70088',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            userSelect: 'none',
            animation: 'fadeInUp 0.8s ease',
          }}>
            ♪ {birdSongTitle}
          </div>
        </Html>
      )}
    </group>
  )
}
