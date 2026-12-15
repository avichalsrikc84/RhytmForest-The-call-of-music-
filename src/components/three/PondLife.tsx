import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { playerPos } from '../../world/shared'
import { seededRNG } from '../../utils/rng'
import {
  POND_XF, POND_WATER_Y, POND_BENCH, POND_BENCH_Y,
  pondReady, pondSpots, pondHeight, pondBlocked, loadPondGround,
} from '../../world/pondGround'
import { stripRootMotion } from './Animals'
import { warmObject } from './Performance'

/**
 * Amma's pond, all real models:
 *   the pond itself: a photogrammetry scan of a woodland pond (norgeotloic, CC-BY)
 *   koi under the water (7plus, CC-BY), each swimming with its own tail beat
 *   a white trumpeter swan and a black swan gliding on it (NHM Wien, CC-BY-NC)
 *   greylag geese grazing on the bank (WildMesh_3D, CC-BY-NC)
 *   lily pads and pond weed (Valery.Li, CC-BY)
 * Swans never leave the water; geese never step into it.
 */
const U = (f: string) => `/models/pond/${f}.glb`
export const POND_URLS = ['pond_scan', 'koi', 'swan_white', 'swan_black', 'goose', 'lily', 'pond_weed'].map(U)

/** Life near the pond only moves while you're this close (it's hidden from further away anyway). */
const LIVE_R = 60
const near = () => Math.hypot(playerPos.x - POND_XF.x, playerPos.z - POND_XF.z) < LIVE_R
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

// ── The water: the scan's flat lake surface, with moving ripples ────────────
function waterMaterial() {
  // (Not too glossy: a mirror-smooth surface caught the sun as a white streak that the glow effect blew up)
  const m = new THREE.MeshStandardMaterial({ color: '#2b3324', roughness: 0.26, metalness: 0.15, transparent: true, opacity: 0.74, depthWrite: false })
  m.userData.rfNoLift = true
  const u = { uTime: { value: 0 } }
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = u.uTime
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRfW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRfW = (modelMatrix * vec4(transformed, 1.0)).xz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vRfW;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec2 p = vRfW;
    float a = sin(p.x * 2.1 + uTime * 1.3) + sin(p.y * 2.7 - uTime * 1.1) + sin((p.x + p.y) * 3.9 + uTime * 1.9) * 0.5;
    float b = cos(p.y * 2.3 + uTime * 1.2) + cos(p.x * 3.1 - uTime * 0.9) + cos((p.x - p.y) * 4.3 + uTime * 1.6) * 0.5;
    normal = normalize(normal + vec3(a, b, 0.0) * 0.03);
  }`)
  }
  m.customProgramCacheKey = () => 'rf-pond-water'
  return { m, u }
}

// ── The scan ─────────────────────────────────────────────────────────────────
const _prepared = new WeakSet<THREE.Object3D>()
function PondScan({ onReady }: { onReady: () => void }) {
  const { scene } = useGLTF(U('pond_scan'))
  const water = useMemo(waterMaterial, [])
  useMemo(() => {
    if (_prepared.has(scene)) return
    _prepared.add(scene)
    // (Its colours, rim and transforms were all prepared ahead of time: bakepond.mjs)
    scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const mat = m.material as THREE.MeshStandardMaterial
      mat.userData.rfNoLift = true
      const n = (m.name + ' ' + (m.parent?.name ?? '') + ' ' + mat.name).toLowerCase()
      if (n.includes('lake')) { m.material = water.m; m.renderOrder = 2; return }
      if (n.includes('rapids') || n.includes('water')) { mat.transparent = true; mat.opacity = 0.8; mat.depthWrite = false; m.renderOrder = 2; return }
      // The scan has its light and shade in its colours already: no need to cast shadows
      m.castShadow = false
      m.receiveShadow = true
    })
  }, [scene, water])
  useEffect(() => { onReady() }, [onReady])
  useFrame((s) => { water.u.uTime.value = s.clock.elapsedTime })
  return (
    <group position={[POND_XF.x, POND_XF.y, POND_XF.z]} rotation={[0, POND_XF.rot, 0]}>
      <primitive object={scene} />
    </group>
  )
}

// ── Helpers ──────────────────────────────────────────────────────────────────
/** All of a model's meshes as instanced meshes, one per part, placed at `mats`. */
function useInstanced(url: string, mats: THREE.Matrix4[], tune?: (m: THREE.MeshStandardMaterial) => void) {
  const { scene } = useGLTF(url)
  return useMemo(() => {
    const g = new THREE.Group()
    scene.updateMatrixWorld(true)
    scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const geo = m.geometry.clone().applyMatrix4(m.matrixWorld)
      const mat = (m.material as THREE.MeshStandardMaterial).clone()
      mat.userData.rfNoLift = true
      tune?.(mat)
      const im = new THREE.InstancedMesh(geo, mat, mats.length)
      mats.forEach((x, i) => im.setMatrixAt(i, x))
      im.instanceMatrix.needsUpdate = true
      im.computeBoundingSphere()
      im.receiveShadow = true
      g.add(im)
    })
    return g
  }, [scene, mats, tune])
}
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3()
const place = (x: number, y: number, z: number, rotY: number, s: number) =>
  new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, rotY, 0)), _s.setScalar(s))

/** Model height at rest, after scaling (for sitting things at the waterline). */
function heightOf(o: THREE.Object3D) {
  const b = new THREE.Box3().setFromObject(o, true)
  return { min: b.min.y, h: b.max.y - b.min.y }
}

/** A swimmer's wandering: picks open-water spots and glides between them. */
interface Swim { x: number; z: number; h: number; tx: number; tz: number; wait: number; speed: number; turn: number }
function newSwim(spots: { x: number; z: number }[], rng: () => number, speed: number, turn: number): Swim {
  const s = spots[Math.floor(rng() * spots.length)]
  return { x: s.x, z: s.z, h: rng() * Math.PI * 2, tx: s.x, tz: s.z, wait: rng() * 3, speed, turn }
}
function stepSwim(w: Swim, spots: { x: number; z: number }[], rng: () => number, dt: number, avoid?: { x: number; z: number }[], pause = 3) {
  const dx = w.tx - w.x, dz = w.tz - w.z
  const d = Math.hypot(dx, dz)
  if (d < 0.4) {
    w.wait -= dt
    if (w.wait <= 0) {
      // Next spot: not too far, and through open water
      for (let k = 0; k < 8; k++) {
        const s = spots[Math.floor(rng() * spots.length)]
        if (Math.hypot(s.x - w.x, s.z - w.z) > 6) continue
        w.tx = s.x; w.tz = s.z; break
      }
      w.wait = 1 + rng() * pause
    }
    return 0
  }
  let want = Math.atan2(dx, dz)
  // Keep clear of the others
  if (avoid) for (const o of avoid) {
    if (o === w) continue
    const ox = w.x - o.x, oz = w.z - o.z, od = Math.hypot(ox, oz)
    if (od < 2 && od > 1e-3) want = Math.atan2(dx / d + (ox / od) * (2 - od), dz / d + (oz / od) * (2 - od))
  }
  w.h += wrap(want - w.h) * Math.min(1, w.turn * dt)
  const v = w.speed * Math.min(1, d / 1.2) * Math.max(0.25, Math.cos(wrap(want - w.h)))
  w.x += Math.sin(w.h) * v * dt
  w.z += Math.cos(w.h) * v * dt
  return v
}

// ── Koi ──────────────────────────────────────────────────────────────────────
const KOI = 10
/**
 * The koi's own material is glossy and nearly white: in sunshine the glow
 * effect turned each fish into a bright streak. Seen through the water it
 * should be a soft, slightly muted shape.
 */
const _koiMats = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>()
function koiMat(src: THREE.MeshStandardMaterial) {
  let m = _koiMats.get(src)
  if (!m) {
    m = src.clone()
    m.roughness = 0.72
    m.color.setRGB(0.62, 0.6, 0.58)
    m.envMapIntensity = 0.3
    m.userData.rfNoLift = true
    _koiMats.set(src, m)
  }
  return m
}
function Koi() {
  const { scene, animations } = useGLTF(U('koi'))
  const spots = useMemo(() => pondSpots('water').filter((s) => s.shore > 0.9), [])
  const fish = useMemo(() => {
    const rng = seededRNG(77)
    return Array.from({ length: KOI }, (_, i) => {
      const o = scene.clone(true)
      o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { m.material = koiMat(m.material as THREE.MeshStandardMaterial); m.frustumCulled = false; m.castShadow = false } })
      const mixer = new THREE.AnimationMixer(o)
      const clip = animations[0]
      if (clip) { const a = mixer.clipAction(clip); a.play(); a.time = rng() * clip.duration; a.timeScale = 0.8 + rng() * 0.6 }
      const s = 0.075 + rng() * 0.03                  // 0.48–0.67 m long
      o.scale.setScalar(s)
      return { o, mixer, swim: newSwim(spots, rng, 0.35 + rng() * 0.3, 1.6), depth: 0.22 + rng() * 0.3, ph: i * 1.7, rng }
    })
  }, [scene, animations, spots])
  useFrame((st, dt) => {
    if (!near() || !spots.length) return
    const t = st.clock.elapsedTime
    for (const f of fish) {
      const v = stepSwim(f.swim, spots, f.rng, dt, undefined, 2)
      // The model faces +x: heading h (forward = sin h, cos h) → rotation h − π/2
      f.o.position.set(f.swim.x, POND_WATER_Y - f.depth + Math.sin(t * 0.7 + f.ph) * 0.04, f.swim.z)
      f.o.rotation.set(0, f.swim.h - Math.PI / 2, 0)
      f.mixer.update(dt * (0.6 + v * 1.6))
    }
  })
  return <>{fish.map((f, i) => <primitive key={i} object={f.o} />)}</>
}

// ── Swans: glide slowly, bob on the ripples, now and then turn their heads ──
function Swan({ url, faceZ, length, seed, others }: { url: string; faceZ: 1 | -1; length: number; seed: number; others: Swim[] }) {
  const { scene } = useGLTF(url)
  const spots = useMemo(() => pondSpots('water').filter((s) => s.shore > 1.4), [])
  const rig = useMemo(() => {
    const o = scene.clone(true)
    let depth = 1
    o.traverse((c) => {
      const m = c as THREE.Mesh
      if (!m.isMesh) return
      // (Its feathers were smoothed ahead of time, when the scan was simplified)
      const mat = m.material as THREE.MeshStandardMaterial
      mat.userData.rfNoLift = true
      mat.roughness = 0.9
      m.castShadow = true
    })
    const box = new THREE.Box3().setFromObject(o)
    depth = box.max.z - box.min.z
    o.scale.setScalar(length / depth)
    const { min, h } = heightOf(o)
    const holder = new THREE.Group()
    holder.add(o)
    // It's a standing mount: sink the legs, the waterline a third of the way up its body
    o.position.y = -min - h * 0.34
    return holder
  }, [scene, length])
  const swim = useMemo(() => { const w = newSwim(spots, seededRNG(seed), 0.22, 0.6); others.push(w); return w }, [spots, seed, others])
  const rng = useMemo(() => seededRNG(seed + 1), [seed])
  useFrame((st, dt) => {
    if (!near() || !spots.length) return
    const t = st.clock.elapsedTime
    stepSwim(swim, spots, rng, dt, others, 6)
    rig.position.set(swim.x, POND_WATER_Y + Math.sin(t * 1.1 + seed) * 0.012, swim.z)
    rig.rotation.set(Math.sin(t * 0.9 + seed) * 0.02, swim.h + (faceZ === 1 ? 0 : Math.PI), Math.sin(t * 1.3 + seed) * 0.025)
  })
  return <primitive object={rig} />
}

// ── Geese: graze along the bank; flap and run if you rush at them ──────────
function Geese() {
  const { scene, animations } = useGLTF(U('goose'))
  const spots = useMemo(() => pondSpots('bank'), [])
  const geese = useMemo(() => {
    const rng = seededRNG(53)
    const clip = (re: RegExp) => animations.find((a) => re.test(a.name)) ?? null
    for (const a of animations) stripRootMotion(a)
    return Array.from({ length: 2 }, (_, i) => {
      const o = cloneSkinned(scene) as THREE.Object3D
      o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { (m.material as THREE.Material).userData.rfNoLift = true; m.castShadow = true; m.frustumCulled = false } })
      // Real greylag: about 0.75 m tall with its neck up. Measured on its actual
      // skinned shape (the bones), not the un-posed mesh: that one is tiny, and
      // sizing from it blew the geese up to 30 m tall, floating high in the sky.
      const holder = new THREE.Group()
      holder.add(o)
      const box = new THREE.Box3()
      const measure = () => { holder.updateMatrixWorld(true); o.traverse((c) => { const s = c as THREE.SkinnedMesh; if (s.isSkinnedMesh) s.skeleton.update() }); return box.setFromObject(o, true) }
      measure()
      const h0 = Math.max(1e-4, box.max.y - box.min.y)
      o.scale.multiplyScalar(0.75 / h0)
      measure()
      o.position.y -= box.min.y
      o.position.x -= (box.min.x + box.max.x) / 2
      o.position.z -= (box.min.z + box.max.z) / 2
      const mixer = new THREE.AnimationMixer(o)
      const acts = {
        // (Not its flying clip: that one holds the goose up in the air, over your head)
        idle: clip(/idle/i), graze: clip(/graz/i),
      }
      const actions = Object.fromEntries(Object.entries(acts).filter(([, c]) => c).map(([k, c]) => {
        const a = mixer.clipAction(c!); a.play(); a.setEffectiveWeight(k === 'idle' ? 1 : 0); return [k, a]
      })) as Record<string, THREE.AnimationAction>
      const s = spots[Math.floor(rng() * spots.length)] ?? { x: POND_XF.x, z: POND_XF.z }
      return { holder, mixer, actions, w: { idle: 1, graze: 0 } as Record<string, number>, x: s.x, z: s.z, h: rng() * 6, tx: s.x, tz: s.z, wait: 2 + rng() * 4, flee: 0, rng, i }
    })
  }, [scene, animations, spots])
  useFrame((_, dt) => {
    if (!near() || !spots.length) return
    for (const g of geese) {
      const pd = Math.hypot(playerPos.x - g.x, playerPos.z - g.z)
      let want: 'idle' | 'graze' = 'idle'
      let speed = 0
      if (pd < 2.2 && g.flee <= 0) {
        // Startled: run off along the bank, wings going
        g.flee = 2.2
        const a = Math.atan2(g.x - playerPos.x, g.z - playerPos.z)
        let best = null as null | { x: number; z: number }
        for (const s of spots) {
          const d = Math.hypot(s.x - g.x, s.z - g.z)
          if (d < 3 || d > 8) continue
          if (Math.cos(Math.atan2(s.x - g.x, s.z - g.z) - a) < 0.5) continue
          best = s; break
        }
        if (best) { g.tx = best.x; g.tz = best.z }
      }
      const dx = g.tx - g.x, dz = g.tz - g.z, d = Math.hypot(dx, dz)
      // Startled: waddles off fast along the bank, honking (it never takes off)
      if (g.flee > 0) { g.flee -= dt; want = 'graze'; speed = 1.1 }
      else if (d > 0.3) { want = 'graze'; speed = 0.32 }
      else {
        g.wait -= dt
        // (Standing still: its grazing clip walks, so it would tread on the spot)
        want = 'idle'
        if (g.wait <= 0) {
          for (let k = 0; k < 10; k++) {
            const s = spots[Math.floor(g.rng() * spots.length)]
            const sd = Math.hypot(s.x - g.x, s.z - g.z)
            if (sd < 1 || sd > 5) continue
            // Straight there along the bank, never through the water or over a rock
            if (pondBlocked((s.x + g.x) / 2, (s.z + g.z) / 2)) continue
            g.tx = s.x; g.tz = s.z; break
          }
          g.wait = 3 + g.rng() * 6
        }
      }
      if (d > 0.3 && speed > 0) {
        g.h += wrap(Math.atan2(dx, dz) - g.h) * Math.min(1, 3 * dt)
        const nx = g.x + Math.sin(g.h) * speed * dt, nz = g.z + Math.cos(g.h) * speed * dt
        if (!pondBlocked(nx, nz)) { g.x = nx; g.z = nz } else { g.tx = g.x; g.tz = g.z }
      }
      const k = 1 - Math.exp(-6 * dt)
      for (const [name, a] of Object.entries(g.actions)) {
        g.w[name] += ((name === want ? 1 : 0) - g.w[name]) * k
        a.setEffectiveWeight(g.w[name])
      }
      // Its grazing walk plays at the speed it's really walking (measured: ~0.35 m/s at normal speed)
      if (g.actions.graze) g.actions.graze.timeScale = THREE.MathUtils.clamp(speed / 0.354, 0.5, 3.2)
      g.holder.position.set(g.x, pondHeight(g.x, g.z) ?? 0, g.z)
      g.holder.rotation.set(0, g.h, 0)            // the model faces +z
      g.mixer.update(dt)
    }
  })
  return <>{geese.map((g, i) => <primitive key={i} object={g.holder} />)}</>
}

// ── Lily pads on the water, weed in the shallows ────────────────────────────
function Plants() {
  const mats = useMemo(() => {
    const rng = seededRNG(19)
    const water = pondSpots('water')
    const pick = (lo: number, hi: number, n: number, gap: number) => {
      const out: { x: number; z: number }[] = []
      const pool = water.filter((s) => s.shore >= lo && s.shore <= hi)
      for (let k = 0; k < 400 && out.length < n && pool.length; k++) {
        const s = pool[Math.floor(rng() * pool.length)]
        if (out.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < gap)) continue
        out.push({ x: s.x + (rng() - 0.5) * 0.4, z: s.z + (rng() - 0.5) * 0.4 })
      }
      return out
    }
    // Lily: 0.06 m in the file → real clumps of pads 0.7–0.95 m; its pads are at the top (y 0.02)
    const lilies = pick(0.4, 2.6, 16, 1.2).map((s) => { const sc = 11 + rng() * 4; return place(s.x, POND_WATER_Y + 0.006 - 0.02 * sc, s.z, rng() * 6.28, sc) })
    // Weed: 0.02 m → 0.5–0.65 m, rooted on the bottom and reaching up to just under the surface
    const weed = pick(0.3, 1.6, 12, 1.0).map((s) => { const sc = 25 + rng() * 7; return place(s.x, POND_WATER_Y - 0.02 * sc + 0.02, s.z, rng() * 6.28, sc) })
    return { lilies, weed }
  }, [])
  const brighten = useMemo(() => (m: THREE.MeshStandardMaterial) => { m.color.multiplyScalar(1.6); m.roughness = 0.55 }, [])
  const lilies = useInstanced(U('lily'), mats.lilies, brighten)
  const weed = useInstanced(U('pond_weed'), mats.weed, brighten)
  return <><primitive object={lilies} /><primitive object={weed} /></>
}

function Bench() {
  const { scene } = useGLTF('/models/painted_wooden_bench/painted_wooden_bench.gltf')
  const obj = useMemo(() => {
    const c = scene.clone(true)
    c.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; (m.material as THREE.Material).userData.rfNoLift = true } })
    return c
  }, [scene])
  const y = pondHeight(POND_BENCH.x, POND_BENCH.z) ?? POND_BENCH_Y
  return <primitive object={obj} position={[POND_BENCH.x, y, POND_BENCH.z]} rotation={[0, POND_BENCH.rotY, 0]} />
}

/**
 * Shows its contents only once their shaders are compiled and textures are on
 * the GPU (done in the background), so nothing at the pond hitches when it
 * first comes into view.
 */
function Warmed({ children }: { children: ReactNode }) {
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const scene3 = useThree((s) => s.scene)
  const g = useRef<THREE.Group>(null)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    let off = false
    if (g.current) void warmObject(gl, g.current, camera, scene3).then(() => { if (!off) setShown(true) })
    return () => { off = true }
  }, [gl, camera, scene3])
  return <group ref={g} visible={shown}>{children}</group>
}

/** Everything at the pond. Life is added only once the scan's ground is known. */
export function Pond() {
  const [ready, setReady] = useState(false)
  const swimmers = useMemo<Swim[]>(() => [], [])
  const onReady = useMemo(() => () => { void loadPondGround().then(() => setReady(pondReady())) }, [])
  const part = (el: ReactNode) => <Suspense fallback={null}><Warmed>{el}</Warmed></Suspense>
  return (
    <>
      {part(<PondScan onReady={onReady} />)}
      {ready && (
        <>
          {part(<Koi />)}
          {part(<Swan url={U('swan_white')} faceZ={-1} length={1.45} seed={5} others={swimmers} />)}
          {part(<Swan url={U('swan_black')} faceZ={1} length={1.25} seed={9} others={swimmers} />)}
          {part(<Geese />)}
          {part(<Plants />)}
          {part(<Bench />)}
        </>
      )}
    </>
  )
}
