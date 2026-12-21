import * as THREE from 'three'

/**
 * Gives a still (unrigged) animal model a skeleton, in code, and moves it like the real animal.
 *
 * The models in public/models/fauna are single textured meshes with no bones. For each one:
 *  1. It's turned to face +Z, stood on the ground and scaled to its real size.
 *  2. A skeleton is built (hips, chest, head, two tail bones, four legs, two wings), its joints
 *     placed from the animal's own proportions.
 *  3. Every vertex is given skin weights from where it sits on the body: feet and legs follow
 *     their leg bone (with the belly between the legs staying with the body), the front of the
 *     animal follows the head, the back follows the tail, and so on, with soft blends between.
 *  4. Each frame the bones are driven by a gait (walk: legs in a four-beat sequence, body sway,
 *     head bob; hop: crouch, push off, tuck, land) plus breathing, tail and head life.
 *
 * The skinning itself runs on the graphics card, like any rigged model.
 */

export type Kind = 'quad' | 'biped' | 'upright' | 'crawler' | 'flyer'
export interface RigCfg {
  kind: Kind
  /** Which way the head points in the model file */
  face: '+z' | '-z' | '+x' | '-x'
  /** Turn the file first (Euler XYZ, radians), for models lying on their side */
  pre?: [number, number, number]
  /** Legs begin this fraction of the height up */
  legTop: number
  /** Leg distance from the middle, as a fraction of the width (0.3 = a quarter of the way out) */
  legSpread?: number
  /** Belly between the legs stays with the body: how far out from the middle the legs start (0..1) */
  gate?: number
  /** Where the head begins along the body (0 = tail end, 1 = nose), or up the body for upright animals */
  headFrom: number
  /** Height of the neck joint, as a fraction of the height */
  neckY: number
  /** The tail occupies the back of the body up to here (0..1 along the body) */
  tailTo?: number
  /** Upright animals: the tail starts behind this fraction of the length (negative) */
  tailZ?: number
  /** Leg swing (radians) */
  swing?: number
  /** Body undulation for lizards, newts and the like */
  wave?: number
  /** Flyers: the wings are everything above this height (a fraction of the height, 0 = the middle); otherwise everything out to the sides */
  wingY?: number
}

const NAMES = ['root', 'hips', 'chest', 'head', 'tail1', 'tail2', 'FL', 'FR', 'BL', 'BR', 'wL', 'wR'] as const
type BoneName = typeof NAMES[number]
const PARENT: Record<BoneName, BoneName | null> = {
  root: null, hips: 'root', chest: 'hips', head: 'chest', tail1: 'hips', tail2: 'tail1',
  FL: 'root', FR: 'root', BL: 'root', BR: 'root', wL: 'root', wR: 'root',
}
const IDX = Object.fromEntries(NAMES.map((n, i) => [n, i])) as Record<BoneName, number>

export interface RigDef {
  geo: THREE.BufferGeometry
  mat: THREE.Material | THREE.Material[]
  cfg: RigCfg
  L: number; W: number; H: number
  P: Record<BoneName, THREE.Vector3>
}
export interface RigInst {
  group: THREE.Group
  mesh: THREE.SkinnedMesh
  bones: Record<BoneName, THREE.Bone>
  rest: Record<BoneName, THREE.Vector3>
  def: RigDef
}

const ss = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a || 1e-6)))
  return t * t * (3 - 2 * t)
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** Build the posed-and-skinned geometry for one model. */
export function buildDef(scene: THREE.Object3D, cfg: RigCfg, size: number): RigDef {
  let src: THREE.Mesh | null = null
  scene.updateMatrixWorld(true)
  scene.traverse((o) => { const m = o as THREE.Mesh; if (!src && m.isMesh) src = m })
  const mesh = src as THREE.Mesh | null
  if (!mesh) throw new Error('no mesh')
  const geo = mesh.geometry.clone()
  geo.applyMatrix4(mesh.matrixWorld)
  if (cfg.pre) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(cfg.pre[0], cfg.pre[1], cfg.pre[2], 'XYZ')))
  const yaw = { '+z': 0, '-z': Math.PI, '+x': -Math.PI / 2, '-x': Math.PI / 2 }[cfg.face]
  if (yaw) geo.rotateY(yaw)
  geo.computeBoundingBox()
  const b0 = geo.boundingBox!
  const s0 = b0.getSize(new THREE.Vector3())
  const k = size / Math.max(s0.x, s0.y, s0.z, 1e-6)
  geo.scale(k, k, k)
  geo.computeBoundingBox()
  const b1 = geo.boundingBox!
  const c = b1.getCenter(new THREE.Vector3())
  geo.translate(-c.x, cfg.kind === 'flyer' ? -c.y : -b1.min.y, -c.z)
  geo.computeBoundingBox()
  const sz = geo.boundingBox!.getSize(new THREE.Vector3())
  const W = sz.x, H = sz.y, L = sz.z

  const upright = cfg.kind === 'upright'
  const legY = cfg.legTop * H
  const sp = cfg.legSpread ?? (cfg.kind === 'biped' ? 0.14 : 0.3)
  const P = {} as Record<BoneName, THREE.Vector3>
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
  P.root = v(0, 0, 0)
  P.hips = upright ? v(0, 0.32 * H, 0) : v(0, Math.max(legY, 0.35 * H), -0.18 * L)
  P.chest = upright ? v(0, 0.52 * H, 0) : v(0, Math.max(legY, 0.35 * H), 0.12 * L)
  P.head = upright ? v(0, cfg.headFrom * H, 0.04 * L) : v(0, cfg.neckY * H, (cfg.headFrom - 0.5) * L)
  const tailTo = cfg.tailTo ?? 0.12
  const tailY = cfg.kind === 'biped' ? 0.42 * H : cfg.neckY * 0.9 * H
  P.tail1 = upright ? v(0, 0.22 * H, (cfg.tailZ ?? -0.18) * L) : v(0, tailY, (tailTo - 0.5) * L)
  P.tail2 = upright ? v(0, 0.3 * H, ((cfg.tailZ ?? -0.18) - 0.12) * L) : v(0, tailY, (tailTo * 0.5 - 0.5) * L)
  const fz = upright ? 0.02 : 0.2, bz = upright ? -0.02 : -0.2
  if (cfg.kind === 'biped') {
    P.FL = v(sp * W, legY, 0.02 * L); P.FR = v(-sp * W, legY, 0.02 * L)
    P.BL = P.FL.clone(); P.BR = P.FR.clone()
  } else {
    P.FL = v(sp * W, legY, fz * L); P.FR = v(-sp * W, legY, fz * L)
    P.BL = v(sp * W, legY, bz * L); P.BR = v(-sp * W, legY, bz * L)
  }
  const wy = cfg.kind === 'flyer' ? (cfg.wingY ?? 0) * H : 0.5 * H
  P.wL = v(0.03 * W, wy, 0.08 * L); P.wR = v(-0.03 * W, wy, 0.08 * L)

  // ── Skin weights ──
  const pos = geo.attributes.position
  const n = pos.count
  const sIdx = new Uint16Array(n * 4)
  const sW = new Float32Array(n * 4)
  const w = new Float32Array(NAMES.length)
  const halfW = Math.max(W / 2, 1e-6)
  const twoLegs = cfg.kind === 'biped'
  const gate = cfg.gate ?? 0.15
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    w.fill(0)
    const yH = y / H, zL = z / L, s = zL + 0.5
    if (cfg.kind === 'flyer') {
      const wing = cfg.wingY !== undefined ? ss(cfg.wingY - 0.03, cfg.wingY + 0.07, y / H) : ss(0.06, 0.2, Math.abs(x) / halfW)
      const side = ss(-0.02 * W, 0.02 * W, x)
      w[IDX.wL] = wing * side; w[IDX.wR] = wing * (1 - side)
      const r = 1 - wing
      const tail = r * ss(0.4, 0.18, s)
      w[IDX.tail1] = tail; w[IDX.hips] = r - tail
    } else {
      // Legs: the lower part of the body, away from the middle line
      let wLeg = 0
      if (legY > 0) {
        const yf = ss(legY, legY * 0.5, y)
        const g = twoLegs || gate <= 0 ? 1 : ss(gate, gate + 0.25, Math.abs(x) / halfW)
        // A bird's legs are only under its body: its low tail tip isn't a leg
        const zone = twoLegs ? 1 - ss(0.1, 0.22, Math.abs(zL - 0.02)) : 1
        wLeg = yf * g * zone
      }
      const side = ss(-0.04 * W, 0.04 * W, x)               // 1 = the animal's left (+x)
      const front = twoLegs ? 1 : ss(-0.12, 0.12, zL)
      if (wLeg > 0) {
        w[IDX.FL] += wLeg * front * side; w[IDX.FR] += wLeg * front * (1 - side)
        if (!twoLegs) { w[IDX.BL] += wLeg * (1 - front) * side; w[IDX.BR] += wLeg * (1 - front) * (1 - side) }
      }
      const r = 1 - wLeg
      const u = upright ? yH : s
      const head = r * ss(cfg.headFrom, cfg.headFrom + (upright ? 0.12 : 0.1), u)
      const r2 = r - head
      let tail = 0
      if (upright) tail = r2 * ss(cfg.tailZ ?? -0.18, (cfg.tailZ ?? -0.18) - 0.1, zL)
      else tail = r2 * ss(tailTo, tailTo - 0.1, s)
      const tail2 = tail * (upright ? ss((cfg.tailZ ?? -0.18) - 0.1, (cfg.tailZ ?? -0.18) - 0.25, zL) : ss(tailTo * 0.55, tailTo * 0.2, s))
      const r3 = r2 - tail
      const chestShare = ss(0.35, 0.65, u)
      w[IDX.head] += head
      w[IDX.tail1] += tail - tail2; w[IDX.tail2] += tail2
      w[IDX.chest] += r3 * chestShare; w[IDX.hips] += r3 * (1 - chestShare)
    }
    // The four strongest influences
    let a = [0, 0, 0, 0], ai = [0, 0, 0, 0]
    for (let j = 0; j < w.length; j++) {
      const wj = w[j]
      if (wj <= a[3]) continue
      let q = 3
      while (q > 0 && wj > a[q - 1]) { a[q] = a[q - 1]; ai[q] = ai[q - 1]; q-- }
      a[q] = wj; ai[q] = j
    }
    const sum = a[0] + a[1] + a[2] + a[3]
    if (sum < 1e-5) { a = [1, 0, 0, 0]; ai = [IDX.hips, 0, 0, 0] }
    const inv = 1 / (sum < 1e-5 ? 1 : sum)
    for (let q = 0; q < 4; q++) { sIdx[i * 4 + q] = ai[q]; sW[i * 4 + q] = a[q] * inv }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4))
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sW, 4))
  return { geo, mat: mesh.material, cfg, L, W, H, P }
}

/** One animal's own skeleton, sharing the model's geometry. */
export function makeRig(def: RigDef): RigInst {
  const bones = {} as Record<BoneName, THREE.Bone>
  const rest = {} as Record<BoneName, THREE.Vector3>
  const list: THREE.Bone[] = []
  for (const n of NAMES) { const b = new THREE.Bone(); b.name = n; bones[n] = b; list.push(b) }
  for (const n of NAMES) {
    const p = PARENT[n]
    const local = def.P[n].clone()
    if (p) { local.sub(def.P[p]); bones[p].add(bones[n]) }
    bones[n].position.copy(local)
    rest[n] = local.clone()
  }
  const mesh = new THREE.SkinnedMesh(def.geo, def.mat)
  mesh.frustumCulled = false
  mesh.castShadow = false
  mesh.add(bones.root)
  mesh.updateMatrixWorld(true)
  const skel = new THREE.Skeleton(list)
  mesh.bind(skel, new THREE.Matrix4())
  const group = new THREE.Group()
  group.add(mesh)
  return { group, mesh, bones, rest, def }
}

export interface Pose {
  /** Seconds (any clock), and this animal's own offset */
  t: number; seed: number
  /** Walking phase, 0..1 per full stride (advance it by distance moved) */
  phase: number
  /** 0 standing, 1 walking */
  move: number
  /** 0 slow … 1 fast (bigger strides) */
  power: number
  /** Hop progress 0..1, or -1 when not hopping */
  hopK: number
  /** 0..1 winding up for a hop */
  crouch: number
  headYaw: number
  headPitch: number
  /** 0..1: alert, head and tail up */
  alert: number
  /** 0..1: foraging, head down */
  forage: number
  /** 0..1: climbing a tree trunk (upright animals: feet step up, the body wriggles and bounds) */
  climb: number
}
export const newPose = (): Pose => ({ t: 0, seed: 0, phase: 0, move: 0, power: 0, hopK: -1, crouch: 0, headYaw: 0, headPitch: 0, alert: 0, forage: 0, climb: 0 })

/** Length of one full stride on the ground (metres), from the leg length and swing. */
export function strideOf(def: RigDef) {
  const leg = Math.max(def.cfg.legTop * def.H, def.L * 0.08)
  return Math.max(0.05, 4 * leg * Math.sin(def.cfg.swing ?? 0.6) * 0.95)
}

const TAU = Math.PI * 2
export function animate(r: RigInst, p: Pose) {
  const b = r.bones, c = r.def.cfg, H = r.def.H, L = r.def.L
  const t = p.t + p.seed
  for (const n of NAMES) { b[n].rotation.set(0, 0, 0); b[n].position.copy(r.rest[n]); b[n].scale.set(1, 1, 1) }
  const breath = Math.sin(t * 2.3)

  if (c.kind === 'flyer') {
    // Hovering: wings a blur, abdomen steady, a slight bob
    const flap = Math.sin(t * 85) * 0.55 + 0.2
    b.wL.rotation.z = flap; b.wR.rotation.z = -flap
    b.tail1.rotation.x = Math.sin(t * 5) * 0.06 - 0.05
    b.root.position.y = Math.sin(t * 3.1) * H * 0.08
    b.head.rotation.y = Math.sin(t * 1.3) * 0.2
    return
  }

  const legLen = Math.max(c.legTop * H, L * 0.08)
  const sw = (c.swing ?? 0.6) * (0.8 + 0.45 * p.power)
  const mv = p.move
  const hop = p.hopK >= 0
  const air = hop ? Math.sin(Math.min(1, p.hopK) * Math.PI) : 0

  // ── Legs ──
  const legs: [BoneName, number][] = c.kind === 'biped' ? [['FL', 0], ['FR', 0.5]] : [['BL', 0], ['FL', 0.25], ['BR', 0.5], ['FR', 0.75]]
  for (const [name, off] of legs) {
    const rear = name[0] === 'B'
    const bone = b[name]
    const th = TAU * (p.phase + off)
    let ang = Math.sin(th) * sw * mv
    let lift = Math.max(0, -Math.cos(th)) * legLen * 0.38 * mv
    if (hop) {
      const k = p.hopK
      // Back legs push off, tuck, then reach for the ground; front legs fold up and forward
      const push = ss(0, 0.12, k) * (1 - ss(0.12, 0.36, k))
      const tuck = ss(0.3, 0.5, k) * (1 - ss(0.82, 1, k))
      const a = rear ? 0.95 * push - 0.9 * tuck : -0.75 * air
      ang = a
      lift = air * legLen * 0.55
      if (c.kind === 'biped') ang = -0.9 * air * (1 - 0.3 * push)
    } else if (c.kind === 'biped') {
      ang *= 1.25
    }
    bone.rotation.x = ang
    bone.position.y += lift
  }
  if (p.crouch > 0 && !hop) {
    b.hips.rotation.x += 0.12 * p.crouch
    b.root.position.y -= H * 0.05 * p.crouch
  }

  // ── Body: sway with the stride, bob, breathe ──
  const sway = Math.sin(TAU * p.phase) * 0.07 * mv
  const wave = (c.wave ?? 0) * mv
  b.chest.rotation.y += sway + Math.sin(TAU * p.phase) * wave
  b.hips.rotation.y -= sway + Math.sin(TAU * p.phase) * wave
  b.root.rotation.z = Math.sin(TAU * p.phase) * 0.025 * mv
  b.root.position.y += Math.cos(TAU * p.phase * 2) * H * 0.02 * mv
  if (p.climb > 0.01) {
    // Climbing: the body wriggles side to side and bounds, the feet step up the bark
    const th = TAU * p.phase, k = p.climb
    b.hips.rotation.z += Math.sin(th) * 0.16 * k
    b.chest.rotation.z -= Math.sin(th) * 0.16 * k
    b.hips.position.y += Math.sin(2 * th) * H * 0.012 * k
    b.chest.rotation.x -= 0.1 * k
    for (const [name, off] of legs) b[name].position.y += Math.max(0, Math.sin(TAU * (p.phase + off))) * H * 0.05 * k
  }
  const bs = 0.012 + (1 - mv) * 0.012
  b.chest.scale.set(1 + bs * breath, 1 + bs * 1.6 * breath, 1 + bs * breath)

  // ── Head ──
  const bird = c.kind === 'biped'
  let pitch = p.headPitch - p.alert * 0.12 - air * 0.15
  if (p.forage > 0) {
    pitch += p.forage * (bird ? 0.95 * Math.pow(Math.max(0, Math.sin(t * 4.2)), 2) : 0.5 + 0.1 * Math.sin(t * 2.6) * Math.max(0, Math.sin(t * 0.5)))
  }
  b.head.rotation.x = pitch + (p.climb > 0.01 ? Math.sin(2 * TAU * p.phase + 1) * 0.06 * p.climb : 0)
  b.head.rotation.y = clamp(p.headYaw, -0.95, 0.95) - sway * 0.6 - Math.sin(TAU * p.phase) * wave * 0.5
  if (bird && mv > 0.01) {
    // A walking bird's head slides forward and back
    b.head.position.z += Math.sin(TAU * p.phase) * L * 0.05 * mv
  }
  if (c.kind === 'crawler') b.head.position.z += p.alert * L * 0.04    // a turtle's neck comes out when it looks at you

  // ── Tail: a lazy sway, up when alert, an occasional flick ──
  const flick = Math.pow(Math.max(0, Math.sin(t * 0.37 + 1.3)), 24)
  const tailK = bird ? 0.2 : c.kind === 'crawler' ? 0.3 : 1
  const tailYaw = tailK * (Math.sin(t * 1.6) * 0.22 * (1 - mv * 0.5) - sway * 1.5 - Math.sin(TAU * p.phase + Math.PI) * wave * 1.3 + flick * Math.sin(t * 17) * 0.4)
  const tailUp = p.alert * 0.5 + (hop ? air * 0.3 : 0) + crouchTail(p)
  b.tail1.rotation.y = tailYaw; b.tail1.rotation.x = tailUp
  b.tail2.rotation.y = tailYaw * 0.9 + Math.sin(t * 1.6 - 0.9) * 0.15; b.tail2.rotation.x = tailUp * 0.7 + Math.sin(t * 1.1) * 0.05
}
const crouchTail = (p: Pose) => p.crouch * 0.2

/** Per-animal setup: which way each model faces and where its legs, head and tail are. */
export const RIGS: Record<string, RigCfg> = {
  // Walkers
  'european-badger': { kind: 'quad', face: '+z', legTop: 0.42, headFrom: 0.8, neckY: 0.62, tailTo: 0.1, swing: 0.7, gate: 0.2 },
  'raccoon': { kind: 'quad', face: '+z', legTop: 0.48, headFrom: 0.78, neckY: 0.7, tailTo: 0.25, swing: 0.62, gate: 0.2 },
  'striped-skunk': { kind: 'quad', face: '+z', legTop: 0.34, headFrom: 0.8, neckY: 0.5, tailTo: 0.38, swing: 0.6, gate: 0.2 },
  'virginia-opossum': { kind: 'quad', face: '+z', legTop: 0.4, headFrom: 0.72, neckY: 0.55, tailTo: 0.3, swing: 0.6, gate: 0.2 },
  'north-american-porcupine': { kind: 'quad', face: '+z', legTop: 0.26, headFrom: 0.82, neckY: 0.5, tailTo: 0.15, swing: 0.5, gate: 0.4 },
  'european-hedgehog': { kind: 'quad', face: '+z', legTop: 0.27, headFrom: 0.86, neckY: 0.4, tailTo: 0.05, swing: 0.9, gate: 0.3 },
  'american-mink': { kind: 'quad', face: '+z', legTop: 0.42, headFrom: 0.8, neckY: 0.6, tailTo: 0.32, swing: 0.7, gate: 0.2 },
  'pine-marten': { kind: 'quad', face: '+z', legTop: 0.42, headFrom: 0.8, neckY: 0.6, tailTo: 0.32, swing: 0.7, gate: 0.2 },
  'river-otter': { kind: 'quad', face: '+z', legTop: 0.4, headFrom: 0.8, neckY: 0.6, tailTo: 0.3, swing: 0.65, gate: 0.2, wave: 0.05 },
  'spotted-salamander': { kind: 'crawler', face: '+z', legTop: 0.45, headFrom: 0.82, neckY: 0.5, tailTo: 0.3, swing: 0.7, gate: 0.2, wave: 0.28 },
  'painted-turtle': { kind: 'crawler', face: '+z', legTop: 0.42, headFrom: 0.84, neckY: 0.45, tailTo: 0.06, swing: 0.5, gate: 0.35 },
  // Birds (two legs)
  'robin': { kind: 'biped', face: '+z', legTop: 0.3, headFrom: 0.72, neckY: 0.75, tailTo: 0.25, swing: 0.7 },
  'blue-jay': { kind: 'biped', face: '+z', legTop: 0.3, headFrom: 0.72, neckY: 0.75, tailTo: 0.28, swing: 0.7 },
  'red-cardinal': { kind: 'biped', face: '+z', legTop: 0.28, headFrom: 0.72, neckY: 0.75, tailTo: 0.28, swing: 0.7 },
  'eurasian-magpie': { kind: 'biped', face: '+z', legTop: 0.3, headFrom: 0.78, neckY: 0.7, tailTo: 0.4, swing: 0.7 },
  'mallard-duck': { kind: 'biped', face: '+z', legTop: 0.3, headFrom: 0.74, neckY: 0.7, tailTo: 0.2, swing: 0.6, legSpread: 0.12 },
  'wild-turkey': { kind: 'biped', face: '+z', legTop: 0.42, headFrom: 0.5, neckY: 0.8, tailTo: 0.1, swing: 0.6, legSpread: 0.1 },
  // Frogs and toads
  'american-bullfrog': { kind: 'quad', face: '+z', legTop: 0.4, headFrom: 0.78, neckY: 0.55, tailTo: 0, swing: 0.6, gate: 0.2 },
  'common-toad': { kind: 'quad', face: '+z', legTop: 0.4, headFrom: 0.78, neckY: 0.55, tailTo: 0, swing: 0.6, gate: 0.2 },
  // Sitting upright
  'red-squirrel': { kind: 'upright', face: '+z', legTop: 0.16, headFrom: 0.68, neckY: 0.7, tailZ: -0.14, swing: 0.7, legSpread: 0.2 },
  'eastern-chipmunk': { kind: 'upright', face: '+z', legTop: 0.16, headFrom: 0.68, neckY: 0.7, tailZ: -0.14, swing: 0.7, legSpread: 0.2 },
  'european-brown-hare': { kind: 'upright', face: '+z', legTop: 0.16, headFrom: 0.72, neckY: 0.7, tailZ: -0.3, swing: 0.7, legSpread: 0.2 },
  'gray-squirrel': { kind: 'upright', face: '+z', legTop: 0.16, headFrom: 0.68, neckY: 0.7, tailZ: -0.14, swing: 0.7, legSpread: 0.2 },
  'fox-squirrel': { kind: 'upright', face: '+z', legTop: 0.16, headFrom: 0.68, neckY: 0.7, tailZ: -0.14, swing: 0.7, legSpread: 0.2 },
  'pileated-woodpecker': { kind: 'upright', face: '+z', legTop: 0.2, headFrom: 0.72, neckY: 0.72, tailZ: -0.1, swing: 0.5, legSpread: 0.2 },
  'field-mouse': { kind: 'upright', face: '+z', legTop: 0.16, headFrom: 0.7, neckY: 0.7, tailZ: -0.2, swing: 0.7, legSpread: 0.2 },
  'weasel': { kind: 'upright', face: '+z', legTop: 0.16, headFrom: 0.72, neckY: 0.7, tailZ: -0.3, swing: 0.7, legSpread: 0.2 },
  'cottontail-rabbit': { kind: 'upright', face: '+z', legTop: 0.16, headFrom: 0.72, neckY: 0.7, tailZ: -0.3, swing: 0.7, legSpread: 0.2 },
  'yellow-bellied-marmot': { kind: 'upright', face: '+z', legTop: 0.14, headFrom: 0.72, neckY: 0.7, tailZ: -0.3, swing: 0.6, legSpread: 0.2 },
  'north-american-beaver': { kind: 'upright', face: '+z', legTop: 0.14, headFrom: 0.72, neckY: 0.7, tailZ: -0.3, swing: 0.6, legSpread: 0.2 },
  'groundhog': { kind: 'upright', face: '+z', legTop: 0.14, headFrom: 0.72, neckY: 0.7, tailZ: -0.3, swing: 0.6, legSpread: 0.2 },
  // Flyer (lies flat in its file, head along its +Y)
  'honey-bee': { kind: 'flyer', face: '+z', legTop: 0, headFrom: 0.8, neckY: 0.5, tailTo: 0.3, wingY: 0.03 },
  'blue-dragonfly': { kind: 'flyer', face: '-z', pre: [-Math.PI / 2, 0, 0], legTop: 0, headFrom: 0.8, neckY: 0.5, tailTo: 0.3 },
}
