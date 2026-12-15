import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { seededRNG } from '../../utils/rng'
import { useForestStore } from '../../store/useForestStore'
import { useSongTrees, treeGrowth, growthName, type SongTree } from '../../world/songTrees'
import { buildCanopyGeo, getBarkTex, getLeafTex } from './Tree'

const GROW_MS = 4500
const HEIGHT = 1.7

// ── Shared geometry (built once for every song tree) ─────────────────────────
let _geo: { trunk: THREE.BufferGeometry; canopy: THREE.BufferGeometry; orb: THREE.BufferGeometry; ring: THREE.BufferGeometry } | null = null
function getGeo() {
  if (_geo) return _geo
  const pts: THREE.Vector2[] = []
  for (let i = 0; i <= 10; i++) {
    const t = i / 10
    const r = t < 0.08 ? 0.07 * (1.6 - t * 7) : 0.055 * (1 - t * 0.75)
    pts.push(new THREE.Vector2(Math.max(r, 0.012), t * HEIGHT))
  }
  _geo = {
    trunk:  new THREE.LatheGeometry(pts, 9),
    canopy: buildCanopyGeo(new THREE.Vector3(0, HEIGHT * 0.95, 0), 0.36, seededRNG(4242), 2),
    orb:    new THREE.SphereGeometry(0.11, 16, 12),
    ring:   new THREE.RingGeometry(0.42, 0.5, 40),
  }
  return _geo
}

/** Overshoots slightly then settles — reads as a living thing springing up. */
function easeOutBack(t: number) {
  const c = 1.6
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2)
}

function SongSapling({ tree, near }: { tree: SongTree; near: boolean }) {
  const geo   = useMemo(() => getGeo(), [])
  const grow  = useRef<THREE.Group>(null)
  const sway  = useRef<THREE.Group>(null)
  const orb   = useRef<THREE.Mesh>(null)
  const ring  = useRef<THREE.Mesh>(null)

  const mats = useMemo(() => {
    const glow = new THREE.Color().setHSL(tree.hue / 360, 0.75, 0.55)
    const leaf = new THREE.Color().setHSL(tree.hue / 360, 0.35, 0.22)
    const bark = getBarkTex()
    return {
      trunk:  new THREE.MeshStandardMaterial({ map: bark, color: '#3a2412', roughness: 0.95, bumpMap: bark, bumpScale: 0.3 }),
      canopy: new THREE.MeshStandardMaterial({ map: getLeafTex(), color: leaf, emissive: glow, emissiveIntensity: 0.1, roughness: 0.8 }),
      orb:    new THREE.MeshBasicMaterial({ color: glow.clone().multiplyScalar(1.6), transparent: true, opacity: 0.9 }),
      ring:   new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }),
    }
  }, [tree.hue])

  const phase = useMemo(() => (tree.x * 1.3 + tree.z * 0.7) % (Math.PI * 2), [tree.x, tree.z])
  // How big it has grown (recomputed when its play count changes)
  const grown = useMemo(() => treeGrowth(tree), [tree])

  useFrame((state) => {
    const t = state.clock.elapsedTime
    const age = Math.min(1, (Date.now() - tree.plantedAt) / GROW_MS)
    // Sprouts in a few seconds, then keeps growing over weeks and with every play
    const g = (age < 1 ? Math.max(0.001, easeOutBack(age)) : 1) * grown
    const { energy, currentTrack, isPlaying } = useForestStore.getState()
    const mine = isPlaying && currentTrack?.id === tree.videoId

    if (grow.current) grow.current.scale.setScalar(g)
    if (sway.current) {
      sway.current.rotation.z = Math.sin(t * 0.9 + phase) * 0.03
      sway.current.rotation.x = Math.sin(t * 0.7 + phase * 1.4) * 0.02
    }
    if (orb.current) {
      // Beats harder when it's the song that's playing
      const beat = mine ? 0.75 + energy * 0.6 + Math.sin(t * 6) * 0.12 : 0.55 + Math.sin(t * 1.4 + phase) * 0.1
      orb.current.scale.setScalar(beat)
      mats.canopy.emissiveIntensity = mine ? 0.16 + energy * 0.12 : near ? 0.14 : 0.1
    }
    if (ring.current) {
      // Ring bursts outward while it grows, then breathes gently
      const burst = age < 1 ? 1 + (1 - age) * 3 : 1 + Math.sin(t * 1.2 + phase) * 0.05
      ring.current.scale.setScalar(burst)
      mats.ring.opacity = age < 1 ? 0.6 * age : near || mine ? 0.55 : 0.3
    }
  })

  return (
    <group position={[tree.x, 0, tree.z]}>
      <mesh ref={ring} geometry={geo.ring} material={mats.ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} />
      <group ref={grow}>
        <group ref={sway}>
          <mesh geometry={geo.trunk} material={mats.trunk} castShadow />
          <mesh geometry={geo.canopy} material={mats.canopy} castShadow />
          <mesh ref={orb} geometry={geo.orb} material={mats.orb} position={[0, HEIGHT * 0.95, 0]} />
        </group>
      </group>

      {near && (
        <Html position={[0, HEIGHT * grown + 0.75, 0]} center distanceFactor={6} zIndexRange={[10, 0]}>
          <div style={{
            fontFamily: 'Cinzel, serif',
            fontSize: '13px',
            fontWeight: 600,
            letterSpacing: '0.05em',
            color: `hsl(${tree.hue}, 85%, 78%)`,
            textShadow: `0 0 14px hsl(${tree.hue}, 85%, 50%), 0 2px 6px #000`,
            whiteSpace: 'nowrap',
            maxWidth: '320px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            pointerEvents: 'none',
            userSelect: 'none',
          }}>
            ♪ {tree.name}
            <div style={{ fontSize: '10px', opacity: 0.75, fontWeight: 400, textAlign: 'center', marginTop: 2 }}>
              {growthName(grown)} · played {tree.plays ?? 0}×
            </div>
          </div>
        </Html>
      )}
    </group>
  )
}

/** Every song the player has planted. */
export default function SongTrees() {
  const trees  = useSongTrees((s) => s.trees)
  const nearId = useSongTrees((s) => s.nearId)
  return (
    <>
      {trees.map((t) => <SongSapling key={t.id} tree={t} near={t.id === nearId} />)}
    </>
  )
}
