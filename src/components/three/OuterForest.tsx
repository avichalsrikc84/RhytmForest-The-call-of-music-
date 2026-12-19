import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { getOuterTreeLayout, type OuterTree } from '../../world/layout'
import { REAL_PALETTE } from './Tree'
import { buildTreeGeos } from './treeGeo'
import { useGfx, PRESETS, type Preset } from '../../world/quality'
import { barkMaterial, leafMaterial } from '../../world/realism'

/**
 * One tree of a variant at scale 1, built exactly like <Tree/> does it, but
 * merged into two geometries (bark, canopy) so it can be instanced.
 * Canopy uses icosahedron detail 1 — these trees are always 20 m+ away.
 */
export function buildUnitTree(variant: number, q: Preset) {
  return buildTreeGeos(variant, 1, q, variant * 100 + 7, true)
}
function VariantInstances({ variant, trees }: { variant: number; trees: OuterTree[] }) {
  const level = useGfx((s) => s.level)
  const geo = useMemo(() => buildUnitTree(variant, PRESETS[level]), [variant, level])
  useEffect(() => () => { geo.bark.dispose(); geo.crown.dispose() }, [geo])
  const pal = REAL_PALETTE[variant]

  // Same scanned bark and leaf materials as the clearing trees
  const mats = useMemo(() => ({ bark: barkMaterial(pal.bark), canopy: leafMaterial(pal.leaf) }), [pal])

  // Matrices are static — set once when the mesh mounts.
  const place = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return
    const o = new THREE.Object3D()
    trees.forEach((t, i) => {
      o.position.set(t.x, 0, t.z)
      o.rotation.set(0, t.rotY, 0)
      o.scale.setScalar(t.scale)
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }

  if (!trees.length) return null
  return (
    <>
      <instancedMesh key={level + 'b'} ref={place} args={[geo.bark, mats.bark, trees.length]} />
      <instancedMesh key={level + 'c'} ref={place} args={[geo.crown, mats.canopy, trees.length]} />
    </>
  )
}

/** ~450 trees around the clearing in 6 draw calls (3 variants × bark + canopy). */
export default function OuterForest() {
  const byVariant = useMemo(() => {
    const groups: OuterTree[][] = [[], [], []]
    for (const t of getOuterTreeLayout()) groups[t.variant].push(t)
    return groups
  }, [])

  return (
    <>
      {byVariant.map((trees, v) => (
        <VariantInstances key={v} variant={v} trees={trees} />
      ))}
    </>
  )
}
