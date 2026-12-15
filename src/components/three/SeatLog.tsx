import { useMemo } from 'react'
import * as THREE from 'three'
import { barkMaterial, remapBarkUV } from '../../world/realism'
import { SEAT_XZ } from '../../world/layout'

export const SEAT_LOG_RADIUS = 0.17
const LENGTH = 1.7

/** A big log lying beside the campfire, across X, that the player can sit on. */
export default function SeatLog() {
  const barkMat = useMemo(() => barkMaterial('#8a7a6a'), [])

  const geo = useMemo(() => {
    const pts = [
      new THREE.Vector3(-LENGTH / 2, 0, 0),
      new THREE.Vector3(-LENGTH / 6, 0.015, 0.02),
      new THREE.Vector3(LENGTH / 6, 0.01, -0.015),
      new THREE.Vector3(LENGTH / 2, 0, 0),
    ]
    return remapBarkUV(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, SEAT_LOG_RADIUS, 14, false), true, LENGTH, SEAT_LOG_RADIUS)
  }, [])
  const cap = useMemo(() => new THREE.CircleGeometry(SEAT_LOG_RADIUS, 16), [])

  return (
    <group position={[SEAT_XZ.x, SEAT_LOG_RADIUS, SEAT_XZ.z]} rotation={[0, 0.08, 0]}>
      <mesh geometry={geo} material={barkMat} castShadow receiveShadow />

      {/* Cut ends with growth rings */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * LENGTH / 2, 0, 0]} rotation={[0, side * Math.PI / 2, 0]}>
          <mesh geometry={cap}>
            <meshStandardMaterial color="#5a3a1e" roughness={1} />
          </mesh>
          {[0.3, 0.55, 0.75, 0.9].map((f) => (
            <mesh key={f} position={[0, 0, 0.002]}>
              <ringGeometry args={[SEAT_LOG_RADIUS * f - 0.006, SEAT_LOG_RADIUS * f, 20]} />
              <meshBasicMaterial color="#3d2410" transparent opacity={0.7} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Worn, flatter top where people sit */}
      <mesh position={[0, SEAT_LOG_RADIUS - 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[LENGTH * 0.55, SEAT_LOG_RADIUS * 0.9]} />
        <meshStandardMaterial color="#3a2412" roughness={0.9} transparent opacity={0.55} />
      </mesh>
    </group>
  )
}
