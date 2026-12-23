import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { playerPos } from '../../world/shared'
import { useForestStore } from '../../store/useForestStore'
import { useNight, isIndoors } from '../../world/night'
import { cinematic } from '../../world/cinematic'
import { terrainHeight } from '../../world/layout'
import { useView, view } from '../../world/view'
import { retargetClip } from './retarget'
/**
 * You: a whole person, not just a pair of hands. A real human model (Ready
 * Player Me, from the three.js examples) that walks, runs and stands about with
 * motion-captured moves (Mixamo, retargeted onto its skeleton).
 *
 * First person: the body stands just behind your eyes, its head tucked away, so
 * looking down you see your chest, legs and feet, and you cast a shadow.
 * Third person (T): the camera sits behind your shoulder and you see all of it.
 * Indoors, sitting, sleeping and in the story's film moments it's always your own eyes.
 */
const BODY_URL = '/models/player/player.glb'
const MOVES_URL = '/models/player/moves.glb'
/** Your eyes are this high (PlayerController's EYE_HEIGHT) */
const EYE = 1.65
/** The body stands this far behind your eyes in first person (m) */
const BACK = 0.2
/** Third person: how far behind and above you the camera sits, and how far off to the right */
const TP = { back: 2.7, up: 0.35, side: 0.45 }
const _dir = new THREE.Vector3(), _side = new THREE.Vector3()

export default function PlayerBody() {
  const { scene } = useGLTF(BODY_URL)
  const moves = useGLTF(MOVES_URL)
  const camera = useThree((s) => s.camera)

  const rig = useMemo(() => {
    // (Its own copy: React may run this twice, and a model can only stand in one place)
    const model = cloneSkinned(scene)
    model.updateMatrixWorld(true)
    const names = new Set<string>()
    let head: THREE.Object3D | null = null, eye: THREE.Object3D | null = null
    model.traverse((o) => {
      names.add(o.name)
      if (o.name === 'Head') head = o
      if (o.name === 'LeftEye') eye = o
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.userData.rfNoLift = true
      }
    })
    // Sized so its eyes are at your eye height
    const eyeY = eye ? (eye as THREE.Object3D).getWorldPosition(new THREE.Vector3()).y : 1.75
    const scale = EYE / eyeY
    model.scale.setScalar(scale)
    const holder = new THREE.Group()
    holder.add(model)
    // The moves, onto this skeleton: motion-captured rotations, carried over in world space (retarget.ts),
    // measured from the source's T-pose
    const mixer = new THREE.AnimationMixer(model)
    const tpose = moves.animations.find((a) => a.name === 'TPose')
    const clip = (name: string) => mixer.clipAction(retargetClip(moves.scene, model, moves.animations.find((a) => a.name === name)!, tpose))
    const walk = clip('Walk'), run = clip('Run')
    // Standing still: upright and relaxed (the walk's first moment, held), not the soldier's wide stance
    const idle = mixer.clipAction(walk.getClip().clone())
    idle.timeScale = 0
    for (const a of [idle, walk, run]) { a.play(); a.setEffectiveWeight(0) }
    idle.setEffectiveWeight(1)
    return { holder, model, mixer, idle, walk, run, head: head as THREE.Object3D | null }
  }, [scene, moves])

  // T: first person / third person (not while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement
      if (e.code !== 'KeyT' || e.repeat || e.ctrlKey || a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return
      useView.getState().toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const root = useRef<THREE.Group>(null)
  useEffect(() => {
    const g = root.current
    if (!g) return
    g.add(rig.holder)
    return () => { g.remove(rig.holder) }
  }, [rig])

  const st = useRef({ lx: NaN, lz: NaN, speed: 0, yaw: 0 })
  // Dev only: for tests
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfBody = { view, useView, root: () => root.current, speed: () => st.current.speed, camera: () => camera }
  }, [camera])
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const g = root.current
    if (!g || dt <= 0) return
    const s = st.current
    const f = useForestStore.getState()
    const awake = useNight.getState().awake
    // How fast you're going (from where you are now and a moment ago)
    if (Number.isNaN(s.lx)) { s.lx = playerPos.x; s.lz = playerPos.z }
    const moved = Math.hypot(playerPos.x - s.lx, playerPos.z - s.lz)
    s.lx = playerPos.x; s.lz = playerPos.z
    const v = moved > 2 ? 0 : moved / dt                  // (a jump across the map is a teleport)
    s.speed += (v - s.speed) * (1 - Math.exp(-8 * dt))
    // Sitting, asleep or in the story's film moments: no body (and your own eyes)
    // (In a story cutscene you're seen standing where you are; in the escape film, not at all)
    const hidden = f.seated || !awake || (cinematic.active && !cinematic.hold)
    const behind = !hidden && !cinematic.active && useView.getState().third && !isIndoors(playerPos.x, playerPos.z)
    view.behind = behind
    g.visible = !hidden
    if (hidden) return
    if (!cinematic.active) {
    // Facing where you look
    const yaw = camera.rotation.y
    let dy = yaw + Math.PI - s.yaw
    dy = Math.atan2(Math.sin(dy), Math.cos(dy))
    s.yaw += dy * (1 - Math.exp(-(s.speed > 0.4 ? 14 : 6) * dt))
    // Stand under your eyes, a little behind them
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw)
    g.position.set(camera.position.x - fx * BACK, camera.position.y - EYE, camera.position.z - fz * BACK)
    g.rotation.set(0, s.yaw, 0)
    }
    // Stand, walk or run, blended by speed (and played at the speed you're going)
    const sp = s.speed
    const wRun = THREE.MathUtils.clamp((sp - 2.6) / 1.6, 0, 1)
    const wIdle = THREE.MathUtils.clamp(1 - sp / 0.7, 0, 1)
    const wWalk = Math.max(0, 1 - wRun - wIdle)
    rig.idle.setEffectiveWeight(wIdle)
    rig.walk.setEffectiveWeight(wWalk)
    rig.run.setEffectiveWeight(wRun)
    rig.walk.timeScale = THREE.MathUtils.clamp(sp / 1.45, 0.6, 1.7)
    rig.run.timeScale = THREE.MathUtils.clamp(sp / 4.6, 0.75, 1.4)
    rig.mixer.update(dt)
    // First person: tuck the head away (you're looking out of it)
    if (rig.head) rig.head.scale.setScalar(behind || cinematic.active ? 1 : 0.001)
    // Third person: the camera moves back over your shoulder (never into the ground)
    if (behind) {
      camera.getWorldDirection(_dir)
      _side.set(-_dir.z, 0, _dir.x).normalize()
      camera.position.addScaledVector(_dir, -TP.back).addScaledVector(_side, TP.side)
      camera.position.y += TP.up
      const floor = terrainHeight(camera.position.x, camera.position.z) + 0.35
      if (camera.position.y < floor) camera.position.y = floor
    }
  })
  return <group ref={root} />
}
useGLTF.preload(BODY_URL)
useGLTF.preload(MOVES_URL)
