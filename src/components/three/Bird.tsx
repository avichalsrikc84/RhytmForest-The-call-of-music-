import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { useForestStore } from '../../store/useForestStore'
import type { BirdPhase } from '../../store/useForestStore'
import { birdWorldPos, playerPos } from '../../world/shared'
import { MYSTIC_TREE_XZ, terrainHeight, CABIN } from '../../world/layout'
import { handAnchor } from '../../world/shared'
import { ANIMAL_URLS } from '../../world/animals'
import { extendLoader } from './Animals'

/** If owl.glb is installed, the owl is the messenger instead of the small bird. */
const OWL_URL = ANIMAL_URLS.owl as string | undefined
const OWL_SPAN = 0.85          // wingspan in metres
const OWL_YAW = 0              // turns the model so its face points along the flight

/** Shared between Bird (sets it) and OwlBody (reads it). */
const owlDrive = { flying: false, flare: 0 }

/**
 * Owl model from src/assets/animals/owl.glb. Flaps while flying; perched (on
 * the tree or your hand) it holds the frame where its wings are most folded.
 */
function OwlBody({ url }: { url: string }) {
  const { scene, animations } = useGLTF(url, false, false, extendLoader)
  const { obj, mixer, action, foldAt } = useMemo(() => {
    const model = cloneSkinned(scene) as THREE.Object3D
    model.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true
      m.frustumCulled = false
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      for (const mat of mats) mat.userData.rfNoLift = true
    })
    const obj = new THREE.Group()
    obj.add(model)
    const mixer = new THREE.AnimationMixer(model)
    const clip = animations[0]
    const action = clip ? mixer.clipAction(clip) : null
    const measure = () => {
      obj.updateMatrixWorld(true)
      model.traverse((o) => { const sm = o as THREE.SkinnedMesh; if (sm.isSkinnedMesh) sm.skeleton.update() })
      return new THREE.Box3().setFromObject(model, true)
    }
    // Find the most folded frame (narrowest) and the widest (full wingspan)
    const size = new THREE.Vector3()
    let foldAt = 0, narrow = Infinity, wide = 0
    if (action) {
      action.play()
      for (let i = 0; i <= 24; i++) {
        action.time = (clip.duration * i) / 24
        mixer.update(0)
        const w = measure().getSize(size).x
        if (w < narrow) { narrow = w; foldAt = action.time }
        wide = Math.max(wide, w)
      }
      action.time = foldAt
      mixer.update(0)
    } else {
      wide = measure().getSize(size).x
    }
    // Real wingspan, in the bird group's (scaled) space
    model.scale.multiplyScalar(OWL_SPAN / BIRD_SCALE / Math.max(1e-6, wide))
    // Feet on the palm / branch, centred over it
    const box = measure()
    const c = box.getCenter(new THREE.Vector3())
    model.position.x -= c.x
    model.position.z -= c.z
    model.position.y -= box.min.y + HAND_LIFT / BIRD_SCALE
    obj.rotation.y = OWL_YAW
    return { obj, mixer, action, foldAt }
  }, [scene, animations])

  useFrame((_, rawDt) => {
    if (!action) return
    const dt = Math.min(rawDt, 0.05)
    if (owlDrive.flying) {
      action.timeScale = owlDrive.flare > 0 ? 1.6 : 1
    } else {
      // Perched: settle into the folded pose
      action.timeScale = 0
      action.time = foldAt
    }
    mixer.update(dt)
  })

  return <primitive object={obj} />
}

/** Perch high in the Mystic Tree. */
export const TREE_PERCH = new THREE.Vector3(
  MYSTIC_TREE_XZ.x,
  8.5 + terrainHeight(MYSTIC_TREE_XZ.x, MYSTIC_TREE_XZ.z),
  MYSTIC_TREE_XZ.z,
)

const BIRD_SCALE = 0.8
const HAND_LIFT  = 0.1 * BIRD_SCALE   // body centre above its feet (leg length)

/**
 * Where it sits while it listens to your request: on the ridge log at the
 * top-middle of the roof as seen from the porch and campfire, just behind the
 * front gable (further back, the front of the roof would hide it).
 * Ridge log top: roof underside at the ridge 4.594 m + slab 0.167 − 0.02,
 * plus the log's 0.085 m radius.
 */
export const ROOF_PERCH = new THREE.Vector3(-3.15, 4.826 + HAND_LIFT, CABIN.z)
const TRAIL      = 16

type Flight = { dur: number; arc: number }
// Durations match the timers in useVoiceSearch.
const FLIGHTS: Partial<Record<BirdPhase, Flight>> = {
  flying_to_hand: { dur: 2.2, arc: 3 },
  flying_to_tree: { dur: 2.8, arc: 4 },
}
const RETURN_FLIGHT: Flight = { dur: 2.5, arc: 3 }   // dismissed mid-way → fly home
const HAND_PHASES = new Set<BirdPhase>(['flying_to_hand', 'on_hand', 'listening'])

const COLORS = {
  back:    '#5b3a22',
  wing:    '#4a2f1c',
  primary: '#24170f',
  breast:  '#d9712b',
  belly:   '#eadcc8',
  beak:    '#e0b040',
  leg:     '#3a2a1a',
  eye:     '#0b0b0b',
  glow:    '#ffcf5a',
}

/** Flat wing panel in the XZ plane; leading edge toward +Z, span along ±X. */
function wingGeo(span: number, rootChord: number, tipChord: number, sweep: number, mirror: boolean) {
  const s = new THREE.Shape()
  s.moveTo(0, rootChord / 2)
  s.quadraticCurveTo(span * 0.6, rootChord / 2 - sweep * 0.3, span, tipChord / 2 - sweep)
  s.quadraticCurveTo(span * 1.04, -sweep, span * 0.92, -tipChord / 2 - sweep)
  s.quadraticCurveTo(span * 0.5, -rootChord / 2 - sweep * 0.6, 0, -rootChord / 2)
  s.closePath()
  const g = new THREE.ShapeGeometry(s, 8)
  g.rotateX(Math.PI / 2)
  if (mirror) g.scale(-1, 1, 1)
  g.computeVertexNormals()
  return g
}

/** Fanned tail pointing back (-Z). */
function tailGeo() {
  const s = new THREE.Shape()
  s.moveTo(-0.022, 0)
  s.lineTo(0.022, 0)
  s.lineTo(0.045, -0.11)
  s.quadraticCurveTo(0, -0.128, -0.045, -0.11)
  s.closePath()
  const g = new THREE.ShapeGeometry(s, 6)
  g.rotateX(Math.PI / 2)
  g.computeVertexNormals()
  return g
}

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

export default function Bird() {
  const camera    = useThree((s) => s.camera)
  const clock     = useThree((s) => s.clock)
  const birdPhase = useForestStore((s) => s.birdPhase)

  const root   = useRef<THREE.Group>(null)
  const body   = useRef<THREE.Group>(null)
  const head   = useRef<THREE.Group>(null)
  const tail   = useRef<THREE.Group>(null)
  const legs   = useRef<THREE.Group>(null)
  const rWing  = useRef<THREE.Group>(null)
  const rOuter = useRef<THREE.Group>(null)
  const lWing  = useRef<THREE.Group>(null)
  const lOuter = useRef<THREE.Group>(null)
  const trailRef = useRef<THREE.InstancedMesh>(null)

  const st = useRef({
    phase: 'idle' as BirdPhase,
    start: 0,
    from: TREE_PERCH.clone(),
    flight: null as Flight | null,
    fold: 1,
    flap: 0,
    tilt: 0,
    trailFade: 0,
  })

  const tmp = useMemo(() => ({
    target: new THREE.Vector3(),
    ctrl:   new THREE.Vector3(),
    prev:   TREE_PERCH.clone(),
    look:   new THREE.Vector3(),
    dummy:  new THREE.Object3D(),
    m:      new THREE.Object3D(),
    trail:  Array.from({ length: TRAIL }, () => TREE_PERCH.clone()),
  }), [])

  const geos = useMemo(() => ({
    innerR:  wingGeo(0.15, 0.09, 0.08, 0.012, false),
    innerL:  wingGeo(0.15, 0.09, 0.08, 0.012, true),
    outerR:  wingGeo(0.17, 0.08, 0.035, 0.045, false),
    outerL:  wingGeo(0.17, 0.08, 0.035, 0.045, true),
    covertR: wingGeo(0.13, 0.05, 0.04, 0.01, false),
    covertL: wingGeo(0.13, 0.05, 0.04, 0.01, true),
    tail:    tailGeo(),
  }), [])

  const mats = useMemo(() => ({
    back:    new THREE.MeshStandardMaterial({ color: COLORS.back, roughness: 0.85 }),
    covert:  new THREE.MeshStandardMaterial({ color: COLORS.back, roughness: 0.85, side: THREE.DoubleSide }),
    wing:    new THREE.MeshStandardMaterial({ color: COLORS.wing, roughness: 0.85, side: THREE.DoubleSide }),
    primary: new THREE.MeshStandardMaterial({
      color: COLORS.primary, roughness: 0.8, side: THREE.DoubleSide,
      emissive: COLORS.glow, emissiveIntensity: 0.06,
    }),
    breast:  new THREE.MeshStandardMaterial({ color: COLORS.breast, roughness: 0.8 }),
    belly:   new THREE.MeshStandardMaterial({ color: COLORS.belly, roughness: 0.9 }),
    beak:    new THREE.MeshStandardMaterial({ color: COLORS.beak, roughness: 0.5 }),
    leg:     new THREE.MeshStandardMaterial({ color: COLORS.leg, roughness: 0.8 }),
    // Eyes stay black in daylight (DayCycle brightens other dark colours by day)
    eye:     new THREE.MeshStandardMaterial({ color: COLORS.eye, roughness: 0.15, userData: { rfNoLift: true } }),
    white:   new THREE.MeshBasicMaterial({ color: '#ffffff' }),
  }), [])

  // ── New phase → start a flight if this phase needs one ────────────────────
  useEffect(() => {
    const s = st.current
    const g = root.current
    s.phase = birdPhase
    s.start = clock.elapsedTime
    if (g) {
      s.from.copy(g.position)
      tmp.trail.forEach((v) => v.copy(g.position))
    }
    const farFromPerch = g ? g.position.distanceTo(TREE_PERCH) > 1.5 : false
    s.flight = FLIGHTS[birdPhase] ?? (birdPhase === 'idle' && farFromPerch ? RETURN_FLIGHT : null)
  }, [birdPhase, clock, tmp])

  useFrame((state, rawDt) => {
    const g = root.current
    if (!g || !body.current || !head.current || !tail.current || !legs.current) return
    if (!rWing.current || !rOuter.current || !lWing.current || !lOuter.current) return

    const dt = Math.min(rawDt, 0.05)
    const t  = state.clock.elapsedTime
    const s  = st.current
    const { target, ctrl, prev, look, dummy, m } = tmp

    // Destination: your open palm while it listens (it follows your hand as you
    // walk and look about), or its perch in the Mystic Tree
    if (HAND_PHASES.has(s.phase)) target.copy(handAnchor)
    else target.copy(TREE_PERCH)

    const p = s.flight ? Math.min(1, (t - s.start) / s.flight.dur) : 1
    const flying = !!s.flight && p < 1
    prev.copy(g.position)

    // ── Position: arcing bezier flight, or settle onto the (moving) target ──
    if (flying) {
      const e  = easeInOutCubic(p)
      ctrl.copy(s.from).lerp(target, 0.5)
      ctrl.y = Math.max(s.from.y, target.y) + s.flight!.arc
      const a = (1 - e) * (1 - e)
      const b = 2 * (1 - e) * e
      const c = e * e
      g.position.set(
        a * s.from.x + b * ctrl.x + c * target.x,
        a * s.from.y + b * ctrl.y + c * target.y,
        a * s.from.z + b * ctrl.z + c * target.z,
      )
    } else {
      g.position.lerp(target, 1 - Math.exp(-14 * dt))
    }

    // ── Facing: along the flight path; when sitting, toward the player ──────
    dummy.position.copy(g.position)
    if (flying) {
      look.copy(g.position).sub(prev)
      if (look.lengthSq() > 1e-8) dummy.lookAt(look.add(g.position))
      else dummy.quaternion.copy(g.quaternion)
    } else {
      look.copy(HAND_PHASES.has(s.phase) ? camera.position : playerPos)
      look.y = g.position.y
      dummy.lookAt(look)
    }
    g.quaternion.slerp(dummy.quaternion, 1 - Math.exp(-(flying ? 10 : 5) * dt))

    // ── Landing flare: nose up, faster wingbeats on the last stretch ────────
    const flare = flying && p > 0.78 ? (p - 0.78) / 0.22 : 0
    owlDrive.flying = flying
    owlDrive.flare = flare
    s.tilt += (-flare * 0.7 - s.tilt) * (1 - Math.exp(-8 * dt))
    body.current.rotation.x = s.tilt
    body.current.scale.y = 1 + Math.sin(t * 5) * 0.015      // breathing

    // ── Wings: two-joint flap in flight, folded along the body at rest ──────
    s.fold += ((flying ? 0 : 1) - s.fold) * (1 - Math.exp(-7 * dt))
    s.flap += (flying ? (flare > 0 ? 17 : 11) : 0) * dt
    const open   = 1 - s.fold
    const f1     = Math.sin(s.flap) * 0.9 * open
    const f2     = Math.sin(s.flap - 0.7) * 0.6 * open
    const ruffle = s.fold > 0.9 ? Math.max(0, Math.sin(t * 0.9) * Math.sin(t * 2.3) - 0.85) * 3 : 0
    const droop  = -0.12 * s.fold + ruffle * 0.35
    const roll = -s.fold * 1.25
    rWing.current.rotation.set(roll,  s.fold * 1.45,   f1 + droop, 'YXZ')
    rOuter.current.rotation.set(0,    s.fold * 0.25,   f2)
    lWing.current.rotation.set(roll, -s.fold * 1.45, -(f1 + droop), 'YXZ')
    lOuter.current.rotation.set(0,   -s.fold * 0.25, -f2)

    // ── Head: glances around when perched, tilts to listen to your song ─────
    const listening = s.phase === 'listening' ? 1 : 0
    head.current.rotation.y = (Math.sin(t * 0.9) * 0.35 + Math.sin(t * 2.7) * 0.1) * s.fold * (1 - listening * 0.7)
    head.current.rotation.x = Math.sin(t * 1.3) * 0.07 * s.fold
    head.current.rotation.z += (listening * 0.38 - head.current.rotation.z) * (1 - Math.exp(-5 * dt))
    tail.current.rotation.x = 0.12 + Math.sin(t * 3.1) * 0.06 * s.fold - open * 0.1
    legs.current.visible = s.fold > 0.5

    birdWorldPos.copy(g.position)
    // Dev-only handle for automated checks (removed from production builds)
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfBird = { bird: birdWorldPos, hand: handAnchor, phase: s.phase, flying }

    // ── Golden trail while flying ────────────────────────────────────────────
    const tr = trailRef.current
    if (tr) {
      s.trailFade += ((flying ? 1 : 0) - s.trailFade) * (1 - Math.exp(-4 * dt))
      if (s.trailFade > 0.01) {
        const pts = tmp.trail
        for (let i = TRAIL - 1; i > 0; i--) pts[i].copy(pts[i - 1])
        pts[0].copy(g.position)
        for (let i = 0; i < TRAIL; i++) {
          m.position.copy(pts[i])
          m.scale.setScalar((1 - i / TRAIL) * 0.05 * s.trailFade)
          m.updateMatrix()
          tr.setMatrixAt(i, m.matrix)
        }
        tr.instanceMatrix.needsUpdate = true
        tr.visible = true
      } else {
        tr.visible = false
      }
    }
  })

  return (
    <>
      <group ref={root} position={TREE_PERCH.toArray()} scale={BIRD_SCALE}>
        <pointLight
          position={[0, 0.15, 0]}
          color={COLORS.glow}
          intensity={birdPhase === 'idle' ? 0.25 : HAND_PHASES.has(birdPhase) ? 0.35 : 0.9}
          distance={4}
        />

        <group ref={body}>
          {OWL_URL && (
            <Suspense fallback={null}>
              <OwlBody url={OWL_URL} />
            </Suspense>
          )}
          {/* The small procedural bird, used when there's no owl model */}
          <group visible={!OWL_URL}>
          {/* Torso, breast, belly */}
          <mesh scale={[0.068, 0.064, 0.12]} material={mats.back} castShadow>
            <sphereGeometry args={[1, 24, 18]} />
          </mesh>
          <mesh position={[0, -0.014, 0.045]} scale={[0.06, 0.056, 0.075]} material={mats.breast}>
            <sphereGeometry args={[1, 20, 16]} />
          </mesh>
          <mesh position={[0, -0.03, -0.015]} scale={[0.05, 0.04, 0.07]} material={mats.belly}>
            <sphereGeometry args={[1, 16, 12]} />
          </mesh>

          {/* Head */}
          <group ref={head} position={[0, 0.045, 0.095]}>
            <mesh scale={0.05} material={mats.back}>
              <sphereGeometry args={[1, 20, 16]} />
            </mesh>
            <mesh position={[0, -0.012, 0.018]} scale={[0.04, 0.035, 0.035]} material={mats.breast}>
              <sphereGeometry args={[1, 16, 12]} />
            </mesh>
            <mesh position={[0, -0.004, 0.058]} rotation={[Math.PI / 2, 0, 0]} material={mats.beak}>
              <coneGeometry args={[0.011, 0.034, 10]} />
            </mesh>
            {[1, -1].map((side) => (
              <group key={side}>
                <mesh position={[side * 0.034, 0.012, 0.028]} material={mats.eye}>
                  <sphereGeometry args={[0.0085, 10, 8]} />
                </mesh>
                <mesh position={[side * 0.038, 0.016, 0.033]} material={mats.white}>
                  <sphereGeometry args={[0.0028, 6, 6]} />
                </mesh>
              </group>
            ))}
          </group>

          {/* Tail */}
          <group ref={tail} position={[0, 0.012, -0.095]}>
            <mesh geometry={geos.tail} material={mats.primary} />
          </group>

          {/* Right wing: inner panel + coverts, outer primaries on a second joint */}
          <group ref={rWing} position={[0.05, 0.028, 0.02]}>
            <mesh geometry={geos.innerR} material={mats.wing} castShadow />
            <mesh geometry={geos.covertR} material={mats.covert} position={[0.005, 0.003, 0.02]} />
            <group ref={rOuter} position={[0.15, 0, -0.012]}>
              <mesh geometry={geos.outerR} material={mats.primary} castShadow />
            </group>
          </group>

          {/* Left wing (mirror) */}
          <group ref={lWing} position={[-0.05, 0.028, 0.02]}>
            <mesh geometry={geos.innerL} material={mats.wing} castShadow />
            <mesh geometry={geos.covertL} material={mats.covert} position={[-0.005, 0.003, 0.02]} />
            <group ref={lOuter} position={[-0.15, 0, -0.012]}>
              <mesh geometry={geos.outerL} material={mats.primary} castShadow />
            </group>
          </group>

          {/* Legs + toes — shown only when perched */}
          <group ref={legs} position={[0, -0.06, 0.01]}>
            {[1, -1].map((side) => (
              <group key={side}>
                <mesh position={[side * 0.018, -0.02, 0]} material={mats.leg}>
                  <cylinderGeometry args={[0.004, 0.004, 0.04, 6]} />
                </mesh>
                <mesh position={[side * 0.018, -0.04, 0.012]} rotation={[Math.PI / 2, 0, 0]} material={mats.leg}>
                  <cylinderGeometry args={[0.003, 0.003, 0.03, 5]} />
                </mesh>
              </group>
            ))}
          </group>
          </group>
        </group>
      </group>

      {/* Trail lives in world space; never frustum-culled (its bounds move) */}
      <instancedMesh ref={trailRef} args={[undefined, undefined, TRAIL]} frustumCulled={false} visible={false}>
        <sphereGeometry args={[1, 6, 6]} />
        <meshBasicMaterial color={COLORS.glow} transparent opacity={0.55} depthWrite={false} />
      </instancedMesh>
    </>
  )
}
