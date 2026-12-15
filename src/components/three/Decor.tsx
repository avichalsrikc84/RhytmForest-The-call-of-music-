import { Suspense, useMemo, useRef } from 'react'
import { useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import { markCabinMounted } from '../../world/preload'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { useCraft, DECOR, SLOTS, type SlotId } from '../../world/crafting'
import { daylight } from '../../world/timeOfDay'

/**
 * The furniture and ornaments you've crafted, in their places in the cabin.
 * Only the ones you've placed are loaded. Lamps and candles glow at night.
 *
 * Their light comes from two lights that are ALWAYS in the scene (moved to
 * whichever lamps are placed): a light being added or removed makes every
 * shader in the forest rebuild, which shows as a hitch.
 */
const LIGHTS = 2

function Piece({ slot, id }: { slot: SlotId; id: string }) {
  const d = DECOR.find((x) => x.id === id)!
  const s = SLOTS[slot]
  const { scene } = useGLTF(d.url)
  const flame = useRef<THREE.Mesh>(null)
  const obj = useMemo(() => {
    const c = scene.clone(true)
    c.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = slot === 'corner' || slot === 'fireside' || slot === 'window'
      m.receiveShadow = true
      ;(m.material as THREE.Material).userData.rfNoLift = true
    })
    return c
  }, [scene, slot])

  useFrame((state) => {
    if (!d.light || !flame.current) return
    const on = THREE.MathUtils.smoothstep(daylight.fireflies, 0.15, 0.6)
    flame.current.visible = on > 0.05
    flame.current.scale.y = 1 + Math.sin(state.clock.elapsedTime * 9.3 + s.x) * 0.06
  })

  return (
    <group position={[s.x, s.y, s.z]} rotation={[0, s.rotY, 0]}>
      <primitive object={obj} />
      {d.light && (
        <mesh ref={flame} position={[0, d.light.y, 0]} visible={false}>
          <sphereGeometry args={[0.012, 8, 6]} />
          <meshBasicMaterial color="#ffd890" toneMapped={false} />
        </mesh>
      )}
    </group>
  )
}

export default function Decor() {
  const placed = useCraft((s) => s.placed)
  const lights = useRef<(THREE.PointLight | null)[]>([])
  // (Mounts together with the rest of the cabin: tells the warm-up its lights are in)
  useEffect(() => { markCabinMounted() }, [])

  useFrame((state) => {
    const t = state.clock.elapsedTime
    const on = THREE.MathUtils.smoothstep(daylight.fireflies, 0.15, 0.6)
    const lit = (Object.entries(placed) as [SlotId, string][])
      .map(([slot, id]) => ({ slot, d: DECOR.find((x) => x.id === id) }))
      .filter((x) => x.d?.light)
    for (let i = 0; i < LIGHTS; i++) {
      const L = lights.current[i]
      if (!L) continue
      const x = lit[i]
      if (!x || !x.d?.light) { L.intensity = 0; continue }
      const s = SLOTS[x.slot]
      L.position.set(s.x, s.y + x.d.light.y + 0.06, s.z)
      const flick = 1 + Math.sin(t * 9.3 + s.x) * 0.06 + Math.sin(t * 17.1 + i) * 0.04
      L.intensity = x.d.light.strength * on * flick
    }
  })

  return (
    <>
      {Array.from({ length: LIGHTS }, (_, i) => (
        <pointLight key={i} ref={(l) => { lights.current[i] = l }} color="#ffb867" intensity={0} distance={3.2} decay={2} position={[0, -50, 0]} />
      ))}
      {(Object.entries(placed) as [SlotId, string][]).filter(([, id]) => id && DECOR.some((d) => d.id === id)).map(([slot, id]) => (
        <Suspense key={slot} fallback={null}><Piece slot={slot} id={id} /></Suspense>
      ))}
    </>
  )
}
