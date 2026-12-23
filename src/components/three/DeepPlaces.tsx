import { Suspense, useMemo, useReducer, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { PLACE, cairns, usePlaces, PLACES, type PlaceId } from '../../world/places'
import { playerPos } from '../../world/shared'
import { useSongTrees } from '../../world/songTrees'
import { daylight, gameClock } from '../../world/timeOfDay'
import { useSurvival } from '../../world/survival'
import { Fern } from './Fern'
import { Pond, POND_URLS } from './PondLife'
import { POND_BENCH } from '../../world/pondGround'
import { Mushroom } from './Mushroom'

/**
 * The places deep in the forest, each with real scanned props (Poly Haven):
 *   Amma's pond — a real scanned woodland pond with koi, swans, ducks and geese (PondLife.tsx)
 *   The foxes' den — a hollow under a fallen giant's roots
 *   Baba's workshop — a ruined shed, an old fire pit, his axe in a stump
 *   Dadi's circle — a ring of old standing stones around a flat altar stone
 * Only what's near you is drawn, and cairns of stacked stones lead the way.
 */

export const M = (id: string) => `/models/${id}/${id}.gltf`

/** Solid rocks, trunks and benches you bump into (read by the player). */
const _solid: { x: number; z: number; r: number }[] = []
export function placeColliders() { return _solid }
function solid(x: number, z: number, r: number) { _solid.push({ x, z, r }) }

/** A prop from Poly Haven, cloned, placed and shadowed. */
function Prop({ url, position, rotY = 0, scale = 1 }: { url: string; position: [number, number, number]; rotY?: number; scale?: number }) {
  const { scene } = useGLTF(url)
  const obj = useMemo(() => {
    const c = scene.clone(true)
    c.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true
      m.receiveShadow = true
      ;(m.material as THREE.Material).userData.rfNoLift = true
    })
    return c
  }, [scene])
  return <primitive object={obj} position={position} rotation={[0, rotY, 0]} scale={scale} />
}

// ── The foxes' den ───────────────────────────────────────────────────────────
export function Den() {
  const P = PLACE.den
  return (
    <group position={[P.x, 0, P.z]}>
      {/* A dark hollow under the roots */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0.4]}>
        <circleGeometry args={[0.9, 20]} />
        <meshBasicMaterial color="#060403" />
      </mesh>
      <Prop url={M('root_cluster_01')} position={[0, 0, 0]} rotY={0.2} scale={1.25} />
      <Prop url={M('dead_tree_trunk')} position={[-1.2, 0.1, -1.9]} rotY={0.3} scale={2.2} />
      <Prop url={M('boulder_01')} position={[3.2, 0, -0.8]} rotY={2.6} scale={0.8} />
      <Mushroom position={[1.6, 0, 1.4]} scale={0.8} seed={3} />
      <Mushroom position={[1.9, 0, 1.0]} scale={0.6} seed={5} />
      <Fern position={[-2.4, 0, 1.6]} scale={1.1} seed={1} />
      <Fern position={[2.4, 0, 2.2]} scale={0.9} seed={2} />
    </group>
  )
}

// ── Baba's workshop ──────────────────────────────────────────────────────────
export function Workshop() {
  const P = PLACE.shed
  const plank = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: '#4a3a2a', roughness: 0.95 })
    m.userData.rfNoLift = true
    return m
  }, [])
  return (
    <group position={[P.x, 0, P.z]}>
      {/* What's left of the walls: a few standing posts and a broken back wall */}
      {[[-2, -2], [2, -2], [-2, 2], [2, 1.4]].map(([x, z], i) => (
        <mesh key={i} position={[x, i === 3 ? 0.7 : 1.3, z]} material={plank} castShadow>
          <boxGeometry args={[0.18, i === 3 ? 1.4 : 2.6, 0.18]} />
        </mesh>
      ))}
      {[0, 1, 2, 3, 4].map((i) => (
        <mesh key={i} position={[-0.2 + (i % 2) * 0.1, 0.35 + i * 0.36, -2]} rotation={[0, 0, (i % 3) * 0.03 - 0.03]} material={plank} castShadow>
          <boxGeometry args={[4 - (i > 2 ? i * 0.7 : 0), 0.3, 0.08]} />
        </mesh>
      ))}
      <Prop url={M('stone_fire_pit')} position={[0.4, 0, 3.6]} />
      <Prop url={M('tree_stump_01')} position={[-1.2, 0, 0.6]} rotY={1.2} />
      {/* His axe, still in the stump */}
      <Prop url={M('wooden_axe')} position={[-1.15, 0.62, 0.55]} rotY={0.9} />
      <Prop url={M('dead_tree_trunk')} position={[1.4, 0.12, 0.2]} rotY={-0.4} scale={1.4} />
      {/* Baba's old trunk, against the back wall */}
      <Prop url={M('treasure_chest')} position={[1.9, 0, -1.25]} rotY={-0.25} scale={0.85} />
    </group>
  )
}

// ── Dadi's circle ────────────────────────────────────────────────────────────
export function Stones() {
  const P = PLACE.stones
  const mat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: '#5d5a52', roughness: 0.95 })
    m.userData.rfNoLift = true
    return m
  }, [])
  const stones = useMemo(() => Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2
    return { x: Math.cos(a) * 6.5, z: Math.sin(a) * 6.5, h: 2 + (i % 3) * 0.6, rot: a, lean: (i % 2 ? 1 : -1) * 0.06 }
  }), [])
  const glow = useRef<THREE.Mesh>(null)
  useFrame((state) => {
    if (glow.current) (glow.current.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.08 * Math.sin(state.clock.elapsedTime * 0.8) + 0.15 * daylight.fireflies
  })
  return (
    <group position={[P.x, 0, P.z]}>
      {stones.map((s, i) => (
        <mesh key={i} position={[s.x, s.h / 2 - 0.1, s.z]} rotation={[s.lean, -s.rot, 0]} material={mat} castShadow receiveShadow>
          <boxGeometry args={[0.9, s.h, 0.45]} />
        </mesh>
      ))}
      {/* The flat altar stone, and a faint glow over it at night */}
      <mesh position={[0, 0.25, 0]} material={mat} castShadow receiveShadow>
        <cylinderGeometry args={[1.3, 1.45, 0.5, 9]} />
      </mesh>
      <mesh ref={glow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.52, 0]}>
        <circleGeometry args={[1.25, 24]} />
        <meshBasicMaterial color="#bfe8ff" transparent opacity={0.15} depthWrite={false} />
      </mesh>
      <AltarThings />
    </group>
  )
}

/** Soft glows (sprites, so nothing has to recompile when they appear). */
function glowMat(inner: string, outer: string) {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grd.addColorStop(0, inner); grd.addColorStop(0.35, outer); grd.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  const m = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
  m.userData.rfNoLift = true
  return m
}
const GLOW_WARM = glowMat('rgba(255,190,110,0.85)', 'rgba(255,140,60,0.25)')
const GLOW_COLD = glowMat('rgba(150,220,255,0.7)', 'rgba(90,180,255,0.2)')

/** On Dadi's altar: her map (until you take it), and candles once you've left an offering. */
export function AltarThings({ force = false }: { force?: boolean }) {
  const offered = useSurvival((s) => !!s.flags.offered) || force
  const hasMap = useSurvival((s) => s.kit.includes('map'))
  const paper = useMemo(() => { const m = new THREE.MeshStandardMaterial({ color: '#d9c9a0', roughness: 0.95 }); m.userData.rfNoLift = true; return m }, [])
  const flame = useMemo(() => { const m = new THREE.MeshBasicMaterial({ color: '#ffc46b', toneMapped: false }); m.userData.rfNoLift = true; return m }, [])
  const flames = useRef<THREE.Group>(null)
  useFrame((st) => {
    const g = flames.current
    if (!g) return
    g.children.forEach((f, i) => { f.scale.y = 1 + Math.sin(st.clock.elapsedTime * 11 + i * 2) * 0.18 })
  })
  return (
    <>
      {!hasMap && (
        <mesh material={paper} position={[0.25, 0.54, -0.1]} rotation={[0, 0.5, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.045, 0.045, 0.42, 10]} />
        </mesh>
      )}
      {offered && (
        <>
          {[[-0.7, 0.4], [0.75, 0.3], [0, -0.8]].map(([x, z], i) => (
            <Prop key={i} url={M('wooden_candlestick')} position={[x, 0.5, z]} rotY={i} scale={0.9} />
          ))}
          <group ref={flames}>
            {[[-0.7, 0.4], [0.75, 0.3], [0, -0.8]].map(([x, z], i) => (
              <mesh key={i} material={flame} position={[x, 0.5 + 0.27, z]}><coneGeometry args={[0.014, 0.05, 6]} /></mesh>
            ))}
          </group>
          {/* (A glow, not a light: a new light would make every material in the forest rebuild) */}
          <sprite material={GLOW_WARM} position={[0, 0.85, 0]} scale={[2.6, 2.6, 1]} />
        </>
      )}
    </>
  )
}

// ── The ranger camp: abandoned in a hurry ────────────────────────────────────
export function Camp() {
  const P = PLACE.camp
  const kit = useSurvival((s) => s.kit)
  const canvas = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: '#56603f', roughness: 0.95, side: THREE.DoubleSide })
    m.userData.rfNoLift = true
    return m
  }, [])
  const dark = useMemo(() => { const m = new THREE.MeshStandardMaterial({ color: '#2b2a22', roughness: 1 }); m.userData.rfNoLift = true; return m }, [])
  const rope = useMemo(() => { const m = new THREE.MeshStandardMaterial({ color: '#a48a5c', roughness: 0.9 }); m.userData.rfNoLift = true; return m }, [])
  const book = useMemo(() => { const m = new THREE.MeshStandardMaterial({ color: '#3a4a2c', roughness: 0.8 }); m.userData.rfNoLift = true; return m }, [])
  return (
    <group position={[P.x, 0, P.z]}>
      {/* The tent: one side still up, the other torn and sagging into the leaves */}
      <group position={[-1.5, 0, -2.6]} rotation={[0, 0.35, 0]}>
        <mesh material={canvas} position={[0, 0.72, -0.62]} rotation={[0.86, 0, 0]} castShadow receiveShadow>
          <planeGeometry args={[2.6, 1.9]} />
        </mesh>
        <mesh material={canvas} position={[0.25, 0.34, 0.74]} rotation={[-1.25, 0, 0.12]} castShadow receiveShadow>
          <planeGeometry args={[2.1, 1.4]} />
        </mesh>
        <mesh material={dark} position={[-1.25, 0.75, 0]}><cylinderGeometry args={[0.025, 0.025, 1.5, 6]} /></mesh>
        <mesh material={dark} position={[1.25, 0.6, 0]} rotation={[0, 0, 0.35]}><cylinderGeometry args={[0.025, 0.025, 1.4, 6]} /></mesh>
      </group>
      <Prop url={M('stone_fire_pit')} position={[2.4, 0, 1.4]} />
      <Prop url={M('wooden_stool_01')} position={[3.7, 0, 0.5]} rotY={2.2} />
      <Prop url={M('wooden_crate_02')} position={[-3.2, 0, 0.6]} rotY={0.4} />
      <Prop url={M('wooden_crate_02')} position={[-3.6, 0, 1.75]} rotY={1.1} scale={0.85} />
      <Prop url={M('wine_barrel_01')} position={[-1.9, 0, 2.6]} rotY={0.7} scale={0.9} />
      <Prop url={M('wooden_bucket_02')} position={[1.2, 0, 2.9]} rotY={2} />
      {/* On the crates: his logbook, his rope, his storm lantern (until you take them) */}
      <mesh material={book} position={[-3.1, 0.66, 0.5]} rotation={[0, 0.6, 0]} castShadow><boxGeometry args={[0.22, 0.04, 0.3]} /></mesh>
      {!kit.includes('rope') && (
        <mesh material={rope} position={[-3.45, 0.62, 0.8]} rotation={[Math.PI / 2, 0, 0]} castShadow><torusGeometry args={[0.16, 0.045, 8, 18]} /></mesh>
      )}
      {!kit.includes('lantern') && <Prop url={M('Lantern_01')} position={[-3.55, 0.58, 1.75]} rotY={0.4} />}
    </group>
  )
}

// ── The Hollow: a dead tree covered in tally marks, and a bear's torn ground ─
function tallyTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512
  const g = c.getContext('2d')!
  g.clearRect(0, 0, 256, 512)
  g.strokeStyle = 'rgba(232, 214, 180, 0.85)'; g.lineCap = 'round'
  // Five groups: one mark, two, three, four, five (with the strike-through)
  for (let grp = 0; grp < 5; grp++) {
    const y0 = 40 + grp * 92
    g.lineWidth = 7
    for (let k = 0; k <= grp && k < 4; k++) {
      const x = 52 + k * 30 + Math.sin(grp * 3 + k) * 3
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x + 4, y0 + 62); g.stroke()
    }
    if (grp === 4) { g.beginPath(); g.moveTo(40, y0 + 50); g.lineTo(160, y0 + 12); g.stroke() }
  }
  // Long scratches over everything
  g.strokeStyle = 'rgba(30, 20, 12, 0.7)'; g.lineWidth = 5
  for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(170 + k * 14, 60); g.bezierCurveTo(150 + k * 12, 200, 200 + k * 9, 330, 160 + k * 15, 470); g.stroke() }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}
export function Hollow() {
  const P = PLACE.hollow
  const tally = useMemo(() => tallyTexture(), [])
  const marks = useMemo(() => { const m = new THREE.MeshStandardMaterial({ map: tally, transparent: true, roughness: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); m.userData.rfNoLift = true; return m }, [tally])
  const sunk = useMemo(() => { const m = new THREE.MeshBasicMaterial({ color: '#0d0b08', transparent: true, opacity: 0.55, depthWrite: false }); m.userData.rfNoLift = true; return m }, [])
  const bone = useMemo(() => { const m = new THREE.MeshStandardMaterial({ color: '#d8cfba', roughness: 0.7 }); m.userData.rfNoLift = true; return m }, [])
  const glow = useMemo(() => { const m = new THREE.MeshStandardMaterial({ color: '#cfe8ff', emissive: '#7fd8ff', emissiveIntensity: 1.6, roughness: 0.6 }); m.userData.rfNoLift = true; return m }, [])
  const picked = useSurvival((s) => !!s.flags[`hollowCaps:${gameClock.day}`])
  const bones = useMemo(() => Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2 + Math.sin(i * 7) * 0.3, r = 3.4 + Math.sin(i * 3.1) * 0.6
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, rot: a * 1.7, len: 0.25 + (i % 3) * 0.12 }
  }), [])
  return (
    <group position={[P.x, 0, P.z]}>
      <mesh material={sunk} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}><circleGeometry args={[6.5, 32]} /></mesh>
      {/* The dead tree, standing, with its marks facing the way you come in */}
      <Prop url={M('dead_tree_trunk')} position={[0, 0, 0]} rotY={0.4} scale={2.6} />
      <Prop url={M('root_cluster_01')} position={[0.2, 0, 0.3]} rotY={2.1} scale={1.6} />
      <mesh material={marks} position={[-0.95, 1.25, 0.55]} rotation={[0, -1.1, 0]}><planeGeometry args={[0.7, 1.4]} /></mesh>
      <Prop url={M('boulder_01')} position={[4.6, 0, -2.4]} rotY={1.2} scale={0.9} />
      <Prop url={M('rock_moss_set_01')} position={[-4.2, 0, -3.1]} rotY={0.3} />
      {bones.map((b, i) => (
        <mesh key={i} material={bone} position={[b.x, 0.04, b.z]} rotation={[Math.PI / 2, 0, b.rot]} castShadow><capsuleGeometry args={[0.025, b.len, 3, 6]} /></mesh>
      ))}
      {/* Glowing caps in the roots: rare, and they grow back by the next day */}
      {!picked && [[1.3, 1.6], [1.6, 1.25], [1.05, 1.95], [-1.4, 1.3], [-1.7, 1.0]].map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh material={bone} position={[0, 0.06, 0]}><cylinderGeometry args={[0.012, 0.018, 0.12, 6]} /></mesh>
          <mesh material={glow} position={[0, 0.13, 0]}><sphereGeometry args={[0.05, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
        </group>
      ))}
      {!picked && <sprite material={GLOW_COLD} position={[0, 0.25, 1.4]} scale={[3.2, 1.6, 1]} />}
    </group>
  )
}

// ── Cairns: stacked stones leading the way ───────────────────────────────────
function Cairns() {
  const list = useMemo(() => cairns(), [])
  const geo = useMemo(() => new THREE.DodecahedronGeometry(0.22, 0), [])
  const mat = useMemo(() => { const m = new THREE.MeshStandardMaterial({ color: '#7a756a', roughness: 1 }); m.userData.rfNoLift = true; return m }, [])
  const place = (m: THREE.InstancedMesh | null) => {
    if (!m) return
    const o = new THREE.Object3D()
    let i = 0
    for (const c of list) {
      // Three stones, each smaller, stacked
      for (let k = 0; k < 3; k++) {
        o.position.set(c.x, 0.16 + k * 0.28, c.z)
        o.rotation.set(k, c.x + k, 0)
        o.scale.set(1.3 - k * 0.3, 0.8 - k * 0.15, 1.2 - k * 0.3)
        o.updateMatrix()
        m.setMatrixAt(i++, o.matrix)
      }
    }
    m.count = i
    m.instanceMatrix.needsUpdate = true
    m.computeBoundingSphere()
  }
  return <instancedMesh ref={place} args={[geo, mat, list.length * 3]} castShadow receiveShadow />
}

const VIEW = 85   // a place is drawn once you're this close
/** Models for each place, fetched in the background once you're heading that way. */
export const PLACE_MODELS: Record<PlaceId, string[]> = {
  pond: [],       // (its own models: POND_URLS)
  den: ['root_cluster_01', 'dead_tree_trunk', 'boulder_01'],
  shed: ['stone_fire_pit', 'tree_stump_01', 'wooden_axe', 'dead_tree_trunk', 'treasure_chest'],
  stones: ['wooden_candlestick'],
  camp: ['stone_fire_pit', 'wooden_stool_01', 'wooden_crate_02', 'wine_barrel_01', 'wooden_bucket_02', 'Lantern_01'],
  hollow: ['dead_tree_trunk', 'root_cluster_01', 'boulder_01', 'rock_moss_set_01'],
}
const fetched = new Set<PlaceId>()

/** Only the places near you exist; you discover each the first time you reach it. */
export default function DeepPlaces() {
  const camera = useThree((s) => s.camera)
  const near = useRef<Record<PlaceId, boolean>>({ pond: false, shed: false, den: false, stones: false, camp: false, hollow: false })
  const [, force] = useForceRender()

  useFrame(() => {
    let changed = false
    for (const p of PLACES) {
      const d = Math.hypot(camera.position.x - p.x, camera.position.z - p.z)
      const n = near.current[p.id] ? d < VIEW + 10 : d < VIEW
      if (d < VIEW + 70 && !fetched.has(p.id)) {
        fetched.add(p.id)
        for (const id of PLACE_MODELS[p.id]) useGLTF.preload(M(id))
        if (p.id === 'pond') { for (const u of POND_URLS) useGLTF.preload(u); useGLTF.preload(M('painted_wooden_bench')) }
      }
      if (n !== near.current[p.id]) { near.current[p.id] = n; changed = true }
      if (d < p.clear + 2 && usePlaces.getState().discover(p.id)) useSongTrees.getState().showToast(`${p.name}. ${p.found}`, p.found)
    }
    if (changed) {
      // Solid things in the places that are drawn
      _solid.length = 0
      const add = (id: PlaceId, list: [number, number, number][]) => { if (near.current[id]) for (const [x, z, r] of list) solid(PLACE[id].x + x, PLACE[id].z + z, r) }
      // (The pond's rocks and water are in its own ground map; only the bench here)
      add('pond', [[POND_BENCH.x - PLACE.pond.x, POND_BENCH.z - PLACE.pond.z, 0.55]])
      add('den', [[0, 0, 1.4], [3.2, -0.8, 0.7]])
      add('shed', [[-2, -2, 0.15], [2, -2, 0.15], [-2, 2, 0.15], [2, 1.4, 0.15], [-1.2, 0.6, 0.6], [0.4, 3.6, 0.7]])
      add('shed', [[1.9, -1.25, 0.6]])
      add('camp', [[2.4, 1.4, 0.75], [-3.2, 0.6, 0.55], [-3.6, 1.75, 0.5], [-1.9, 2.6, 0.45], [-1.5, -2.6, 1.1]])
      add('hollow', [[0, 0, 1.2], [4.6, -2.4, 0.9], [-4.2, -3.1, 0.9]])
      add('stones', Array.from({ length: 9 }, (_, i) => { const a = (i / 9) * Math.PI * 2; return [Math.cos(a) * 6.5, Math.sin(a) * 6.5, 0.5] as [number, number, number] }).concat([[0, 0, 1.4]]))
      force()
    }
  })

  return (
    <>
      <Cairns />
      {/* (Each place loads on its own, so one arriving never hides another) */}
      {near.current.pond && <Suspense fallback={null}><Pond /></Suspense>}
      {near.current.den && <Suspense fallback={null}><Den /></Suspense>}
      {near.current.shed && <Suspense fallback={null}><Workshop /></Suspense>}
      {near.current.stones && <Suspense fallback={null}><Stones /></Suspense>}
      {near.current.camp && <Suspense fallback={null}><Camp /></Suspense>}
      {near.current.hollow && <Suspense fallback={null}><Hollow /></Suspense>}
    </>
  )
}

function useForceRender() { return useReducer((n: number) => n + 1, 0) }
