import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ROAD } from '../../world/escapeRoute'
import { terrainHeight } from '../../world/layout'
import { daylight } from '../../world/timeOfDay'
import { playerPos } from '../../world/shared'
import { fit, bakeFirst, glowMat, glowTex } from './propFit'
import { vehicleSound, type VehicleSound } from './roadAudio'

/**
 * The highway at the forest's edge: a real four-lane road (scanned asphalt from
 * Poly Haven, painted lanes worn by years of traffic), steel guardrails, street
 * lights, a bus shelter, an abandoned car with its hazard lights still blinking,
 * and real vehicle models (CC0, from mint.gg) driving by. Forest grows on both sides.
 *
 * Local space (the group is turned along the road): +Z runs along the road, +X
 * is the far side, and the forest the walk comes from is on -X.
 * Lanes: traffic heading +Z keeps to -X (right-hand traffic), heading -Z to +X.
 */
export const ROAD_HALF = 10.2            // paved width each side of the middle (4 lanes and shoulders)
export const ROAD_LEN = 700
const LANE_X = [1.75, 5.25]              // lane centres, from the middle
const R = (n: string) => `/models/road/${n}.glb`

// ── Surfaces ────────────────────────────────────────────────────────────────
function scanned(id: string, w: number, l: number, tile: number, tint: string) {
  const tl = new THREE.TextureLoader()
  const load = (suffix: string, srgb: boolean) => {
    const t = tl.load(`/textures/road/${id}_${suffix}.jpg`)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(w / tile, l / tile); t.anisotropy = 8
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    return t
  }
  const m = new THREE.MeshStandardMaterial({ map: load('diff', true), normalMap: load('nor', false), roughnessMap: load('rough', false), color: tint, roughness: 1 })
  m.userData.rfNoLift = true
  return m
}

/** The paint, the wheel tracks, the cracks: one transparent layer over the asphalt, repeating every 24 m. */
function markingsTexture() {
  const W = 1024, H = 1024, mPerPx = (ROAD_HALF * 2) / W, zPerPx = 24 / H
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')!
  const px = (x: number) => (x + ROAD_HALF) / mPerPx
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  // Dark wheel tracks in every lane, soft-edged
  for (const sgn of [-1, 1]) for (const lane of LANE_X) for (const off of [-0.9, 0.9]) {
    const cx = px(sgn * lane + off), hw = 0.38 / mPerPx
    const grd = g.createLinearGradient(cx - hw, 0, cx + hw, 0)
    grd.addColorStop(0, 'rgba(8,8,8,0)'); grd.addColorStop(0.5, 'rgba(8,8,8,0.30)'); grd.addColorStop(1, 'rgba(8,8,8,0)')
    g.fillStyle = grd; g.fillRect(cx - hw, 0, hw * 2, H)
  }
  // Oil drips and rubber patches
  for (let i = 0; i < 70; i++) {
    const sgn = rnd() < 0.5 ? -1 : 1, lane = LANE_X[Math.floor(rnd() * 2)]
    const x = px(sgn * lane + (rnd() < 0.5 ? -0.9 : 0.9) + (rnd() - 0.5) * 0.5), y = rnd() * H
    g.fillStyle = `rgba(6,6,6,${0.1 + rnd() * 0.16})`
    g.beginPath(); g.ellipse(x, y, (0.1 + rnd() * 0.3) / mPerPx, (0.1 + rnd() * 0.5) / zPerPx, 0, 0, 6.28); g.fill()
  }
  // Paint: a double yellow line, dashed white lane lines, solid white edges
  const line = (x: number, w: number, col: string, dash?: [number, number]) => {
    g.fillStyle = col
    if (!dash) { g.fillRect(px(x - w / 2), 0, w / mPerPx, H); return }
    for (let z = 0; z < 24; z += dash[0] + dash[1]) g.fillRect(px(x - w / 2), z / zPerPx, w / mPerPx, dash[0] / zPerPx)
  }
  line(-0.13, 0.12, '#d6ad35'); line(0.13, 0.12, '#d6ad35')
  line(-3.5, 0.14, '#e9e8e1', [3, 9]); line(3.5, 0.14, '#e9e8e1', [3, 9])
  line(-7.0, 0.17, '#e9e8e1'); line(7.0, 0.17, '#e9e8e1')
  // Worn paint: little chips taken out of it
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = `rgba(0,0,0,${0.3 + rnd() * 0.6})`
    const x = rnd() * W, y = rnd() * H
    g.fillRect(x, y, (0.02 + rnd() * 0.07) / mPerPx, (0.02 + rnd() * 0.25) / zPerPx)
  }
  g.globalCompositeOperation = 'source-over'
  // Cracks and tar repairs
  g.lineCap = 'round'
  for (let i = 0; i < 26; i++) {
    let x = rnd() * W, y = rnd() * H
    g.strokeStyle = `rgba(10,10,10,${0.35 + rnd() * 0.35})`; g.lineWidth = 0.6 + rnd() * 1.4
    g.beginPath(); g.moveTo(x, y)
    for (let k = 0; k < 8; k++) { x += (rnd() - 0.5) * 30; y += 10 + rnd() * 40; g.lineTo(x, y) }
    g.stroke()
  }
  for (let i = 0; i < 6; i++) {          // long dark tar strips along the cracks between slabs
    const y = rnd() * H
    g.fillStyle = 'rgba(12,12,12,0.4)'; g.fillRect(0, y, W, 2 + rnd() * 3)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, ROAD_LEN / 24); t.anisotropy = 8
  return t
}

/** A soft left-right fade, so the gravel verge melts into the forest floor. */
function fadeTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 4
  const g = c.getContext('2d')!
  const grd = g.createLinearGradient(0, 0, 128, 0)
  grd.addColorStop(0, '#000'); grd.addColorStop(0.28, '#fff'); grd.addColorStop(0.72, '#fff'); grd.addColorStop(1, '#000')
  g.fillStyle = grd; g.fillRect(0, 0, 128, 4)
  return new THREE.CanvasTexture(c)
}

function signTexture(lines: string[], bg = '#1d6a3d') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = bg; g.fillRect(0, 0, 512, 256)
  g.strokeStyle = '#eef0e8'; g.lineWidth = 8; g.strokeRect(10, 10, 492, 236)
  g.fillStyle = '#f2f4ea'; g.textAlign = 'center'; g.textBaseline = 'middle'
  lines.forEach((t, i) => { g.font = `bold ${i === 0 ? 62 : 46}px Arial, Helvetica, sans-serif`; g.fillText(t, 256, 84 + i * 84) })
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}

// ── Everything on the road ───────────────────────────────────────────────────
const CARS: { name: string; len: number; flip?: boolean }[] = [
  { name: 'blue-sedan-car', len: 4.8 }, { name: 'white-car', len: 4.7 }, { name: 'red-sedan-car', len: 4.8 },
  { name: 'green-sedan-car', len: 4.8 }, { name: 'silver-crossover-suv', len: 4.7 }, { name: 'blue-pickup-truck', len: 5.7 },
  { name: 'white-box-truck', len: 7.4, flip: true }, { name: 'rusty-old-pickup-truck', len: 5.3 }, { name: 'rusty-old-van', len: 5.2 },
]

/** world position of a point in the road's own space */
const cY = Math.cos(ROAD.yaw), sY = Math.sin(ROAD.yaw)
const toWorld = (lx: number, lz: number) => ({ x: ROAD.x + lx * cY + lz * sY, z: ROAD.z - lx * sY + lz * cY })

const nightness = () => Math.min(1, daylight.fireflies * 1.2)

function Traffic({ active }: { active: boolean }) {
  const SLOTS = 4
  const gltfs = CARS.map((c) => useGLTF(R(c.name)).scene)     // (fixed list: the hooks always run in the same order)
  const slots = useMemo(() => Array.from({ length: SLOTS }, () => ({ car: 0, dir: 1, lane: 0, z: 0, speed: 24, wait: 2 + Math.random() * 6, on: false })), [])
  const refs = useRef<(THREE.Group | null)[]>([])
  const snd = useRef<{ s: VehicleSound | null; idle: number }>({ s: null, idle: 0 })
  const heads = useMemo(() => glowMat('#fff2cf', 1), [])
  const tails = useMemo(() => glowMat('#ff2a1a', 0.8), [])
  // Each slot carries every kind of car (hidden), and shows the one chosen for the trip
  const prefabs = useMemo(() => slots.map(() => CARS.map((c, i) => {
    const f = fit(gltfs[i], c.len, 'z')
    if (c.flip) f.obj.rotation.y = Math.PI           // (this model is drawn facing the other way)
    // headlights and tail lights
    const hw = f.size.x * 0.34
    const grp = new THREE.Group()
    grp.add(f.obj)
    for (const sx of [-1, 1]) {
      const h = new THREE.Sprite(heads); h.position.set(sx * hw, f.size.y * 0.32, c.len / 2 + 0.05); h.scale.setScalar(1.7); grp.add(h)
      const t = new THREE.Sprite(tails); t.position.set(sx * hw, f.size.y * 0.42, -c.len / 2 - 0.05); t.scale.setScalar(0.8); grp.add(t)
    }
    grp.visible = false
    return grp
  })), [slots, gltfs, heads, tails])

  useEffect(() => {
    if (!import.meta.env.DEV) return
    ;(window as unknown as Record<string, unknown>).__rfRoad = {
      ROAD, toWorld, slots,
      force: (i: number, car: number, dir: number, lane: number, z: number) => { const s = slots[i]; s.on = true; s.car = car; s.dir = dir; s.lane = lane; s.z = z; s.speed = 0.01; prefabs[i].forEach((p, k) => { p.visible = k === car }) },
    }
  }, [slots, prefabs])
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const night = nightness()
    heads.opacity = 0.18 + 0.82 * night
    tails.opacity = 0.35 + 0.5 * night
    let nearest: { x: number; z: number; d: number } | null = null
    for (let i = 0; i < SLOTS; i++) {
      const s = slots[i], g = refs.current[i]
      if (!g) continue
      if (!s.on) {
        g.visible = false
        s.wait -= dt
        if (active && s.wait <= 0) {
          s.on = true; s.car = Math.floor(Math.random() * CARS.length); s.dir = Math.random() < 0.5 ? 1 : -1; s.lane = Math.random() < 0.55 ? 1 : 0
          s.speed = 20 + Math.random() * 12; s.z = -s.dir * (330 + Math.random() * 40)
          prefabs[i].forEach((p, k) => { p.visible = k === s.car })
        }
        continue
      }
      s.z += s.dir * s.speed * dt
      g.visible = true
      g.position.set(s.dir > 0 ? -LANE_X[s.lane] : LANE_X[s.lane], 0, s.z)
      g.rotation.y = s.dir > 0 ? 0 : Math.PI
      const w = toWorld(g.position.x, s.z)
      const d = Math.hypot(w.x - playerPos.x, w.z - playerPos.z)
      if (!nearest || d < nearest.d) nearest = { x: w.x, z: w.z, d }
      if (Math.abs(s.z) > 360) { s.on = false; g.visible = false; s.wait = 5 + Math.random() * 14 }
    }
    // One engine-and-tyres sound, following the nearest car
    const q = snd.current
    if (nearest && nearest.d < 170) {
      q.idle = 0
      if (!q.s) q.s = vehicleSound(nearest.x, nearest.z, 0.3)
      q.s?.at(nearest.x, nearest.z, Math.max(0, 1 - nearest.d / 170))
    } else if (q.s && (q.idle += dt) > 2) { q.s.stop(); q.s = null }
  })
  useEffect(() => () => { snd.current.s?.stop(); snd.current.s = null }, [])
  return (
    <>
      {prefabs.map((list, i) => (
        <group key={i} ref={(g) => { refs.current[i] = g }} visible={false}>
          {list.map((p, k) => <primitive key={k} object={p} />)}
        </group>
      ))}
    </>
  )
}

export function Highway({ truck, traffic = false }: { truck: React.MutableRefObject<THREE.Group | null>; traffic?: boolean }) {
  const hazards = useRef<THREE.Sprite[]>([])
  const y = terrainHeight(ROAD.x, ROAD.z)
  const gl = {
    rail: useGLTF(R('guardrail')).scene, lamp: useGLTF(R('street-light')).scene, shelter: useGLTF(R('bus-stop-shelter')).scene,
    wreck: useGLTF(R('rusty-abandoned-car')).scene, semi: useGLTF(R('semi-truck-with-trailer')).scene, stop: useGLTF(R('stop-sign')).scene,
  }
  const mats = useMemo(() => {
    const mk = (p: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(p); m.userData.rfNoLift = true; return m }
    const fade = fadeTexture()
    const verge = scanned('gravel_road', 28, ROAD_LEN, 3, '#9a9180')
    verge.transparent = true; verge.alphaMap = fade; verge.depthWrite = false
    verge.polygonOffset = true; verge.polygonOffsetFactor = -1
    const road = scanned('asphalt_02', ROAD_HALF * 2, ROAD_LEN, 3.2, '#c4c4c4')
    road.polygonOffset = true; road.polygonOffsetFactor = -2
    const paint = new THREE.MeshStandardMaterial({ map: markingsTexture(), transparent: true, roughness: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })
    paint.userData.rfNoLift = true
    const post = mk({ color: '#4d5257', roughness: 0.6, metalness: 0.5 })
    return {
      verge, road, paint, post,
      signFront: mk({ map: signTexture(['FOREST ROAD', 'Town 12 km'], '#1d6a3d'), roughness: 0.5 }),
      signBack: mk({ color: '#7d858a', roughness: 0.6, metalness: 0.4 }),
      white: mk({ color: '#e8e8e0', roughness: 0.6 }),
      glow: glowMat('#ffcf8a', 1),
      // (a plain material: the pool of light on the road is a flat plane, and a sprite material needs a sprite)
      pool: (() => { const m = new THREE.MeshBasicMaterial({ map: glowTex(), color: '#ffd9a0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0 }); m.userData.rfNoLift = true; return m })(),
      hazard: glowMat('#ff9a1a', 1),
    }
  }, [])

  // ── Guardrails and street lights, instanced ──
  const rail = useMemo(() => bakeFirst(gl.rail, 3.8, 'x', Math.PI / 2), [gl.rail])
  const lamp = useMemo(() => bakeFirst(gl.lamp, 9.2, 'y', 0, true), [gl.lamp])
  const railMats = useMemo(() => {
    const out: THREE.Matrix4[] = []
    const o = new THREE.Object3D()
    for (const side of [-1, 1]) for (let z = -110; z < 110; z += 3.8) {
      o.position.set(side * 10.9, 0, z); o.rotation.set(0, side < 0 ? Math.PI : 0, 0); o.updateMatrix(); out.push(o.matrix.clone())
    }
    return out
  }, [])
  const lamps = useMemo(() => {
    const out: { x: number; z: number; rot: number }[] = []
    for (let z = -108; z <= 108; z += 36) { const side = Math.round(z / 36) % 2 === 0 ? -1 : 1; out.push({ x: side * 12.4, z, rot: side < 0 ? Math.PI / 2 : -Math.PI / 2 }) }
    return out
  }, [])
  const lampMats = useMemo(() => lamps.map((l) => { const o = new THREE.Object3D(); o.position.set(l.x, 0, l.z); o.rotation.set(0, l.rot, 0); o.updateMatrix(); return o.matrix.clone() }), [lamps])
  const shelter = useMemo(() => fit(gl.shelter, 3.4, 'x'), [gl.shelter])
  const wreck = useMemo(() => fit(gl.wreck, 4.9, 'z'), [gl.wreck])
  const semi = useMemo(() => fit(gl.semi, 16.8, 'z', { shadow: true }), [gl.semi])
  const stop = useMemo(() => fit(gl.stop, 2.6, 'y'), [gl.stop])

  useFrame((st) => {
    const night = nightness()
    // The abandoned car's hazard lights blink
    const on = Math.floor(st.clock.elapsedTime * 1.6) % 2 === 0
    for (const h of hazards.current) if (h) h.visible = on
    mats.glow.opacity = 0.35 + 0.65 * night
    mats.pool.opacity = 0.05 + 0.33 * night
  })

  const tipZ = lamp.geo.boundingBox!.max.z
  return (
    <group position={[ROAD.x, y, ROAD.z]} rotation={[0, ROAD.yaw, 0]}>
      <mesh material={mats.verge} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} receiveShadow><planeGeometry args={[28, ROAD_LEN]} /></mesh>
      <mesh material={mats.road} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} receiveShadow><planeGeometry args={[ROAD_HALF * 2, ROAD_LEN]} /></mesh>
      <mesh material={mats.paint} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.045, 0]} receiveShadow renderOrder={1}><planeGeometry args={[ROAD_HALF * 2, ROAD_LEN]} /></mesh>

      {/* Steel guardrails along both edges */}
      <instancedMesh args={[rail.geo, rail.mat, railMats.length]} castShadow receiveShadow ref={(m) => {
        if (!m) return
        railMats.forEach((mx, i) => m.setMatrixAt(i, mx)); m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere()
      }} />

      {/* Street lights, just coming on */}
      <instancedMesh args={[lamp.geo, lamp.mat, lampMats.length]} castShadow ref={(m) => {
        if (!m) return
        lampMats.forEach((mx, i) => m.setMatrixAt(i, mx)); m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere()
      }} />
      {lamps.map((l, i) => {
        // The lamp head is out at the end of the arm, over the road
        const hx = l.x + Math.sin(l.rot) * (tipZ - 0.45), hz = l.z + Math.cos(l.rot) * (tipZ - 0.45)
        return (
          <group key={i}>
            <sprite material={mats.glow} position={[hx, 8.9, hz]} scale={[3.2, 3.2, 1]} />
            <mesh material={mats.pool} rotation={[-Math.PI / 2, 0, 0]} position={[hx, 0.06, hz]} renderOrder={2}><planeGeometry args={[15, 15]} /></mesh>
          </group>
        )
      })}

      {/* The road sign (Meera's page is pinned to its post) */}
      <group position={[-12.4, 0, -6]} rotation={[0, -Math.PI / 2, 0]}>
        {[-1.1, 1.1].map((x) => <mesh key={x} material={mats.post} position={[x, 1.55, 0]} castShadow><cylinderGeometry args={[0.05, 0.05, 3.1, 8]} /></mesh>)}
        <mesh material={mats.signBack} position={[0, 2.9, -0.02]} castShadow><boxGeometry args={[2.8, 1.4, 0.05]} /></mesh>
        <mesh material={mats.signFront} position={[0, 2.9, 0.012]}><planeGeometry args={[2.72, 1.32]} /></mesh>
        <mesh material={mats.white} position={[-1.1, 1.3, 0.06]} rotation={[0, 0, 0.08]}><planeGeometry args={[0.2, 0.27]} /></mesh>
      </group>

      {/* A stop sign where the forest path meets the road */}
      <group position={[-12.2, 0, 3.5]} rotation={[0, -Math.PI / 2, 0]}><primitive object={stop.obj} /></group>

      {/* A bus shelter on the forest side, a timetable nobody has updated in years */}
      <group position={[-12.8, 0, 14]} rotation={[0, Math.PI / 2, 0]}><primitive object={shelter.obj} /></group>

      {/* An old car pulled onto the shoulder, abandoned, its hazard lights still blinking */}
      <group position={[-8.7, 0, -26]} rotation={[0, 0.07, 0]}>
        <primitive object={wreck.obj} />
        {[[-0.78, 2.35], [0.78, 2.35], [-0.78, -2.35], [0.78, -2.35]].map(([x, z], i) => (
          <sprite key={i} ref={(s) => { if (s) hazards.current[i] = s }} material={mats.hazard} position={[x, 0.78, z]} scale={[0.7, 0.7, 1]} />
        ))}
      </group>

      {/* The truck that goes by (moved by the story, or by the traffic in free play) */}
      <group ref={truck} position={[-LANE_X[1], 0, -200]}>
        <primitive object={semi.obj} />
        {[-1, 1].map((sx) => <sprite key={`h${sx}`} material={mats.glow} position={[sx * 0.85, 1.0, 8.5]} scale={[2.6, 1.8, 1]} />)}
        {[-1, 1].map((sx) => <mesh key={`t${sx}`} position={[sx * 1.0, 1.0, -8.45]}><boxGeometry args={[0.22, 0.14, 0.02]} /><meshBasicMaterial color="#ff3020" toneMapped={false} /></mesh>)}
      </group>

      {traffic && <Traffic active />}
    </group>
  )
}

// The road's models load behind the loading screen
for (const n of ['guardrail', 'street-light', 'bus-stop-shelter', 'rusty-abandoned-car', 'semi-truck-with-trailer', 'stop-sign']) useGLTF.preload(R(n))
