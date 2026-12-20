import * as THREE from 'three'

/**
 * Helpers for the real (CC0) models in public/models/props and public/models/road.
 * Each model comes at its own size and position; these set it to a real-world size,
 * standing on the ground at the origin.
 */

export interface Fitted {
  /** A clone of the model, centred on x/z, standing on y = 0, scaled to its real size */
  obj: THREE.Group
  /** Its size after scaling (metres) */
  size: THREE.Vector3
  /** Its scale factor from the model's own units */
  k: number
}

/** Real-world size by one dimension. */
export function fit(scene: THREE.Object3D, target: number, by: 'x' | 'y' | 'z' = 'z', opts: { shadow?: boolean; center?: boolean } = {}): Fitted {
  const clone = scene.clone(true)
  clone.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(clone)
  const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3())
  const k = target / Math.max(1e-6, s[by])
  const holder = new THREE.Group()
  const inner = new THREE.Group()
  inner.add(clone)
  inner.position.set(-c.x, -box.min.y, -c.z)
  holder.add(inner)
  holder.scale.setScalar(k)
  clone.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    m.castShadow = !!opts.shadow
    m.receiveShadow = true
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.userData.rfNoLift = true
  })
  return { obj: holder, size: s.clone().multiplyScalar(k), k }
}

/**
 * The first mesh of a model, its geometry baked into place, set to a real size on the ground (for instancing).
 * With `anchor` the foot of the model (not the middle of its box) is the origin, and the model is turned so the
 * part that sticks out (a street lamp's arm) points along +Z.
 */
export function bakeFirst(scene: THREE.Object3D, target: number, by: 'x' | 'y' | 'z', rotY = 0, anchor = false): { geo: THREE.BufferGeometry; mat: THREE.Material; size: THREE.Vector3 } {
  scene.updateMatrixWorld(true)
  let found: THREE.Mesh | null = null
  scene.traverse((o) => { const m = o as THREE.Mesh; if (!found && m.isMesh) found = m })
  const mesh = found as THREE.Mesh | null
  if (!mesh) throw new Error('no mesh')
  const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
  geo.computeBoundingBox()
  const b = geo.boundingBox!, c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3())
  let ox = c.x, oz = c.z
  if (anchor) {
    // The foot: the average of the lowest vertices
    const pos = geo.attributes.position as THREE.BufferAttribute
    let sx = 0, sz = 0, n = 0
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) < b.min.y + s.y * 0.04) { sx += pos.getX(i); sz += pos.getZ(i); n++ }
    if (n) { ox = sx / n; oz = sz / n }
  }
  geo.translate(-ox, -b.min.y, -oz)
  const k = target / s[by]
  geo.scale(k, k, k)
  if (anchor) {
    geo.computeBoundingBox()
    const m = geo.boundingBox!.getCenter(new THREE.Vector3())
    if (Math.hypot(m.x, m.z) > 1e-3) geo.rotateY(-Math.atan2(m.x, m.z))
  }
  if (rotY) geo.rotateY(rotY)
  geo.computeBoundingBox()
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
  mat.userData.rfNoLift = true
  return { geo, mat, size: geo.boundingBox!.getSize(new THREE.Vector3()) }
}
/** A soft glow texture, for headlights and lamps (sprites: no real lights, which would rebuild every shader). */
let _glow: THREE.CanvasTexture | null = null
export function glowTex() {
  if (_glow) return _glow
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64)
  return (_glow = new THREE.CanvasTexture(c))
}
export function glowMat(color: string, opacity = 1) {
  const m = new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity })
  m.userData.rfNoLift = true
  return m
}
