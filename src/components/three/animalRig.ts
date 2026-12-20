import * as THREE from 'three'

/**
 * Bone helpers for the animals:
 *  - PoseLayer: small bone rotations added on top of whatever the animation
 *    clip (or the rest pose) says, undone again before the next frame, so they
 *    never pile up on bones the clip doesn't animate.
 *  - Gait: a four-legged walk / trot driven by distance travelled, for models
 *    that ship without walk animations (the deer and fox files).
 *  - lookAt: turns the head and neck toward something (you, the fire …).
 */

const _q = new THREE.Quaternion()
const _dq = new THREE.Quaternion()
const _axis = new THREE.Vector3()

export class PoseLayer {
  private saved = new Map<THREE.Bone, THREE.Quaternion>()
  private touched = new Set<THREE.Bone>()

  /** Call before the mixer updates: puts every bone back as it was before last frame's tweaks. */
  restore() {
    for (const b of this.touched) b.quaternion.copy(this.saved.get(b)!)
    this.touched.clear()
  }

  /**
   * Rotate a bone by `angle` around a world-space axis through its own pivot.
   * Bones lower in the same chain stay correct as long as every rotation in
   * one frame uses the same axis (parent world matrices are from before the tweak).
   */
  rotateWorld(bone: THREE.Bone, axisWorld: THREE.Vector3, angle: number) {
    if (Math.abs(angle) < 1e-5) return
    if (!this.touched.has(bone)) {
      let s = this.saved.get(bone)
      if (!s) { s = new THREE.Quaternion(); this.saved.set(bone, s) }
      s.copy(bone.quaternion)
      this.touched.add(bone)
    }
    if (bone.parent) bone.parent.getWorldQuaternion(_q).invert()
    else _q.identity()
    _axis.copy(axisWorld).applyQuaternion(_q).normalize()
    _dq.setFromAxisAngle(_axis, angle)
    bone.quaternion.premultiply(_dq)
  }
}

// ── Leg detection ────────────────────────────────────────────────────────────
export interface Leg {
  front: boolean
  left: boolean
  /** [upper, middle, lower] — any can be missing */
  bones: (THREE.Bone | null)[]
}

const BIPED_SEG: Record<string, [number, boolean]> = {
  thigh: [0, false], calf: [1, false], horselink: [2, false],
  upperarm: [0, true], forearm: [1, true], hand: [2, true],
}

/** Which leg (and which segment of it) a bone is, from common rig naming styles. */
function legOf(name: string): { front: boolean; left: boolean; seg: number } | null {
  let m = name.match(/Leg([FB])([LR])([123])(?![0-9])/i)            // LegFR1 (deer, rabbit)
  if (m) return { front: m[1].toUpperCase() === 'F', left: m[2].toUpperCase() === 'L', seg: +m[3] - 1 }
  m = name.match(/([LR])([FB])Leg([123])(?![0-9])/i)                // RigLFLeg1 (elk)
  if (m) return { front: m[2].toUpperCase() === 'F', left: m[1].toUpperCase() === 'L', seg: +m[3] - 1 }
  m = name.match(/(?:^|[ _])([LR])[ _](Thigh|Calf|HorseLink|UpperArm|Forearm|Hand)(?![a-z])/i) // L Thigh (fox)
  if (m) {
    const [seg, front] = BIPED_SEG[m[2].toLowerCase()]
    return { front, left: m[1].toUpperCase() === 'L', seg }
  }
  return null
}

export function findLegs(root: THREE.Object3D): Leg[] {
  const legs = new Map<string, Leg>()
  root.traverse((o) => {
    const b = o as THREE.Bone
    if (!b.isBone) return
    const info = legOf(b.name)
    if (!info) return
    const key = `${info.front ? 'F' : 'B'}${info.left ? 'L' : 'R'}`
    let leg = legs.get(key)
    if (!leg) { leg = { front: info.front, left: info.left, bones: [null, null, null] }; legs.set(key, leg) }
    if (!leg.bones[info.seg]) leg.bones[info.seg] = b
  })
  return [...legs.values()].filter((l) => l.bones[0])
}

// ── Gait ─────────────────────────────────────────────────────────────────────
// Phase offsets: walk is a four-beat lateral sequence (LH, LF, RH, RF);
// trot moves diagonal pairs together.
const WALK_OFF = { BL: 0, FL: 0.25, BR: 0.5, FR: 0.75 }
const TROT_OFF = { FL: 0, BR: 0, FR: 0.5, BL: 0.5 }

export class Gait {
  phase = 0
  weight = 0
  constructor(public legs: Leg[], public stride: number) {}
  get usable() { return this.legs.length >= 4 }

  /**
   * After the mixer has posed the skeleton (and world matrices are fresh):
   * swing the legs by the distance moved this frame. Returns a small body bob.
   * `lateral` is the animal's left-right axis in world space; a positive turn
   * about it swings a leg backward.
   */
  apply(layer: PoseLayer, lateral: THREE.Vector3, moved: number, speed: number, running: boolean, dt: number) {
    const want = speed > 0.08 ? 1 : 0
    this.weight += (want - this.weight) * (1 - Math.exp(-7 * dt))
    const len = this.stride * (running ? 1.7 : 1)
    this.phase = (this.phase + moved / len) % 1
    if (this.weight < 0.01) return 0
    const A = (running ? 0.62 : 0.36) * this.weight       // hip / shoulder swing (rad)
    const B = (running ? 1.0 : 0.62) * this.weight        // knee / hock fold while the hoof is in the air
    const offs = running ? TROT_OFF : WALK_OFF
    for (const leg of this.legs) {
      const key = `${leg.front ? 'F' : 'B'}${leg.left ? 'L' : 'R'}` as keyof typeof WALK_OFF
      const p = (this.phase + offs[key]) * Math.PI * 2
      // Stance: foot sweeps back on the ground; swing: it lifts and comes forward
      const swing = -A * Math.cos(p)
      const lift = Math.max(0, -Math.sin(p))
      const [upper, mid, lower] = leg.bones
      if (upper) layer.rotateWorld(upper, lateral, swing)
      if (leg.front) {
        if (mid) layer.rotateWorld(mid, lateral, -0.25 * B * lift)
        if (lower) layer.rotateWorld(lower, lateral, B * lift)
      } else {
        if (mid) layer.rotateWorld(mid, lateral, 0.7 * B * lift)
        if (lower) layer.rotateWorld(lower, lateral, -0.6 * B * lift)
      }
    }
    // Body rises a touch as legs pass under it (twice per stride)
    return Math.pow(Math.sin(this.phase * Math.PI * 2), 2) * this.weight * (running ? 0.03 : 0.012)
  }
}

// ── Head look ────────────────────────────────────────────────────────────────
const UP = new THREE.Vector3(0, 1, 0)
const _hp = new THREE.Vector3()

export interface LookState { yaw: number; pitch: number }

/**
 * Smoothly turns the head (and neck, if there is one) toward `target`, or back
 * to straight ahead when it's null. Limits keep it to what a real neck can do.
 */
export function lookAt(
  layer: PoseLayer, head: THREE.Bone | null, neck: THREE.Bone | null,
  bodyYaw: number, lateral: THREE.Vector3, target: THREE.Vector3 | null,
  look: LookState, dt: number, nod = 0,
) {
  if (!head) return
  let yaw = 0, pitch = 0
  if (target) {
    head.getWorldPosition(_hp)
    const dx = target.x - _hp.x, dz = target.z - _hp.z
    const a = Math.atan2(dx, dz) - bodyYaw
    yaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(a), Math.cos(a)), -1.15, 1.15)
    pitch = THREE.MathUtils.clamp(Math.atan2(target.y - _hp.y, Math.hypot(dx, dz)), -0.55, 0.45)
    // Can't look straight behind: past the limit it just looks to the side
    if (Math.abs(a) > 2.4) pitch *= 0.4
  }
  const k = 1 - Math.exp(-3.5 * dt)
  look.yaw += (yaw - look.yaw) * k
  look.pitch += (pitch - look.pitch) * k
  const split = neck ? 0.45 : 0
  // Turn about the world up axis first …
  if (neck) {
    layer.rotateWorld(neck, UP, look.yaw * split)
    neck.updateMatrixWorld(true)       // the head below it needs the new neck pose
  }
  layer.rotateWorld(head, UP, look.yaw * (1 - split))
  // … then tilt about the head's own left-right axis (positive tips the nose down)
  _headLat.copy(lateral).applyAxisAngle(UP, look.yaw)
  layer.rotateWorld(head, _headLat, -look.pitch + nod)
}
const _headLat = new THREE.Vector3()

// ── Life: breathing, tail and ears ───────────────────────────────────────────
// Some models only ship a near-motionless standing clip (the fox's barely
// moves), so a still animal looked like a statue. This adds the small things a
// live one does all the time, on top of whatever the clip says.
export interface LifeBones { spine: THREE.Bone[]; tail: THREE.Bone[]; ears: THREE.Bone[]; head: THREE.Bone | null }

export function findLifeBones(root: THREE.Object3D): LifeBones {
  const spine: THREE.Bone[] = [], tail: THREE.Bone[] = [], ears: THREE.Bone[] = []
  let head: THREE.Bone | null = null
  root.traverse((o) => {
    const b = o as THREE.Bone
    if (!b.isBone) return
    const n = b.name
    // Just the root segments of each chain (Tail1, Tail2…, EarL1, Spine1, Chest): the rest follow
    if (/^(Rig)?Tail[LMR]?[1-4]_\d+$/i.test(n)) tail.push(b)
    else if (/^(Rig)?(L|R)?Ear(L|R)?1_\d+$/i.test(n)) ears.push(b)
    else if (/^(Rig)?(Spine[12]?|Chest)_\d+$/i.test(n)) spine.push(b)
    else if (!head && /^(Rig)?Head_?\d*_\d+$/i.test(n)) head = b
  })
  // Only the first three of a tail chain: the tip follows
  tail.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  return { spine: spine.slice(0, 6), tail: tail.slice(0, 3), ears: ears.slice(0, 2), head }
}

/**
 * @param stillness 1 when standing, 0 when moving (the walk has its own motion)
 */
export function alive(
  layer: PoseLayer, bones: LifeBones, lateral: THREE.Vector3, t: number, seed: number, stillness: number,
) {
  if (stillness < 0.02) return
  // Breathing: the ribcage rises and falls, a few times a breath cycle
  const breath = Math.sin(t * 1.9 + seed) * 0.5 + Math.sin(t * 0.55 + seed * 2) * 0.15
  for (let i = 0; i < bones.spine.length; i++) {
    layer.rotateWorld(bones.spine[i], lateral, breath * 0.012 * stillness / Math.sqrt(bones.spine.length))
  }
  // Head: slowly looks about (a still animal turns its head, sniffs, glances back), so none ever stands like a statue
  if (bones.head) {
    const look = Math.sin(t * 0.43 + seed * 1.3) * 0.38 + Math.sin(t * 0.17 + seed * 2.9) * 0.3
    const nod = Math.sin(t * 0.31 + seed) * 0.12 + Math.max(0, Math.sin(t * 0.21 + seed * 4)) ** 6 * 0.25
    layer.rotateWorld(bones.head, UP, look * stillness)
    layer.rotateWorld(bones.head, lateral, nod * stillness)
  }
  // Tail: a lazy sway, with a quick flick now and then
  const flick = Math.max(0, Math.sin(t * 0.37 + seed * 3.1)) ** 24
  for (let i = 0; i < bones.tail.length; i++) {
    layer.rotateWorld(bones.tail[i], UP, (Math.sin(t * 0.9 + seed + i * 0.5) * 0.12 + flick * Math.sin(t * 14) * 0.35) * stillness / (i + 1))
  }
  // Ears: each twitches now and then, on its own
  for (let i = 0; i < bones.ears.length; i++) {
    const tw = Math.max(0, Math.sin(t * (0.23 + i * 0.07) + seed * (4 + i))) ** 30
    layer.rotateWorld(bones.ears[i], UP, (i ? -1 : 1) * tw * Math.sin(t * 22) * 0.35 * stillness)
  }
}
