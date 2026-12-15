import React, { useRef, useState } from 'react'
import { useFrame, ThreeEvent } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { useForestStore, Zone } from '../../store/useForestStore'
import { terrainHeight } from '../../world/layout'

export const ZONES: { id: Zone; label: string; position: [number, number, number]; color: string; icon: string }[] = [
  { id: 'deep_woods',      label: 'Deep Woods',      position: [-7, 0, -4],  color: '#1a6b35', icon: '🌲' },
  { id: 'sunlit_clearing', label: 'Sunlit Clearing',  position: [7, 0, -3],   color: '#d4a017', icon: '☀️' },
  { id: 'storm_ridge',     label: 'Storm Ridge',      position: [0, 0, -10],  color: '#6b3fa0', icon: '⚡' },
  { id: 'misty_river',     label: 'Misty River',      position: [-10, 0, -8], color: '#3fa0a0', icon: '🌊' },
  { id: 'ancient_grove',   label: 'Ancient Grove',    position: [10, 0, -8],  color: '#8b6914', icon: '🍄' },
]

export default function ZoneMarkers() {
  return (
    <>
      {ZONES.map((z) => (
        <ZoneMarker key={z.id} zone={z} />
      ))}
    </>
  )
}

function ZoneMarker({ zone }: { zone: typeof ZONES[number] }) {
  const ringRef = useRef<THREE.Mesh>(null)
  const pillarRef = useRef<THREE.Mesh>(null)
  const [hovered, setHovered] = useState(false)
  const setZone = useForestStore((s) => s.setZone)
  const currentZone = useForestStore((s) => s.currentZone)
  const isActive = currentZone === zone.id

  useFrame((state) => {
    const t = state.clock.elapsedTime
    if (ringRef.current) {
      ringRef.current.rotation.z = t * 0.8
      ringRef.current.scale.setScalar(1 + Math.sin(t * 2 + zone.position[0]) * 0.06)
    }
    if (pillarRef.current) {
      const mat = pillarRef.current.material as THREE.MeshBasicMaterial
      mat.opacity = (isActive ? 0.5 : 0.2) + Math.sin(t * 1.5) * 0.1
    }
  })

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    setZone(zone.id)
  }

  return (
    <group position={[zone.position[0], terrainHeight(zone.position[0], zone.position[2]), zone.position[2]]}>
      {/* Ground ring */}
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <torusGeometry args={[0.9, 0.06, 8, 32]} />
        <meshBasicMaterial color={zone.color} transparent opacity={isActive ? 0.9 : 0.5} />
      </mesh>

      {/* Light pillar */}
      <mesh ref={pillarRef} position={[0, 3, 0]}>
        <cylinderGeometry args={[0.08, 0.3, 6, 8, 1, true]} />
        <meshBasicMaterial color={zone.color} transparent opacity={0.3} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>

      {/* Clickable orb */}
      <mesh
        position={[0, 1.4, 0]}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onClick={handleClick}
      >
        <sphereGeometry args={[0.28, 16, 16]} />
        <meshStandardMaterial
          color={zone.color}
          emissive={zone.color}
          emissiveIntensity={hovered ? 1.5 : 0.7}
          transparent
          opacity={0.9}
        />
      </mesh>

      {/* Hover / active label */}
      {(hovered || isActive) && (
        <Html position={[0, 2.4, 0]} center distanceFactor={8}>
          <div style={{
            background: 'rgba(10, 26, 15, 0.9)',
            border: `1px solid ${zone.color}`,
            borderRadius: '8px',
            padding: '6px 14px',
            color: '#e8f5e9',
            fontFamily: 'Inter, sans-serif',
            fontSize: '12px',
            fontWeight: 500,
            whiteSpace: 'nowrap',
            boxShadow: `0 0 16px ${zone.color}44`,
            pointerEvents: 'none',
            userSelect: 'none',
          }}>
            {zone.icon} {zone.label}
          </div>
        </Html>
      )}

      <pointLight color={zone.color} intensity={isActive ? 0.6 : 0.2} distance={5} position={[0, 1, 0]} />
    </group>
  )
}
