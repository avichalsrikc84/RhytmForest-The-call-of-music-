import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { create } from 'zustand'
import { barkMaterial } from '../../world/realism'
import { POND_WATER_Y } from '../../world/pondGround'

/**
 * A wooden fishing rod in your hands at the pond, animated through a whole
 * cast: it comes up, swings back over your shoulder, whips forward, the line
 * flies out and the float lands on the water. Then you wait while the float
 * bobs; a bite tugs it under and the rod bends; you strike and reel in (the
 * fish comes up out of the water on the line) or it gets away.
 */
export type RodPhase = 'none' | 'raise' | 'cast' | 'wait' | 'bite' | 'reel' | 'miss' | 'away'
interface RodStore {
  phase: RodPhase
  t: number
  /** Where the float lands (world). */
  tx: number; tz: number
  caught: boolean
  set: (p: Partial<Omit<RodStore, 'set'>>) => void
}
export const useRod = create<RodStore>((set) => ({ phase: 'none', t: 0, tx: 0, tz: 0, caught: false, set: (p) => set(p) }))
/** Runs a whole cast; `done(caught)` is called when the line is back in. */
export function castRod(tx: number, tz: number, caught: boolean, done: (caught: boolean) => void) {
  useRod.getState().set({ phase: 'raise', t: 0, tx, tz, caught })
  pending = done
}
let pending: ((c: boolean) => void) | null = null

const LEN = { raise: 0.6, cast: 0.9, wait: 3.2, bite: 0.9, reel: 1.8, miss: 1.1, away: 0.6 }
const SEG = 14
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

export default function FishingRod() {
  const camera = useThree((s) => s.camera)
  const rig = useRef<THREE.Group>(null)
  const rod = useRef<THREE.Group>(null)
  const floatRef = useRef<THREE.Group>(null)
  const fish = useRef<THREE.Mesh>(null)
  const ring = useRef<THREE.Mesh>(null)
  const tip = useMemo(() => new THREE.Vector3(), [])
  const fl = useMemo(() => new THREE.Vector3(), [])
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 3), 3))
    const m = new THREE.LineBasicMaterial({ color: '#e8e4d6', transparent: true, opacity: 0.75 })
    m.userData.rfNoLift = true
    const l = new THREE.Line(g, m)
    l.frustumCulled = false
    return l
  }, [])
  const mats = useMemo(() => {
    const mk = (p: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(p); m.userData.rfNoLift = true; return m }
    return {
      rod: barkMaterial('#a8957c'),
      cork: mk({ color: '#b88b5a', roughness: 0.95 }),
      reel: mk({ color: '#3b3f44', metalness: 0.7, roughness: 0.35 }),
      floatRed: mk({ color: '#d12a1f', roughness: 0.4 }),
      floatWhite: mk({ color: '#f2efe6', roughness: 0.4 }),
      fish: mk({ color: '#9aa7a0', metalness: 0.55, roughness: 0.3 }),
      ring: mk({ color: '#cfe3ea', transparent: true, opacity: 0.6, depthWrite: false }),
    }
  }, [])
  // The rod: a long tapered pole (built bending, so we can flex it)
  const rodGeo = useMemo(() => new THREE.CylinderGeometry(0.004, 0.014, 2.1, 6, 8).translate(0, 1.05, 0), [])
  const rodBase = useMemo(() => {
    const p = rodGeo.attributes.position as THREE.BufferAttribute
    return Float32Array.from(p.array as Float32Array)
  }, [rodGeo])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const st = useRod.getState()
    const g = rig.current, r = rod.current
    if (!g || !r) return
    g.visible = st.phase !== 'none'
    line.visible = g.visible && st.phase !== 'raise'
    if (!g.visible) return
    // Advance through the cast
    const t = st.t + dt
    const len = LEN[st.phase as keyof typeof LEN] ?? 1
    let phase = st.phase
    if (t >= len) {
      const next: Record<string, RodPhase> = { raise: 'cast', cast: 'wait', wait: 'bite', bite: st.caught ? 'reel' : 'miss', reel: 'away', miss: 'away', away: 'none' }
      phase = next[st.phase] ?? 'none'
      if (phase === 'none' && pending) { const p = pending; pending = null; p(st.caught) }
      st.set({ phase, t: 0 })
      if (phase === 'none') return
    } else st.set({ t })
    const k = t / len

    // ── The rod in your hands (camera space): pitch back for the cast, forward to throw ──
    g.position.copy(camera.position)
    g.quaternion.copy(camera.quaternion)
    let pitch = 0.95, bend = 0, lift = 0
    if (phase === 'raise') { pitch = 0.95 + 0.6 * ease(k); lift = 0.08 * ease(k) }
    else if (phase === 'cast') {
      // Back over the shoulder, then a fast whip forward that bends the rod
      pitch = k < 0.4 ? 1.55 + 0.35 * ease(k / 0.4) : 1.9 - 1.25 * ease((k - 0.4) / 0.6)
      bend = k > 0.4 ? Math.sin((k - 0.4) / 0.6 * Math.PI) * 0.35 : 0
      lift = 0.08
    } else if (phase === 'wait') { pitch = 0.65 + Math.sin(t * 1.3) * 0.015; lift = 0.04 }
    else if (phase === 'bite') { pitch = 0.6 - Math.abs(Math.sin(t * 22)) * 0.05; bend = 0.3 + Math.sin(t * 18) * 0.12 }
    else if (phase === 'reel') { pitch = 0.6 + 0.85 * ease(k); bend = 0.55 * (1 - k * 0.6) + Math.sin(t * 15) * 0.05; lift = 0.1 }
    else if (phase === 'miss') { pitch = 0.6 + 0.5 * ease(k); bend = 0.1 * (1 - k) }
    else if (phase === 'away') { pitch = 1.1 - 0.8 * ease(k); lift = -0.25 * ease(k) }
    r.position.set(0.24, -0.34 + lift, -0.42)
    r.rotation.set(-pitch, 0.18, -0.12)
    // Flex the rod: bend it forward more toward the tip
    const p = rodGeo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const y = rodBase[i * 3 + 1], f = (y / 2.1) ** 2
      p.setXYZ(i, rodBase[i * 3], y * (1 - bend * f * 0.12), rodBase[i * 3 + 2] - bend * f * 0.9)
    }
    p.needsUpdate = true
    g.updateMatrixWorld(true)
    // The rod tip in the world
    tip.set(0, 2.1 * (1 - bend * 0.12), -bend * 0.9).applyMatrix4(r.matrixWorld)

    // ── The float: flies out on the cast, then sits on the water ──
    const water = POND_WATER_Y + 0.02
    const target = fl.set(st.tx, water, st.tz)
    const fg = floatRef.current!
    let fx = target.x, fy = target.y, fz = target.z
    if (phase === 'cast') {
      const q = Math.max(0, (k - 0.45) / 0.55)
      fx = THREE.MathUtils.lerp(tip.x, target.x, q); fz = THREE.MathUtils.lerp(tip.z, target.z, q)
      fy = THREE.MathUtils.lerp(tip.y, target.y, q) + Math.sin(q * Math.PI) * 1.4
      if (k < 0.45) { fx = tip.x; fy = tip.y - 0.3; fz = tip.z }
    } else if (phase === 'wait') fy += Math.sin(t * 2.2) * 0.012
    else if (phase === 'bite') fy -= 0.06 + Math.abs(Math.sin(t * 9)) * 0.06          // tugged under
    else if (phase === 'reel' || phase === 'miss') {
      // Reeled in to the tip (the fish comes up out of the water with it)
      fx = THREE.MathUtils.lerp(target.x, tip.x, ease(k)); fz = THREE.MathUtils.lerp(target.z, tip.z, ease(k))
      fy = THREE.MathUtils.lerp(target.y, tip.y - 0.35, ease(k)) + Math.sin(k * Math.PI) * 0.4
    } else if (phase === 'away') { fx = tip.x; fy = tip.y - 0.35; fz = tip.z }
    fg.visible = phase !== 'raise'
    fg.position.set(fx, fy, fz)
    const fsh = fish.current!
    fsh.visible = st.caught && (phase === 'reel' || phase === 'away') && (phase === 'away' || k > 0.15)
    fsh.position.set(fx, fy - 0.17, fz)
    fsh.rotation.set(Math.sin(t * 20) * 0.4, t * 3, Math.PI / 2 + Math.sin(t * 25) * 0.3)
    // Ripples where the float sits
    const rg = ring.current!
    rg.visible = phase === 'wait' || phase === 'bite'
    rg.position.set(target.x, water - 0.01, target.z)
    const rk = (t * (phase === 'bite' ? 1.6 : 0.6)) % 1
    rg.scale.setScalar(0.08 + rk * 0.5)
    ;(rg.material as THREE.MeshStandardMaterial).opacity = 0.55 * (1 - rk)

    // ── The line: from the tip to the float, sagging ──
    const pos = line.geometry.attributes.position as THREE.BufferAttribute
    const sag = phase === 'cast' ? 0.15 : phase === 'bite' || phase === 'reel' ? 0.05 : 0.5
    for (let i = 0; i <= SEG; i++) {
      const s = i / SEG
      pos.setXYZ(i, THREE.MathUtils.lerp(tip.x, fx, s), THREE.MathUtils.lerp(tip.y, fy, s) - Math.sin(s * Math.PI) * sag, THREE.MathUtils.lerp(tip.z, fz, s))
    }
    pos.needsUpdate = true
  })

  return (
    <>
      <group ref={rig} visible={false}>
        <group ref={rod}>
          <mesh geometry={rodGeo} material={mats.rod} castShadow />
          <mesh material={mats.cork} position={[0, 0.12, 0]}><cylinderGeometry args={[0.022, 0.022, 0.26, 10]} /></mesh>
          <mesh material={mats.reel} position={[0.035, 0.3, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.04, 0.04, 0.035, 14]} /></mesh>
          <mesh material={mats.reel} position={[0.06, 0.3, 0.03]}><boxGeometry args={[0.012, 0.012, 0.05]} /></mesh>
        </group>
      </group>
      <group ref={floatRef} visible={false}>
        <mesh material={mats.floatRed} position={[0, 0.025, 0]}><sphereGeometry args={[0.028, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
        <mesh material={mats.floatWhite} rotation={[Math.PI, 0, 0]} position={[0, 0.025, 0]}><sphereGeometry args={[0.028, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
        <mesh material={mats.floatRed} position={[0, 0.07, 0]}><cylinderGeometry args={[0.004, 0.004, 0.05, 5]} /></mesh>
      </group>
      <mesh ref={fish} visible={false} material={mats.fish} scale={[0.06, 0.16, 0.035]}><sphereGeometry args={[1, 12, 8]} /></mesh>
      <mesh ref={ring} visible={false} material={mats.ring} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.85, 1, 28]} /></mesh>
      <primitive object={line} />
    </>
  )
}
