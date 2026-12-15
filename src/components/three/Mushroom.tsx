import React, { useMemo } from 'react'
import * as THREE from 'three'
import { seededRNG } from '../../utils/rng'
import { mushroomCapTexture } from '../../utils/textures'
import { terrainHeight } from '../../world/layout'

let _capTex: THREE.CanvasTexture | null = null
function getCapTex() { return (_capTex ??= mushroomCapTexture()) }

/**
 * Three kinds of forest mushroom:
 *   toadstool: the red, white-spotted fly agaric (under birch and pine)
 *   bolete:    a fat brown cep with a thick pale stem (at the foot of trees)
 *   pale:      little tan caps that grow in tight clumps on rotting wood
 */
export type MushroomKind = 'toadstool' | 'bolete' | 'pale'

interface KindLook { cap: string; stem: string; gill: string; spotted: boolean; capW: [number, number]; stemH: [number, number]; stemR: [number, number]; flat: number }
const LOOK: Record<MushroomKind, KindLook> = {
  toadstool: { cap: '#7a1515', stem: '#c8b89a', gill: '#f0d8c0', spotted: true,  capW: [0.14, 0.24], stemH: [0.25, 0.45], stemR: [0.04, 0.06], flat: 0.9 },
  bolete:    { cap: '#6b4325', stem: '#d6c7a4', gill: '#c9b77a', spotted: false, capW: [0.13, 0.2],  stemH: [0.14, 0.24], stemR: [0.055, 0.08], flat: 0.62 },
  pale:      { cap: '#b39a72', stem: '#e2d6bc', gill: '#ede2cc', spotted: false, capW: [0.05, 0.09], stemH: [0.1, 0.2],   stemR: [0.012, 0.02], flat: 0.55 },
}

// One set of materials per kind, shared by every mushroom of that kind
const MATS = new Map<MushroomKind, { cap: THREE.Material; stem: THREE.Material; gill: THREE.Material }>()
function matsOf(kind: MushroomKind) {
  let m = MATS.get(kind)
  if (!m) {
    const L = LOOK[kind]
    m = {
      cap: new THREE.MeshStandardMaterial({ color: L.cap, map: L.spotted ? getCapTex() : null, roughness: kind === 'bolete' ? 0.6 : 0.75 }),
      stem: new THREE.MeshStandardMaterial({ color: L.stem, roughness: 0.9 }),
      gill: new THREE.MeshStandardMaterial({ color: L.gill, roughness: 0.95, side: THREE.BackSide }),
    }
    MATS.set(kind, m)
  }
  return m
}

interface MushroomProps {
  position: [number, number, number]
  scale?: number
  seed?: number
  kind?: MushroomKind
}

export function Mushroom({ position, scale = 1, seed = 1, kind = 'toadstool' }: MushroomProps) {
  const mats = matsOf(kind)
  // Shape worked out once per mushroom (a re-render must never change it)
  const shape = useMemo(() => {
    const L = LOOK[kind]
    const rng = seededRNG(seed)
    const lerp = (r: [number, number]) => r[0] + rng() * (r[1] - r[0])
    const stemHeight = lerp(L.stemH) * scale
    const stemR = lerp(L.stemR) * scale
    const capR = lerp(L.capW) * scale
    const tilt = (rng() - 0.5) * (kind === 'pale' ? 0.5 : 0.25)
    const rotY = rng() * Math.PI * 2
    // Lathe profile for the cap: a bell for the toadstool, a bun for the bolete, a little dome for the pale ones
    const pts: THREE.Vector2[] = []
    const steps = 12
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const r = capR * Math.sin(t * Math.PI) * (1 + Math.sin(t * Math.PI * 0.5) * 0.3)
      pts.push(new THREE.Vector2(r, t * capR * L.flat))
    }
    const capGeo = new THREE.LatheGeometry(pts, kind === 'pale' ? 9 : 12)
    // Stem: tapered (the bolete's is fat at the base)
    const base = kind === 'bolete' ? 1.5 : 1.3
    const stemGeo = new THREE.LatheGeometry([
      new THREE.Vector2(stemR * base, 0),
      new THREE.Vector2(stemR * (kind === 'bolete' ? 1.35 : 1.1), stemHeight * 0.3),
      new THREE.Vector2(stemR * 0.9, stemHeight * 0.7),
      new THREE.Vector2(stemR * 1.1, stemHeight),
    ], 8)
    const gillGeo = new THREE.ConeGeometry(capR * 0.75, capR * 0.18, 10, 1, true)
    return { stemHeight, capR, tilt, rotY, capGeo, stemGeo, gillGeo }
  }, [kind, seed, scale])

  return (
    <group position={position} rotation={[shape.tilt, shape.rotY, 0]}>
      <mesh geometry={shape.stemGeo} material={mats.stem} castShadow={kind !== 'pale'} />
      <mesh geometry={shape.capGeo} material={mats.cap} position={[0, shape.stemHeight * 0.85, 0]} castShadow={kind !== 'pale'} />
      {/* Gills underneath */}
      <mesh geometry={shape.gillGeo} material={mats.gill} position={[0, shape.stemHeight * 0.86, 0]} rotation={[Math.PI, 0, 0]} />
    </group>
  )
}

/** A fairy ring of toadstools */
export function MushroomRing({ cx, cz, seed = 1 }: { cx: number; cz: number; seed?: number }) {
  const shrooms = useMemo(() => {
    const rng = seededRNG(seed)
    const count = 4 + Math.floor(rng() * 5)
    const radius = 0.5 + rng() * 0.4
    return Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2 + rng() * 0.3
      return {
        x: cx + Math.sin(angle) * radius,
        z: cz + Math.cos(angle) * radius,
        scale: 0.5 + rng() * 0.8,
        seed: seed * 7 + i,
      }
    })
  }, [cx, cz, seed])

  return (
    <>
      {shrooms.map((s, i) => (
        <Mushroom key={i} position={[s.x, terrainHeight(s.x, s.z), s.z]} scale={s.scale} seed={s.seed} />
      ))}
    </>
  )
}

/** A clump at the foot of a tree, a rock or a log: a few of one kind, big ones with little ones around them. */
export function MushroomClump({ x, z, kind, seed = 1, n = 3 }: { x: number; z: number; kind: MushroomKind; seed?: number; n?: number }) {
  const list = useMemo(() => {
    const rng = seededRNG(seed)
    const spread = kind === 'pale' ? 0.16 : 0.3
    return Array.from({ length: n }, (_, i) => {
      const a = rng() * Math.PI * 2, r = i === 0 ? 0 : spread * (0.5 + rng())
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r
      return { px, pz, sc: (i === 0 ? 1 : 0.45 + rng() * 0.45) * (kind === 'pale' ? 1.3 : 0.75 + rng() * 0.4), seed: seed * 13 + i }
    })
  }, [x, z, kind, seed, n])
  return (
    <>
      {list.map((m, i) => (
        <Mushroom key={i} kind={kind} position={[m.px, terrainHeight(m.px, m.pz), m.pz]} scale={m.sc} seed={m.seed} />
      ))}
    </>
  )
}
