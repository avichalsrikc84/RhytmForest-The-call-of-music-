import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { buildUnitTree } from './OuterForest'
import { REAL_PALETTE } from './Tree'
import { useGfx, PRESETS } from '../../world/quality'
import { barkMaterial, leafMaterial } from '../../world/realism'
import { tileTrees, tileOf, RING } from '../../world/deepForest'

/**
 * The never-ending forest. One fixed pool of instanced trees per variant
 * (bark + crown = 6 draw calls in all), refilled only when you walk into a
 * new tile, so it costs the same however far you go.
 */
const MAX_PER_VARIANT = 900

function Variant({ variant, refs }: { variant: number; refs: { bark: (THREE.InstancedMesh | null)[]; crown: (THREE.InstancedMesh | null)[] } }) {
  const level = useGfx((s) => s.level)
  const geo = useMemo(() => buildUnitTree(variant, PRESETS[level]), [variant, level])
  useEffect(() => () => { geo.bark.dispose(); geo.crown.dispose() }, [geo])
  const pal = REAL_PALETTE[variant]
  const mats = useMemo(() => ({ bark: barkMaterial(pal.bark), crown: leafMaterial(pal.leaf) }), [pal])
  return (
    <>
      <instancedMesh key={level + 'b'} ref={(m) => { refs.bark[variant] = m }} args={[geo.bark, mats.bark, MAX_PER_VARIANT]} frustumCulled={false} receiveShadow />
      <instancedMesh key={level + 'c'} ref={(m) => { refs.crown[variant] = m }} args={[geo.crown, mats.crown, MAX_PER_VARIANT]} frustumCulled={false} />
    </>
  )
}

export default function DeepForest() {
  const camera = useThree((s) => s.camera)
  const refs = useRef({ bark: [] as (THREE.InstancedMesh | null)[], crown: [] as (THREE.InstancedMesh | null)[] }).current
  const at = useRef({ tx: NaN, tz: NaN })
  const level = useGfx((s) => s.level)
  // New tree shapes: fill the pool again
  useEffect(() => { at.current = { tx: NaN, tz: NaN } }, [level])
  const o = useMemo(() => new THREE.Object3D(), [])

  useFrame(() => {
    const tx = tileOf(camera.position.x), tz = tileOf(camera.position.z)
    if (tx === at.current.tx && tz === at.current.tz) return
    if (!refs.bark[0] || !refs.bark[2] || !refs.crown[2]) return
    at.current = { tx, tz }
    const count = [0, 0, 0]
    for (let i = -RING; i <= RING; i++) {
      for (let j = -RING; j <= RING; j++) {
        for (const t of tileTrees(tx + i, tz + j)) {
          const v = t.variant
          if (count[v] >= MAX_PER_VARIANT) continue
          o.position.set(t.x, 0, t.z)
          o.rotation.set(0, t.rotY, 0)
          o.scale.setScalar(t.scale)
          o.updateMatrix()
          refs.bark[v]!.setMatrixAt(count[v], o.matrix)
          refs.crown[v]!.setMatrixAt(count[v], o.matrix)
          count[v]++
        }
      }
    }
    for (let v = 0; v < 3; v++) {
      for (const m of [refs.bark[v]!, refs.crown[v]!]) {
        m.count = count[v]
        m.instanceMatrix.needsUpdate = true
      }
    }
  })

  return <>{[0, 1, 2].map((v) => <Variant key={v} variant={v} refs={refs} />)}</>
}
