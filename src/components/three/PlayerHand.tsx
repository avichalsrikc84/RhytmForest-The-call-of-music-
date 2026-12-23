import { useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { view } from '../../world/view'
import { RoundedBox, useGLTF } from '@react-three/drei'
import { Suspense } from 'react'
import { HANDS_URL } from '../../world/models'
import { useNight } from '../../world/night'
import { extendLoader } from './Animals'
import * as THREE from 'three'
import { useForestStore } from '../../store/useForestStore'
import type { BirdPhase } from '../../store/useForestStore'
import { handAnchor } from '../../world/shared'
import { useAnimals, handFood, type Food } from '../../world/animals'
import { FoodMesh } from './Food'

/** Hand is raised while the bird is coming in and while it sits on the palm. */
const RAISED = new Set<BirdPhase>(['flying_to_hand', 'on_hand', 'listening'])

// Forearm pose in camera space (camera looks down -Z). Pivot = elbow. ry rolls the forearm (π = palm down).
type Pose = { x: number; y: number; z: number; rx: number; ry: number; rz: number }
const DOWN:  Pose = { x: 0.34, y: -0.95, z: -0.5,  rx: -0.3,  ry: 0,       rz: 0.1  }
const UP:    Pose = { x: 0.2,  y: -0.42, z: -0.55, rx: -0.95, ry: 0,       rz: 0.28 }
/** Food held out on the open palm */
const OFFER: Pose = { x: 0.14, y: -0.47, z: -0.62, rx: -1.12, ry: 0,       rz: 0.18 }
/** Reaching down to set food on the ground */
const PLACE: Pose = { x: 0.16, y: -0.82, z: -0.66, rx: -1.4,  ry: 0,       rz: 0.12 }
/** Palm down, reaching forward to stroke */
const PET:   Pose = { x: 0.1,  y: -0.6,  z: -0.7,  rx: -1.42, ry: Math.PI, rz: -0.08 }
const KEYS = ['x', 'y', 'z', 'rx', 'ry', 'rz'] as const

// Right hand, palm up: pinky on the left (-X), index on the right (+X).
const FINGERS = [
  { x: -0.031, len: 0.036 },  // pinky
  { x: -0.011, len: 0.046 },  // ring
  { x:  0.01,  len: 0.05  },  // middle
  { x:  0.03,  len: 0.045 },  // index
]

function smooth(t: number) {
  return t * t * (3 - 2 * t)
}

/**
 * First-person right arm that rises palm-up when the bird is called.
 * Follows the camera every frame and publishes the palm position so the
 * bird can land exactly on it.
 */
function ProceduralHand() {
  const camera = useThree((s) => s.camera)
  const rig    = useRef<THREE.Group>(null)
  const arm    = useRef<THREE.Group>(null)
  const palm   = useRef<THREE.Object3D>(null)
  const glow   = useRef<THREE.PointLight>(null)
  const pose   = useRef<Pose>({ ...DOWN })
  const food   = useRef<THREE.Group>(null)
  const [foodKind, setFoodKind] = useState<Food>('apple')
  const [foodLeft, setFoodLeft] = useState(1)

  const mats = useMemo(() => ({
    skin:   new THREE.MeshStandardMaterial({ color: '#c8957a', roughness: 0.55, metalness: 0 }),
    sleeve: new THREE.MeshStandardMaterial({ color: '#2e4636', roughness: 0.95, metalness: 0 }),
    cuff:   new THREE.MeshStandardMaterial({ color: '#5a3b22', roughness: 0.7,  metalness: 0.05 }),
  }), [])

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const r = rig.current
    const a = arm.current
    if (!r || !a) return

    // Follow the camera (PlayerController has already moved it this frame).
    r.position.copy(camera.position)
    r.quaternion.copy(camera.quaternion)

    // What is the hand doing? The bird comes first, then feeding / petting.
    const t = state.clock.elapsedTime
    const { hand, food: kind } = useAnimals.getState()
    const target = hand === 'feed' ? OFFER : hand === 'place' ? PLACE : hand === 'pet' ? PET : DOWN
    const p = pose.current
    const ease = 1 - Math.exp(-4.5 * dt)
    for (const key of KEYS) p[key] += (target[key] - p[key]) * ease
    const raised = THREE.MathUtils.clamp((p.y - DOWN.y) / (UP.y - DOWN.y), 0, 1)
    const k = smooth(raised)

    // Gentle hold, and a slow stroke while petting
    const stroke = hand === 'pet' ? Math.sin(t * 3.2) : 0
    a.visible = raised > 0.02 || hand !== 'none'
    a.position.set(p.x, p.y + Math.sin(t * 1.6) * 0.004 * k, p.z + stroke * 0.045)
    a.rotation.set(p.rx + stroke * 0.07, p.ry, p.rz)

    // Food on the palm while feeding or setting it down
    const showFood = hand === 'feed' || hand === 'place'
    if (food.current) food.current.visible = showFood
    if (showFood) {
      if (kind !== foodKind) setFoodKind(kind)
      const l = Math.round(handFood.left * 20) / 20
      if (l !== foodLeft) setFoodLeft(l)
    }

    if (glow.current) glow.current.intensity = 0.22 * k
    if (palm.current) palm.current.getWorldPosition(handAnchor)
  })

  return (
    <group ref={rig}>
      {/* Soft warm light so the hand reads at night */}
      <pointLight ref={glow} position={[0.15, -0.1, -0.6]} color="#ffd9a0" intensity={0} distance={1.6} />

      {/* Forearm — pivots at the elbow, extends along +Y */}
      <group ref={arm} visible={false}>
        <mesh position={[0, 0.17, 0]} material={mats.sleeve}>
          <cylinderGeometry args={[0.048, 0.062, 0.34, 20]} />
        </mesh>
        <mesh position={[0, 0.33, 0]} material={mats.cuff}>
          <cylinderGeometry args={[0.05, 0.05, 0.035, 20]} />
        </mesh>
        <mesh position={[0, 0.36, 0]} material={mats.skin}>
          <cylinderGeometry args={[0.031, 0.034, 0.05, 16]} />
        </mesh>

        {/* Hand — built palm-up with fingers along -Z, bent back to sit flat */}
        <group position={[0, 0.385, 0]} rotation={[1.1, 0, -0.25]}>
          <RoundedBox args={[0.088, 0.026, 0.094]} radius={0.011} smoothness={4} position={[0, 0, -0.045]} material={mats.skin} />

          {FINGERS.map((f, i) => (
            <group key={i} position={[f.x, 0.003, -0.088]} rotation={[0.25, 0, 0]}>
              <mesh position={[0, 0, -(f.len / 2 + 0.008)]} rotation={[-Math.PI / 2, 0, 0]} material={mats.skin}>
                <capsuleGeometry args={[0.0095, f.len, 4, 10]} />
              </mesh>
            </group>
          ))}

          {/* Thumb — angled forward and out */}
          <group position={[0.046, 0.002, -0.028]} rotation={[0.15, -0.7, 0]}>
            <mesh position={[0, 0, -0.026]} rotation={[-Math.PI / 2, 0, 0]} material={mats.skin}>
              <capsuleGeometry args={[0.011, 0.034, 4, 10]} />
            </mesh>
          </group>

          {/* Where the bird's feet land */}
          <object3D ref={palm} position={[0, 0.02, -0.06]} />

          {/* Food resting in the palm */}
          <group ref={food} position={[0, 0.013, -0.05]} rotation={[0, 0.4, 0]} visible={false}>
            <FoodMesh kind={foodKind} left={foodLeft} />
          </group>
        </group>
      </group>
    </group>
  )
}

// -- Real arms (src/assets/player/hands.glb) ----------------------------------
// A rigged first-person arms model. Its own camera node is where the animator's
// eye was, so the arms are placed by lining that node up with ours. Each pose
// is a moment from one of its animations, blended smoothly:
//   palm  - right hand open, palm up (the owl lands on it, food rests on it)
//   pray  - both palms open and raised (chanting)
//   pet   - reaching out to stroke
//   place - reaching down to set food on the ground
type ArmPose = 'none' | 'palm' | 'pray' | 'pet' | 'place'
const POSE_CLIP: Record<Exclude<ArmPose, 'none'>, { clip: string; t: number; speed: number }> = {
  palm:  { clip: 'Inspect',   t: 2.55, speed: 0 },
  pray:  { clip: 'Inspect',   t: 1.15, speed: 0 },
  pet:   { clip: 'Take_Loop', t: 0.35, speed: 0 },
  place: { clip: 'Take_Loop', t: 0.5,  speed: 0 },
}
const HIDDEN_Y = -0.6      // arms slide up from below the view

function RealArms({ url }: { url: string }) {
  const camera = useThree((s) => s.camera)
  const { scene, animations } = useGLTF(url, false, false, extendLoader)
  const rig = useRef<THREE.Group>(null)
  const glow = useRef<THREE.PointLight>(null)
  const food = useRef<THREE.Group>(null)
  const [foodKind, setFoodKind] = useState<Food>('apple')
  const [foodLeft, setFoodLeft] = useState(1)
  const state = useRef({ raise: 0 })

  const arms = useMemo(() => {
    let palm: THREE.Object3D | null = null
    scene.traverse((o) => {
      if (!palm && /^DEF-palm\.02\.R/.test(o.name) && !/end/.test(o.name)) palm = o
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const mat = m.material as THREE.Material
      if (/background/i.test(mat.name)) { m.visible = false; return }   // the model's sky card
      m.frustumCulled = false
      m.castShadow = false
      m.receiveShadow = true
      mat.userData.rfNoLift = true
    })
    // Line the model's camera up with ours (its node looks down +X; ours down -Z)
    scene.updateMatrixWorld(true)
    const camNode = scene.getObjectByName('Camera')
    const offset = new THREE.Group()
    offset.matrixAutoUpdate = false
    if (camNode) {
      const eye = camNode.matrixWorld.clone().multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2))
      offset.matrix.copy(eye.invert())
    }
    offset.add(scene)
    const holder = new THREE.Group()
    holder.add(offset)

    // ── Bake each pose once ──
    // Running the animation mixer over 1,000+ bones every frame made chanting
    // and feeding stutter. Instead, each pose is worked out once here, and
    // every frame only blends the bones that actually move between poses.
    const nodes: THREE.Object3D[] = []
    scene.traverse((o) => nodes.push(o))
    const N = nodes.length
    const mixer = new THREE.AnimationMixer(scene)
    const baked: Partial<Record<Exclude<ArmPose, 'none'>, { p: Float32Array; q: Float32Array; s: Float32Array }>> = {}
    for (const [pose, def] of Object.entries(POSE_CLIP) as [Exclude<ArmPose, 'none'>, typeof POSE_CLIP.palm][]) {
      const src = animations.find((a) => a.name.endsWith('|' + def.clip) || a.name === def.clip)
      if (!src) continue
      mixer.stopAllAction()
      const a = mixer.clipAction(src)
      a.reset(); a.play(); a.setEffectiveWeight(1)
      a.time = def.t
      mixer.update(0)
      const p = new Float32Array(N * 3), q = new Float32Array(N * 4), s = new Float32Array(N * 3)
      nodes.forEach((o, i) => { o.position.toArray(p, i * 3); o.quaternion.toArray(q, i * 4); o.scale.toArray(s, i * 3) })
      baked[pose] = { p, q, s }
    }
    mixer.stopAllAction()
    mixer.uncacheRoot(scene)
    // Only the nodes that differ between poses need touching each frame
    const poses = Object.values(baked)
    const moving: number[] = []
    for (let i = 0; i < N; i++) {
      const a = poses[0]
      if (!a) break
      if (poses.some((b) => Math.abs(b.p[i * 3] - a.p[i * 3]) + Math.abs(b.p[i * 3 + 1] - a.p[i * 3 + 1]) + Math.abs(b.p[i * 3 + 2] - a.p[i * 3 + 2]) > 1e-5 ||
        Math.abs(b.q[i * 4] - a.q[i * 4]) + Math.abs(b.q[i * 4 + 1] - a.q[i * 4 + 1]) + Math.abs(b.q[i * 4 + 2] - a.q[i * 4 + 2]) + Math.abs(b.q[i * 4 + 3] - a.q[i * 4 + 3]) > 1e-5 ||
        Math.abs(b.s[i * 3] - a.s[i * 3]) > 1e-5)) moving.push(i)
    }
    // Start in the open-palm pose
    const cur = poses[0] ? { p: poses[0].p.slice(), q: poses[0].q.slice(), s: poses[0].s.slice() } : null
    if (cur) nodes.forEach((o, i) => { o.position.fromArray(cur.p, i * 3); o.quaternion.fromArray(cur.q, i * 4); o.scale.fromArray(cur.s, i * 3) })
    return { holder, nodes, baked, moving, cur, settled: false, last: 'palm' as Exclude<ArmPose, 'none'>, palm: palm as THREE.Object3D | null }
  }, [scene, animations])

  useFrame((frame, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const r = rig.current
    if (!r) return
    r.position.copy(camera.position)
    r.quaternion.copy(camera.quaternion)

    const { hand, food: kind } = useAnimals.getState()
    // (The phoenix lands on the ground in front of you, so calling it doesn't raise a hand)
    const want: ArmPose = useNight.getState().chanting ? 'pray'
      : hand === 'feed' ? 'palm' : hand === 'place' ? 'place' : hand === 'pet' ? 'pet' : 'none'
    const s = state.current
    s.raise += ((want === 'none' ? 0 : 1) - s.raise) * (1 - Math.exp(-5 * dt))
    const k = smooth(THREE.MathUtils.clamp(s.raise, 0, 1))
    // (Third person: your character's own arms are there; no floating hands at the camera)
    r.visible = s.raise > 0.01 && !view.behind
    // Hidden: skip its 1,000+ bones entirely
    r.matrixWorldAutoUpdate = r.visible
    if (!r.visible) { if (food.current) food.current.visible = false; return }

    // Ease the moving bones toward the baked pose (nothing to do once it's reached)
    const target = want === 'none' ? arms.last : want
    if (target !== arms.last) { arms.last = target; arms.settled = false }
    const tgt = arms.baked[target], cur = arms.cur
    if (tgt && cur && !arms.settled) {
      const ease = 1 - Math.exp(-7 * dt)
      let diff = 0
      for (const i of arms.moving) {
        const o = arms.nodes[i]
        for (let c = 0; c < 3; c++) {
          const j = i * 3 + c
          const dp = tgt.p[j] - cur.p[j]; cur.p[j] += dp * ease
          const ds = tgt.s[j] - cur.s[j]; cur.s[j] += ds * ease
          diff = Math.max(diff, Math.abs(dp), Math.abs(ds))
        }
        THREE.Quaternion.slerpFlat(cur.q as unknown as number[], i * 4, cur.q as unknown as number[], i * 4, tgt.q as unknown as number[], i * 4, ease)
        diff = Math.max(diff, Math.abs(tgt.q[i * 4 + 3] - cur.q[i * 4 + 3]))
        o.position.fromArray(cur.p, i * 3)
        o.quaternion.fromArray(cur.q, i * 4)
        o.scale.fromArray(cur.s, i * 3)
      }
      if (diff < 2e-4) arms.settled = true
    }
    // A slow, living sway; a gentle stroke while petting
    const t = frame.clock.elapsedTime
    arms.holder.position.set(0, HIDDEN_Y * (1 - k) + Math.sin(t * 1.5) * 0.004, hand === 'pet' ? Math.sin(t * 3.2) * 0.03 : 0)
    r.updateMatrixWorld(true)

    // Where the owl lands and food sits: the middle of the right palm
    if (arms.palm) arms.palm.getWorldPosition(handAnchor)
    const showFood = hand === 'feed' || hand === 'place'
    if (food.current) {
      food.current.visible = showFood && k > 0.5
      if (showFood) {
        food.current.position.copy(handAnchor)
        food.current.position.y += 0.03
        food.current.rotation.set(0, Math.atan2(-camera.matrixWorld.elements[8], -camera.matrixWorld.elements[10]) + 0.4, 0)
        if (kind !== foodKind) setFoodKind(kind)
        const l = Math.round(handFood.left * 20) / 20
        if (l !== foodLeft) setFoodLeft(l)
      }
    }
    if (glow.current) glow.current.intensity = 0.35 * k
  })

  // Keep the light glued in front of the camera even while the arms are hidden
  useFrame(() => {
    const g = glow.current
    if (!g) return
    g.position.set(0.1, -0.15, -0.45).applyQuaternion(camera.quaternion).add(camera.position)
    if (!rig.current?.visible) g.intensity = 0
  })

  return (
    <>
      {/* Soft warm light so the hands read at night. It lives OUTSIDE the
          hidden arms group: a light that comes and goes changes the scene's
          light count, and every shader would rebuild (a hitch on chant/feed). */}
      <pointLight ref={glow} color="#ffd9a0" intensity={0} distance={1.4} />
      <group ref={rig} visible={false}>
        <primitive object={arms.holder} />
      </group>
      <group ref={food} visible={false}>
        <FoodMesh kind={foodKind} left={foodLeft} />
      </group>
      {/* Every kind of food, hidden, so all their shaders are ready at start (no hitch on first feed) */}
      <group visible={false} position={[0, -50, 0]}>
        <FoodMesh kind="apple" left={1} />
        <FoodMesh kind="carrot" left={1} />
        <FoodMesh kind="acorn" left={1} />
      </group>
    </>
  )
}

/** First-person hands: the real arms model if it's there, otherwise the simple built-in hand. */
export default function PlayerHand() {
  if (!HANDS_URL) return <ProceduralHand />
  return (
    <Suspense fallback={<ProceduralHand />}>
      <RealArms url={HANDS_URL} />
    </Suspense>
  )
}