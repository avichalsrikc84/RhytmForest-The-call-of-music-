import { useMemo } from 'react'
import * as THREE from 'three'
import { seededRNG } from '../../utils/rng'
import { getOuterTreeLayout, type OuterTree } from '../../world/layout'
import { buildTrunkGeo, buildBranchGeo, mergeGeos, REAL_PALETTE } from './Tree'
import { barkMaterial, buildLeafCluster, leafMaterial } from '../../world/realism'

/**
 * One tree of a variant at scale 1, built exactly like <Tree/> does it, but
 * merged into two geometries (bark, canopy) so it can be instanced.
 * Canopy uses icosahedron detail 1 — these trees are always 20 m+ away.
 */
export function buildUnitTree(variant: number) {
  const s = 1
  const height = 3.2 * s
  const baseR = 0.18 * s
  const rng = seededRNG(variant * 100 + 7)
  const canopyRng = seededRNG(variant * 13 + 10)

  const branches = [
    { y: height * 0.45, rotY: rng() * Math.PI * 2, tipX: s * 1.2,  long: true  },
    { y: height * 0.60, rotY: rng() * Math.PI * 2, tipX: s * 0.95, long: false },
    { y: height * 0.75, rotY: rng() * Math.PI * 2, tipX: s * 1.2,  long: true  },
  ]

  const bark: THREE.BufferGeometry[] = [buildTrunkGeo(seededRNG(variant * 7 + 3), height, baseR)]
  const canopy: THREE.BufferGeometry[] = []
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)

  for (const b of branches) {
    m.compose(new THREE.Vector3(0, b.y, 0), q.setFromAxisAngle(up, b.rotY), new THREE.Vector3(1, 1, 1))
    const branch = b.long ? buildBranchGeo(s * 1.4, baseR * 0.4) : buildBranchGeo(s * 1.1, baseR * 0.3)
    branch.applyMatrix4(m)
    bark.push(branch)
    const tip = buildLeafCluster(new THREE.Vector3(b.tipX, s * 0.3, 0), s * 0.68, canopyRng, 0.55)
    tip.applyMatrix4(m)
    canopy.push(tip)
  }
  canopy.push(buildLeafCluster(new THREE.Vector3(0, height * 0.88, 0), s * 1.4, canopyRng, 0.55))
  canopy.push(buildLeafCluster(new THREE.Vector3(s * 0.3, height * 0.65, 0), s * 1.0, canopyRng, 0.55))

  return { bark: mergeGeos(bark), canopy: mergeGeos(canopy) }
}

function VariantInstances({ variant, trees }: { variant: number; trees: OuterTree[] }) {
  const geo = useMemo(() => buildUnitTree(variant), [variant])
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
      <instancedMesh ref={place} args={[geo.bark, mats.bark, trees.length]} />
      <instancedMesh ref={place} args={[geo.canopy, mats.canopy, trees.length]} />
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
