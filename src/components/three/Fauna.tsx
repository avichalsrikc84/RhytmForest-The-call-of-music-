import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seededRNG } from '../../utils/rng'
import { daylight } from '../../world/timeOfDay'
import { CAMPFIRE_XZ } from '../../world/layout'
import { ambienceHub } from './Ambience'

/**
 * Bats over the clearing and the cabin at dusk and at night: one draw call, no lights.
 * (Frogs, dragonflies and the rest of the small animals are in Critters.)
 */

const dummy = new THREE.Object3D()
const wing = new THREE.Object3D()
const m4 = new THREE.Matrix4()
const mPart = new THREE.Matrix4()

function colorize(g: THREE.BufferGeometry, hex: string) {
  const c = new THREE.Color(hex)
  const n = g.attributes.position.count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  return g
}
function part(g: THREE.BufferGeometry, hex: string, pos: [number, number, number], scale: [number, number, number]) {
  const o = new THREE.Object3D()
  o.position.set(...pos); o.scale.set(...scale); o.updateMatrix()
  const c = g.clone().applyMatrix4(o.matrix)
  const ng = c.index ? c.toNonIndexed() : c
  ng.deleteAttribute('uv')
  return colorize(ng, hex)
}

function batBodyGeometry() {
  const s = new THREE.SphereGeometry(1, 8, 6)
  return mergeGeometries([
    part(s, '#17120f', [0, 0, 0], [0.028, 0.028, 0.06]),
    part(s, '#17120f', [0, 0.004, 0.06], [0.022, 0.022, 0.024]),
    part(s, '#17120f', [0.012, 0.028, 0.068], [0.006, 0.016, 0.004]),   // ears
    part(s, '#17120f', [-0.012, 0.028, 0.068], [0.006, 0.016, 0.004]),
  ])!
}
function batWingGeometry() {
  // Scalloped membrane, hinged at the shoulder (x = 0), pointing along +x
  const v = [0, 0, 0.03, 0.12, 0, 0.05, 0.2, 0, 0.0, 0.12, 0, -0.04, 0.0, 0, -0.07]
  const idx = [0, 1, 2, 0, 2, 3, 0, 3, 4]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** A short two-note frog croak, played softly through the forest sound. */
export function croak(vol: number) {
  const ctx = ambienceHub.ctx
  const out = ambienceHub.outdoor ?? ambienceHub.forest
  if (!ctx || !out || ctx.state !== 'running') return
  const t0 = ctx.currentTime
  const base = 150 + Math.random() * 70
  const g = ctx.createGain()
  g.gain.value = 0
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'; lp.frequency.value = 900
  g.connect(lp); lp.connect(out)
  for (let n = 0; n < 2; n++) {
    const s = t0 + n * 0.22
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(base * (n ? 0.9 : 1), s)
    o.frequency.exponentialRampToValueAtTime(base * 0.7, s + 0.18)
    // Rapid pulsing gives the "rrrib" rattle
    const am = ctx.createGain(); am.gain.value = 0.5
    const lfo = ctx.createOscillator(); lfo.frequency.value = 38
    const lg = ctx.createGain(); lg.gain.value = 0.5
    lfo.connect(lg); lg.connect(am.gain)
    o.connect(am); am.connect(g)
    g.gain.setValueAtTime(0, s)
    g.gain.linearRampToValueAtTime(0.07 * vol, s + 0.03)
    g.gain.linearRampToValueAtTime(0, s + 0.2)
    o.start(s); o.stop(s + 0.22); lfo.start(s); lfo.stop(s + 0.22)
  }
  setTimeout(() => { try { g.disconnect(); lp.disconnect() } catch { /* already gone */ } }, 800)
}

function Bats() {
  const bodyRef = useRef<THREE.InstancedMesh>(null)
  const wingRef = useRef<THREE.InstancedMesh>(null)
  const N = 9
  const bodyGeo = useMemo(batBodyGeometry, [])
  const wingGeo = useMemo(batWingGeometry, [])
  const bodyMat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), [])
  const wingMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1d1714', roughness: 0.95, side: THREE.DoubleSide }), [])
  const bats = useMemo(() => {
    const rng = seededRNG(909)
    return Array.from({ length: N }, () => ({
      cx: CAMPFIRE_XZ.x + (rng() - 0.5) * 16, cz: CAMPFIRE_XZ.z - 2 + (rng() - 0.5) * 14,
      r: 3 + rng() * 6, h: 4 + rng() * 5, sp: 0.6 + rng() * 0.7, ph: rng() * 6.28, dir: rng() < 0.5 ? -1 : 1, wob: 0.5 + rng() * 1.5,
    }))
  }, [])
  useEffect(() => () => { bodyGeo.dispose(); wingGeo.dispose(); bodyMat.dispose(); wingMat.dispose() }, [bodyGeo, wingGeo, bodyMat, wingMat])

  useFrame((s) => {
    const body = bodyRef.current, wings = wingRef.current
    if (!body || !wings) return
    const night = daylight.fireflies
    const show = night > 0.3
    body.visible = wings.visible = show
    if (!show) return
    const t = s.clock.elapsedTime
    for (let i = 0; i < N; i++) {
      const b = bats[i]
      const a = t * b.sp * b.dir + b.ph
      // A looping, wandering circle: erratic like a real bat
      const rr = b.r + Math.sin(t * 0.7 * b.wob + b.ph) * 2
      const x = b.cx + Math.cos(a) * rr, z = b.cz + Math.sin(a) * rr
      const y = b.h + Math.sin(t * 1.3 * b.wob + b.ph) * 1.4 + Math.sin(t * 5 + b.ph) * 0.15
      const vx = -Math.sin(a) * b.dir, vz = Math.cos(a) * b.dir
      dummy.position.set(x, y, z)
      dummy.rotation.set(0, Math.atan2(vx, vz), Math.sin(t * 1.1 + b.ph) * 0.4 * b.dir)
      dummy.scale.setScalar(1.6)
      dummy.updateMatrix()
      body.setMatrixAt(i, dummy.matrix)
      m4.copy(dummy.matrix)
      const flap = Math.sin(t * 16 + b.ph) * 0.9 + 0.1
      for (let w = 0; w < 2; w++) {
        const side = w === 0 ? 1 : -1
        wing.position.set(side * 0.02, 0.01, 0.01)
        wing.rotation.set(0, side > 0 ? 0 : Math.PI, side * flap)
        wing.scale.set(1, 1, 1)
        wing.updateMatrix()
        mPart.multiplyMatrices(m4, wing.matrix)
        wings.setMatrixAt(i * 2 + w, mPart)
      }
    }
    body.instanceMatrix.needsUpdate = true
    wings.instanceMatrix.needsUpdate = true
  })
  return (
    <>
      <instancedMesh ref={bodyRef} args={[bodyGeo, bodyMat, N]} frustumCulled={false} visible={false} />
      <instancedMesh ref={wingRef} args={[wingGeo, wingMat, N * 2]} frustumCulled={false} visible={false} />
    </>
  )
}

// ── Real bats: a rigged model with its own wing-beat, one copy per bat ──────────
const BAT_URL = '/models/fauna/bat.glb'
/** The model is 3.08 units wing tip to wing tip; a real bat's wings span about 35 cm. */
const BAT_SCALE = 0.35 / 3.08
function RealBats() {
  const { scene, animations } = useGLTF(BAT_URL)
  const N = 9
  const flock = useMemo(() => {
    const rng = seededRNG(909)
    return Array.from({ length: N }, () => {
      const holder = new THREE.Group()
      // (The model's head points along -x: turn it to face +z, the way it flies)
      const model = cloneSkinned(scene)
      model.rotation.y = Math.PI / 2
      model.scale.setScalar(BAT_SCALE * (0.85 + rng() * 0.3))
      model.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) { m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; (m.material as THREE.Material).userData.rfNoLift = true }
      })
      holder.add(model)
      const mixer = new THREE.AnimationMixer(model)
      const act = mixer.clipAction(animations[0])
      act.play()
      act.time = rng() * animations[0].duration
      // A real bat beats its wings several times a second; each one a little different
      act.timeScale = 2.3 + rng() * 1.2
      return {
        holder, mixer,
        cx: CAMPFIRE_XZ.x + (rng() - 0.5) * 16, cz: CAMPFIRE_XZ.z - 2 + (rng() - 0.5) * 14,
        r: 3 + rng() * 6, h: 4 + rng() * 5, sp: 0.6 + rng() * 0.7, ph: rng() * 6.28, dir: rng() < 0.5 ? -1 : 1, wob: 0.5 + rng() * 1.5,
      }
    })
  }, [scene, animations])
  const root = useRef<THREE.Group>(null)
  useEffect(() => {
    const g = root.current
    if (!g) return
    for (const b of flock) g.add(b.holder)
    return () => { for (const b of flock) { g.remove(b.holder); b.mixer.stopAllAction() } }
  }, [flock])
  useFrame((s, dt) => {
    const g = root.current
    if (!g) return
    const show = daylight.fireflies > 0.3
    g.visible = show
    if (!show) return
    const t = s.clock.elapsedTime
    const step = Math.min(dt, 0.1)
    for (const b of flock) {
      const a = t * b.sp * b.dir + b.ph
      // A looping, wandering circle: erratic like a real bat, with sudden little dips
      const rr = b.r + Math.sin(t * 0.7 * b.wob + b.ph) * 2
      const x = b.cx + Math.cos(a) * rr, z = b.cz + Math.sin(a) * rr
      const y = b.h + Math.sin(t * 1.3 * b.wob + b.ph) * 1.4 + Math.sin(t * 5 + b.ph) * 0.15
      const vx = -Math.sin(a) * b.dir, vz = Math.cos(a) * b.dir
      b.holder.position.set(x, y, z)
      b.holder.rotation.set(Math.sin(t * 2.3 + b.ph) * 0.15, Math.atan2(vx, vz), Math.sin(t * 1.1 + b.ph) * 0.4 * b.dir)
      b.mixer.update(step)
    }
  })
  return <group ref={root} visible={false} />
}
useGLTF.preload(BAT_URL)

export default function Fauna() {
  // (The simple drawn bats stand in until the real ones have loaded)
  return <Suspense fallback={<Bats />}><RealBats /></Suspense>
}
