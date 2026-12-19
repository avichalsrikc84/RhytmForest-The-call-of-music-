import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seededRNG } from '../../utils/rng'
import { buildLeafCluster, remapBarkUV } from '../../world/realism'
import type { Preset } from '../../world/quality'

/**
 * One tree, as a bark geometry and a crown geometry, built for a graphics level.
 *
 * Trunk: ridged and slightly lumpy, with root buttresses spreading at the base.
 * Branches: tapered, each curving its own way; more of them on better settings,
 * with thin twigs and their own leaf tufts on High. Crowns: more leaves per
 * cluster on better settings.
 * (Used by the trees in the clearing, and by the instanced distant forest.)
 */

const ss = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function buildTrunk(rng: () => number, height: number, baseR: number, seg: number): THREE.BufferGeometry {
  const rings = seg <= 8 ? 10 : seg <= 14 ? 16 : 26
  const points: THREE.Vector2[] = []
  for (let i = 0; i <= rings; i++) {
    const t = i / rings
    let r: number
    if (t < 0.1) r = baseR * (1.8 - t * 8)
    else if (t < 0.5) r = baseR * (1 - t * 0.4)
    else r = baseR * (0.55 - t * 0.1)
    r = Math.max(r, baseR * 0.08) + (rng() - 0.5) * baseR * 0.06
    points.push(new THREE.Vector2(r, t * height))
  }
  const g = new THREE.LatheGeometry(points, seg)
  if (seg >= 12) {
    // Root buttresses, ridges and lumps (the shape changes round the trunk, not just up it)
    const lobes = Array.from({ length: 4 + Math.floor(rng() * 3) }, () => ({ a: rng() * Math.PI * 2, w: 0.7 + rng() * 0.7 }))
    const p1 = rng() * 6.28, p2 = rng() * 6.28, p3 = rng() * 6.28
    const pos = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
      const a = Math.atan2(z, x), t = y / height
      let flare = 0
      for (const l of lobes) flare += Math.pow(Math.max(0, Math.cos(a - l.a)), 5) * l.w
      const roots = flare * (1 - ss(0, 0.17, t)) * 0.75
      const ridge = 0.05 * Math.sin(a * 5 + t * 6 + p1) + 0.04 * Math.sin(a * 9 - t * 11 + p2) + 0.03 * Math.sin(a * 3 + t * 3 + p3)
      const k = 1 + roots + ridge * (0.6 + 0.4 * ss(0, 0.3, t))
      pos.setXYZ(i, x * k, y, z * k)
    }
    pos.needsUpdate = true
  }
  remapBarkUV(g, false, height, baseR * 1.15)
  return g
}

/** A curved, tapering branch from the origin, tip toward +x. */
export function buildBranch(
  length: number, baseR: number, along: number, around: number, rng: () => number,
): { geo: THREE.BufferGeometry; curve: THREE.CatmullRomCurve3 } {
  const droop = (rng() - 0.35) * 0.18, side = (rng() - 0.5) * 0.3
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(length * 0.3, length * (0.15 + droop * 0.4), length * side * 0.4),
    new THREE.Vector3(length * 0.7, length * (0.3 + droop * 0.8), length * (0.1 + side * 0.7)),
    new THREE.Vector3(length, length * (0.4 + droop), length * side),
  ])
  const g = new THREE.TubeGeometry(curve, along, baseR, around, false)
  // Tapers toward the tip, and swells where it joins the trunk
  const pos = g.attributes.position as THREE.BufferAttribute
  const ring = around + 1
  const c = new THREE.Vector3(), v = new THREE.Vector3()
  for (let i = 0; i <= along; i++) {
    const u = i / along
    curve.getPointAt(u, c)
    const k = (1 - 0.72 * u) * (1 + 0.8 * (1 - ss(0, 0.16, u)))
    for (let j = 0; j < ring; j++) {
      const idx = i * ring + j
      v.set(pos.getX(idx), pos.getY(idx), pos.getZ(idx)).sub(c).multiplyScalar(k).add(c)
      pos.setXYZ(idx, v.x, v.y, v.z)
    }
  }
  pos.needsUpdate = true
  remapBarkUV(g, true, length * 1.1, baseR)
  return { geo: g, curve }
}

interface BranchPlan { f: number; tx: number; long: boolean; rotY: number }

export function buildTreeGeos(variant: number, s: number, q: Preset, seed: number, far: boolean) {
  const height = 3.2 * s
  const baseR = 0.18 * s
  const rng = seededRNG(seed)
  const crng = seededRNG(seed + 977)
  const seg = far ? Math.min(q.trunkSeg, 10) : q.trunkSeg
  const nBranch = far ? Math.min(q.branches, 4) : q.branches
  const twigs = q.twigs && !far
  const dens = q.leaf * (far ? 0.55 : 1)
  const [along, around] = far ? [Math.min(q.branchSeg[0], 8), Math.min(q.branchSeg[1], 5)] : q.branchSeg

  const plan: BranchPlan[] = [
    { f: 0.45, tx: 1.2, long: true, rotY: rng() * Math.PI * 2 },
    { f: 0.6, tx: 0.95, long: false, rotY: rng() * Math.PI * 2 },
    { f: 0.75, tx: 1.2, long: true, rotY: rng() * Math.PI * 2 },
  ]
  for (let i = 3; i < nBranch; i++) {
    plan.push({ f: 0.3 + ((i * 0.37 + rng() * 0.2) % 0.55), tx: 0.7 + rng() * 0.5, long: rng() < 0.5, rotY: i * 2.399 + rng() * 0.5 })
  }
  plan.length = Math.max(3, nBranch)

  const bark: THREE.BufferGeometry[] = [buildTrunk(seededRNG(variant * 7 + 3 + seed % 17), height, baseR, seg)]
  const crown: THREE.BufferGeometry[] = []
  const m = new THREE.Matrix4(), q4 = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1)
  const tmp = new THREE.Vector3(), tang = new THREE.Vector3()
  for (const b of plan) {
    const L = (b.long ? 1.4 : 1.1) * s
    const R = baseR * (b.long ? 0.4 : 0.3)
    const { geo, curve } = buildBranch(L, R, along, around, rng)
    m.compose(new THREE.Vector3(0, height * b.f, 0), q4.setFromAxisAngle(up, b.rotY), one)
    bark.push(geo.clone().applyMatrix4(m))
    // Leaves at the tip of the branch
    curve.getPointAt(0.93, tmp)
    crown.push(buildLeafCluster(tmp.clone(), s * (b.f > 0.6 ? 0.66 : 0.72), crng, dens).applyMatrix4(m))
    if (twigs) {
      // Two thin twigs off the branch, each with its own tuft of leaves
      for (const [u, sgn] of [[0.5, 1], [0.76, -1]] as const) {
        curve.getPointAt(u, tmp)
        curve.getTangentAt(u, tang)
        const dir = tang.clone().applyAxisAngle(up, sgn * (0.7 + rng() * 0.4)).add(new THREE.Vector3(0, 0.25, 0)).normalize()
        const tw = buildBranch(L * 0.42, R * 0.42, 6, 5, rng)
        const qt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir)
        const mt = new THREE.Matrix4().compose(tmp.clone(), qt, one)
        const tip = tw.curve.getPointAt(0.93, new THREE.Vector3()).applyMatrix4(mt)
        bark.push(tw.geo.clone().applyMatrix4(mt).applyMatrix4(m))
        crown.push(buildLeafCluster(tip, s * 0.34, crng, dens).applyMatrix4(m))
      }
    }
    geo.dispose()
  }
  // The top of the tree and its middle
  crown.push(buildLeafCluster(new THREE.Vector3(0, height * 0.88, 0), s * 1.4, crng, dens))
  crown.push(buildLeafCluster(new THREE.Vector3(s * 0.3, height * 0.65, 0), s * 1.0, crng, dens))
  if (!far && q.leaf > 1.2) crown.push(buildLeafCluster(new THREE.Vector3(-s * 0.35, height * 0.78, s * 0.25), s * 0.85, crng, dens))
  const out = { bark: mergeGeometries(bark, false)!, crown: mergeGeometries(crown, false)! }
  for (const g of [...bark, ...crown]) g.dispose()
  return out
}
