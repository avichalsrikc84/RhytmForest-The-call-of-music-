import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useForestStore } from '../../store/useForestStore'
import { seededRNG } from '../../utils/rng'
import { daylight } from '../../world/timeOfDay'
import { playerPos } from '../../world/shared'
import { CAMPFIRE_XZ, WORLD_CENTER } from '../../world/layout'

/**
 * Forest creatures that react to the music.
 *
 *  • Butterflies (day): drift around the clearing; when a song plays they gather
 *    around you and dance, wings beating faster with the song's energy.
 *  • Moths (night): circle the cabin lanterns and the campfire; livelier with music.
 *  • Songbirds (day): a flock high over the trees; with music they sweep lower,
 *    circle tighter and swirl with the beat.
 *
 * Wing flapping runs on the GPU. Each group is one instanced draw call.
 */

// ── Wing textures (painted once on a canvas) ─────────────────────────────────
// Atlas of 4 species, each cell is a right wing pair (forewing + hindwing),
// root on the left edge, leading edge at the top.
type Species = { base: string; edge: string; vein: string; spots: string; glow?: string; kind: 'monarch' | 'morpho' | 'swallowtail' | 'moth' }
const SPECIES: Species[] = [
  { kind: 'monarch',     base: '#e8781a', edge: '#120c08', vein: '#140d08', spots: '#f6f0e4' },
  { kind: 'morpho',      base: '#2a6fe0', edge: '#0b0f1c', vein: '#10204a', spots: '#dfe8ff', glow: '#7fd0ff' },
  { kind: 'swallowtail', base: '#f2d64a', edge: '#17130a', vein: '#1b160b', spots: '#f6e9a8' },
  { kind: 'moth',        base: '#b9a98e', edge: '#6f604c', vein: '#857560', spots: '#e6dccb' },
]

function wingAtlas() {
  const S = 512
  const c = document.createElement('canvas')
  c.width = S * SPECIES.length
  c.height = S
  const g = c.getContext('2d')!
  const rng = seededRNG(321)

  SPECIES.forEach((sp, k) => {
    g.save()
    g.translate(k * S, 0)
    // Forewing: from the root (left middle) out to a pointed tip at the top right
    const fore = new Path2D()
    fore.moveTo(6, S * 0.5)
    fore.bezierCurveTo(S * 0.25, S * 0.06, S * 0.7, S * 0.02, S * 0.97, S * 0.08)
    fore.bezierCurveTo(S * 0.93, S * 0.3, S * 0.75, S * 0.47, S * 0.48, S * 0.53)
    fore.closePath()
    // Hindwing: rounder, below; swallowtails get a tail
    const hind = new Path2D()
    hind.moveTo(6, S * 0.52)
    hind.bezierCurveTo(S * 0.35, S * 0.48, S * 0.75, S * 0.56, S * 0.72, S * 0.78)
    if (sp.kind === 'swallowtail') {
      hind.lineTo(S * 0.64, S * 0.86)
      hind.lineTo(S * 0.66, S * 0.99)
      hind.lineTo(S * 0.56, S * 0.88)
    }
    hind.bezierCurveTo(S * 0.5, S * 0.97, S * 0.2, S * 0.8, 6, S * 0.56)
    hind.closePath()

    for (const path of [fore, hind]) {
      g.save()
      g.clip(path)
      // Base colour: darker at the root, brighter in the middle
      const grd = g.createRadialGradient(S * 0.08, S * 0.5, 4, S * 0.4, S * 0.45, S * 0.75)
      grd.addColorStop(0, sp.kind === 'moth' ? '#7a6a55' : '#1b130c')
      grd.addColorStop(0.25, sp.base)
      grd.addColorStop(0.8, sp.base)
      grd.addColorStop(1, sp.edge)
      g.fillStyle = grd
      g.fillRect(0, 0, S, S)
      if (sp.glow) {
        const sh = g.createLinearGradient(0, 0, S, S)
        sh.addColorStop(0.3, 'rgba(255,255,255,0)')
        sh.addColorStop(0.5, sp.glow + '55')
        sh.addColorStop(0.7, 'rgba(255,255,255,0)')
        g.fillStyle = sh
        g.fillRect(0, 0, S, S)
      }
      if (sp.kind === 'moth') {
        // Fine mottling and two faint bands
        for (let i = 0; i < 2200; i++) {
          g.fillStyle = `rgba(${rng() < 0.5 ? '70,58,44' : '235,225,205'},${rng() * 0.18})`
          g.fillRect(rng() * S, rng() * S, 1 + rng() * 4, 1 + rng() * 2)
        }
        g.strokeStyle = 'rgba(80,66,50,0.55)'
        g.lineWidth = 6
        for (const f of [0.38, 0.62]) {
          g.beginPath(); g.moveTo(S * f, S * 0.05); g.quadraticCurveTo(S * (f + 0.08), S * 0.5, S * (f - 0.05), S * 0.95); g.stroke()
        }
        // Eye spot on the hindwing
        g.fillStyle = 'rgba(60,45,35,0.7)'; g.beginPath(); g.arc(S * 0.42, S * 0.7, 18, 0, 7); g.fill()
        g.fillStyle = 'rgba(230,220,200,0.8)'; g.beginPath(); g.arc(S * 0.42, S * 0.7, 6, 0, 7); g.fill()
      }
      // Veins radiating from the root
      g.strokeStyle = sp.vein
      g.lineWidth = sp.kind === 'monarch' ? 7 : 3
      g.globalAlpha = sp.kind === 'moth' ? 0.35 : 0.9
      for (let i = 0; i < 9; i++) {
        const a = -0.95 + i * 0.24
        g.beginPath()
        g.moveTo(6, S * 0.52)
        g.quadraticCurveTo(S * 0.4, S * 0.52 + Math.sin(a) * S * 0.25, S * 1.05 * Math.cos(a * 0.6), S * 0.52 + Math.sin(a) * S * 0.6)
        g.stroke()
      }
      g.globalAlpha = 1
      g.restore()
      // Dark border
      g.save()
      g.strokeStyle = sp.edge
      g.lineWidth = sp.kind === 'moth' ? 10 : sp.kind === 'morpho' ? 34 : 26
      g.clip(path)
      g.stroke(path)
      g.restore()
    }
    // White spots along the border (not moths)
    if (sp.kind !== 'moth') {
      g.fillStyle = sp.spots
      for (let i = 0; i < 26; i++) {
        const t = i / 26
        const x = S * (0.5 + 0.45 * Math.sin(t * Math.PI * 0.9))
        const y = S * (0.1 + 0.8 * t)
        if (g.isPointInPath(fore, x, y) || g.isPointInPath(hind, x, y)) {
          g.beginPath(); g.arc(x - 8, y, 4 + rng() * 4, 0, 7); g.fill()
        }
      }
    }
    // Solid dark patch at the wing root — the body samples its colour here
    g.fillStyle = sp.kind === 'moth' ? '#6a5a47' : '#1b130c'
    g.fillRect(0, S * 0.44, 16, S * 0.12)
    g.restore()
  })

  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  t.generateMipmaps = true
  return t
}

/**
 * Butterfly mesh: body along +Z, wings in the XZ plane.
 * aWing = signed distance from the body (−1 left … +1 right) → used to flap.
 */
function butterflyGeo() {
  const parts: THREE.BufferGeometry[] = []
  const wing = (side: 1 | -1) => {
    const g = new THREE.PlaneGeometry(1, 1, 4, 1)
    g.rotateX(-Math.PI / 2)            // into XZ, +V → −Z (leading edge forward)
    g.translate(side * 0.5, 0, 0)
    const pos = g.attributes.position as THREE.BufferAttribute
    const uv = g.attributes.uv as THREE.BufferAttribute
    const w = new Float32Array(pos.count)
    for (let i = 0; i < pos.count; i++) {
      w[i] = pos.getX(i)
      // Mirror the texture for the left wing: root at the body
      uv.setX(i, side > 0 ? uv.getX(i) : 1 - uv.getX(i))
    }
    g.setAttribute('aWing', new THREE.BufferAttribute(w, 1))
    return g
  }
  parts.push(wing(1), wing(-1))
  // Slender body + head
  const body = new THREE.CapsuleGeometry(0.035, 0.42, 4, 8).rotateX(Math.PI / 2).translate(0, 0.01, 0.05)
  const head = new THREE.SphereGeometry(0.05, 8, 6).translate(0, 0.015, -0.24)
  for (const b of [body, head]) {
    b.setAttribute('aWing', new THREE.BufferAttribute(new Float32Array(b.attributes.position.count), 1))
    // Point body UVs at a dark corner of the cell (the wing root is dark)
    const uv = b.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.02, 0.5)
    parts.push(b)
  }
  return mergeWithAttr(parts)
}

/** Merge geometries keeping position, normal, uv and aWing. */
function mergeWithAttr(geos: THREE.BufferGeometry[]) {
  const ready = geos.map((g) => (g.index ? g.toNonIndexed() : g))
  let n = 0
  for (const g of ready) n += g.attributes.position.count
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), w = new Float32Array(n)
  let o = 0
  for (const g of ready) {
    const c = g.attributes.position.count
    pos.set(g.attributes.position.array as Float32Array, o * 3)
    nor.set(g.attributes.normal.array as Float32Array, o * 3)
    uv.set(g.attributes.uv.array as Float32Array, o * 2)
    w.set(g.attributes.aWing.array as Float32Array, o)
    o += c
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  out.setAttribute('aWing', new THREE.BufferAttribute(w, 1))
  return out
}

/**
 * Adds GPU wing flapping to a standard material.
 * Per instance: aPhase (flap phase), aRate (flap speed multiplier), aCell (atlas cell).
 */
function flapMaterial(opts: THREE.MeshStandardMaterialParameters, cells: number, amp: number, key: string) {
  const uniforms = { uTime: { value: 0 }, uRate: { value: 1 }, uAmp: { value: amp } }
  const m = new THREE.MeshStandardMaterial(opts)
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aWing; attribute float aPhase; attribute float aRate; attribute float aCell; attribute float aGlide;
uniform float uTime; uniform float uRate; uniform float uAmp;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_MAP
  vMapUv = vec2((vMapUv.x + aCell) / ${cells.toFixed(1)}, vMapUv.y);
#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  if (aWing != 0.0) {
    float rfS = sign(aWing);
    float rfD = abs(transformed.x);
    // Flap, with occasional glides (aGlide = 0 never glides … 1 glides often)
    float rfGate = mix(1.0, smoothstep(-0.2, 0.6, sin(uTime * 0.7 + aPhase * 3.1)), aGlide);
    float rfA = sin(uTime * uRate * aRate + aPhase) * uAmp * rfGate + 0.18 * (1.0 - rfGate);
    // Rotate the wing about the body axis (Z): lift the tip up
    transformed.x = rfS * rfD * cos(rfA);
    transformed.y += rfD * sin(rfA);
    // Wing tip trails a little behind the root
    transformed.z += rfD * rfD * 0.06 * sin(uTime * uRate * aRate + aPhase - 1.2);
  }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  float rfA2 = sin(uTime * uRate * aRate + aPhase) * uAmp;
  if (abs(aWing) > 0.0) objectNormal = normalize(vec3(-sign(aWing) * sin(rfA2), cos(rfA2), 0.0));`)
  }
  m.customProgramCacheKey = () => key
  m.userData.rfNoLift = true
  return { m, uniforms }
}

function instanceAttrs(geo: THREE.BufferGeometry, n: number, fill: (i: number) => [number, number, number, number]) {
  const ph = new Float32Array(n), rate = new Float32Array(n), cell = new Float32Array(n), glide = new Float32Array(n)
  for (let i = 0; i < n; i++) [ph[i], rate[i], cell[i], glide[i]] = fill(i)
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(ph, 1))
  geo.setAttribute('aRate', new THREE.InstancedBufferAttribute(rate, 1))
  geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 1))
  geo.setAttribute('aGlide', new THREE.InstancedBufferAttribute(glide, 1))
}

const _o = new THREE.Object3D()
const _v = new THREE.Vector3()
const _look = new THREE.Vector3()

// ── The cabin is solid to flying things ──────────────────────────────────────
// Body, porch and roof overhang (x, z) and its roof height.
const CAB = { x0: -8.05, x1: -2.6, z0: -0.05, z1: 5.45, top: 5.6 }

/** True while the player is inside the cabin or on its porch. */
export function playerInCabin() {
  return playerPos.x > CAB.x0 && playerPos.x < CAB.x1 && playerPos.z > CAB.z0 && playerPos.z < CAB.z1
}

/** Moves a point that's inside the cabin out through the nearest wall. */
export function keepOutOfCabin(v: THREE.Vector3, margin = 0.3) {
  const x0 = CAB.x0 - margin, x1 = CAB.x1 + margin, z0 = CAB.z0 - margin, z1 = CAB.z1 + margin
  if (v.x <= x0 || v.x >= x1 || v.z <= z0 || v.z >= z1 || v.y > CAB.top) return
  const dl = v.x - x0, dr = x1 - v.x, db = v.z - z0, df = z1 - v.z
  const m = Math.min(dl, dr, db, df)
  if (m === dl) v.x = x0
  else if (m === dr) v.x = x1
  else if (m === db) v.z = z0
  else v.z = z1
}

// ── Butterflies (day) ────────────────────────────────────────────────────────
const BUTTERFLIES = 36
const SPAN = 0.075   // half-wingspan in metres (≈15 cm across)

function Butterflies({ atlas }: { atlas: THREE.Texture }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const gather = useRef(0)   // 0 = wandering, 1 = dancing around the player

  const { geo, mat, uniforms, data } = useMemo(() => {
    const rng = seededRNG(808)
    const geo = butterflyGeo()
    instanceAttrs(geo, BUTTERFLIES, () => [rng() * 6.28, 0.85 + rng() * 0.35, Math.floor(rng() * 3), 0.6])
    const { m, uniforms } = flapMaterial({ map: atlas, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 }, SPECIES.length, 1.05, 'rf-butterfly')
    const data = Array.from({ length: BUTTERFLIES }, () => ({
      home: new THREE.Vector3(WORLD_CENTER.x + (rng() - 0.5) * 34, 0.6 + rng() * 1.4, WORLD_CENTER.z + (rng() - 0.5) * 28),
      orbitR: 1.3 + rng() * 3.2, orbitH: 0.7 + rng() * 1.9, orbitS: (0.25 + rng() * 0.35) * (rng() < 0.5 ? -1 : 1),
      a: rng() * 6.28, f1: 0.3 + rng() * 0.5, f2: 0.5 + rng() * 0.7, ph: rng() * 6.28,
      pos: new THREE.Vector3(), prev: new THREE.Vector3(), init: false,
    }))
    return { geo, mat: m, uniforms, data }
  }, [atlas])

  useFrame((state, rawDt) => {
    const m = mesh.current
    if (!m) return
    const dt = Math.min(rawDt, 0.05)
    const t = state.clock.elapsedTime
    const { isPlaying, energy } = useForestStore.getState()
    const day = 1 - daylight.fireflies
    gather.current += ((isPlaying ? 1 : 0) - gather.current) * (1 - Math.exp(-0.6 * dt))
    const gth = gather.current
    uniforms.uTime.value = t
    uniforms.uRate.value = 13 + energy * 14 * gth

    for (let i = 0; i < BUTTERFLIES; i++) {
      const d = data[i]
      // Wandering path around home
      const wx = d.home.x + Math.sin(t * d.f1 * 0.4 + d.ph) * 2.2 + Math.sin(t * d.f2 * 0.6 + d.ph * 2) * 0.8
      const wy = d.home.y + Math.sin(t * d.f2 * 0.8 + d.ph) * 0.35
      const wz = d.home.z + Math.cos(t * d.f1 * 0.35 + d.ph) * 2.2 + Math.cos(t * d.f2 * 0.5 + d.ph * 3) * 0.8
      // Dancing orbit around the player, swirling faster with energy.
      // While you're in the cabin they dance round the campfire instead.
      d.a += dt * d.orbitS * (1 + energy * 1.6)
      const r = d.orbitR * (1 + Math.sin(t * 0.9 + d.ph) * 0.25)
      const indoors = playerInCabin()
      const cx = indoors ? CAMPFIRE_XZ.x : playerPos.x, cz = indoors ? CAMPFIRE_XZ.z : playerPos.z
      const ox = cx + Math.cos(d.a) * r
      const oy = d.orbitH + Math.sin(t * (1.5 + energy * 2) + d.ph) * (0.25 + energy * 0.35)
      const oz = cz + Math.sin(d.a) * r
      _v.set(wx + (ox - wx) * gth, wy + (oy - wy) * gth, wz + (oz - wz) * gth)
      // Flutter: small fast bobs, like real butterfly flight
      _v.y += Math.sin(t * 9 + d.ph) * 0.04
      _v.x += Math.sin(t * 5.3 + d.ph * 2) * 0.03
      keepOutOfCabin(_v)
      if (!d.init) { d.pos.copy(_v); d.prev.copy(_v); d.init = true }
      d.prev.copy(d.pos)
      d.pos.lerp(_v, 1 - Math.exp(-3 * dt))
      // Slides along the walls instead of flying through them
      keepOutOfCabin(d.pos)

      _o.position.copy(d.pos)
      _look.subVectors(d.pos, d.prev)
      if (_look.lengthSq() > 1e-8) {
        _look.y *= 0.3
        _o.lookAt(_look.normalize().multiplyScalar(-1).add(d.pos))   // body +Z is the tail, so face −Z forward
      }
      _o.scale.setScalar(SPAN * day)
      _o.updateMatrix()
      m.setMatrixAt(i, _o.matrix)
    }
    m.instanceMatrix.needsUpdate = true
    m.visible = day > 0.02
  })

  return <instancedMesh ref={mesh} args={[geo, mat, BUTTERFLIES]} frustumCulled={false} />
}

// ── Moths (night) around the lanterns and the campfire ───────────────────────
const MOTHS = 30
const MOTH_LIGHTS = [
  new THREE.Vector3(-3.05, 2.45, 1.3), new THREE.Vector3(-3.05, 2.45, 4.1),
  new THREE.Vector3(-4.0, 2.05, 2.0),  new THREE.Vector3(-4.95, 2.05, 5.4),
  new THREE.Vector3(CAMPFIRE_XZ.x, 1.7, CAMPFIRE_XZ.z),
]

function Moths({ atlas }: { atlas: THREE.Texture }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const { geo, mat, uniforms, data } = useMemo(() => {
    const rng = seededRNG(919)
    const geo = butterflyGeo()
    instanceAttrs(geo, MOTHS, () => [rng() * 6.28, 0.8 + rng() * 0.5, 3, 0])
    const { m, uniforms } = flapMaterial({ map: atlas, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }, SPECIES.length, 0.9, 'rf-moth')
    const data = Array.from({ length: MOTHS }, (_, i) => ({
      light: MOTH_LIGHTS[i % MOTH_LIGHTS.length],
      r: (i % MOTH_LIGHTS.length === 4 ? 0.9 : 0.3) + rng() * 0.6,
      s: (1.2 + rng() * 1.6) * (rng() < 0.5 ? -1 : 1), a: rng() * 6.28, ph: rng() * 6.28, tilt: rng() * 0.9,
      pos: new THREE.Vector3(), prev: new THREE.Vector3(), init: false,
    }))
    return { geo, mat: m, uniforms, data }
  }, [atlas])

  useFrame((state, rawDt) => {
    const m = mesh.current
    if (!m) return
    const dt = Math.min(rawDt, 0.05)
    const t = state.clock.elapsedTime
    const { isPlaying, energy } = useForestStore.getState()
    const night = daylight.fireflies
    const lively = isPlaying ? 1 + energy * 1.4 : 1
    uniforms.uTime.value = t
    uniforms.uRate.value = 26 * lively

    for (let i = 0; i < MOTHS; i++) {
      const d = data[i]
      d.a += dt * d.s * lively
      // Erratic loops around the light: an orbit on a tilted plane plus darting
      const r = d.r * (1 + Math.sin(t * 2.3 + d.ph) * 0.3) * (isPlaying ? 1 + energy * 0.5 : 1)
      _v.set(
        d.light.x + Math.cos(d.a) * r + Math.sin(t * 7 + d.ph) * 0.05,
        d.light.y + Math.sin(d.a * 1.3 + d.ph) * r * d.tilt * 0.6 + Math.sin(t * 11 + d.ph) * 0.03,
        d.light.z + Math.sin(d.a) * r + Math.cos(t * 6 + d.ph) * 0.05,
      )
      if (!d.init) { d.pos.copy(_v); d.prev.copy(_v); d.init = true }
      d.prev.copy(d.pos)
      d.pos.lerp(_v, 1 - Math.exp(-9 * dt))
      _o.position.copy(d.pos)
      _look.subVectors(d.pos, d.prev)
      if (_look.lengthSq() > 1e-8) _o.lookAt(_look.normalize().multiplyScalar(-1).add(d.pos))
      _o.scale.setScalar(0.03 * night)
      _o.updateMatrix()
      m.setMatrixAt(i, _o.matrix)
    }
    m.instanceMatrix.needsUpdate = true
    m.visible = night > 0.02
  })

  return <instancedMesh ref={mesh} args={[geo, mat, MOTHS]} frustumCulled={false} />
}

// ── Songbird flock (day) ─────────────────────────────────────────────────────
const BIRDS = 30

/** Small songbird: lathe body (head → tail), tapered wings with a swept tip, forked tail. */
function songbirdGeo() {
  const prof: [number, number][] = [
    [0, -0.5], [0.05, -0.47], [0.085, -0.4], [0.075, -0.33], [0.1, -0.24], [0.13, -0.1],
    [0.125, 0.04], [0.09, 0.16], [0.05, 0.26], [0.03, 0.3],
  ]
  const body = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 12)
  body.rotateX(Math.PI / 2)                // axis Y → Z, head at −Z
  body.scale(1, 0.85, 1)
  const beak = new THREE.ConeGeometry(0.025, 0.09, 6).rotateX(-Math.PI / 2).translate(0, -0.005, -0.54)

  const wing = (side: 1 | -1) => {
    const s = new THREE.Shape()
    s.moveTo(0, -0.1)
    s.bezierCurveTo(0.25, -0.16, 0.5, -0.12, 0.62, -0.02)  // leading edge to the swept tip
    s.bezierCurveTo(0.45, 0.02, 0.3, 0.08, 0.18, 0.1)
    s.lineTo(0, 0.12)
    s.closePath()
    const g = new THREE.ShapeGeometry(s, 8)
    g.rotateX(Math.PI / 2)
    if (side < 0) g.scale(-1, 1, 1)
    g.translate(0, 0.02, 0)
    const pos = g.attributes.position as THREE.BufferAttribute
    const w = new Float32Array(pos.count)
    for (let i = 0; i < pos.count; i++) w[i] = pos.getX(i) / 0.62
    g.setAttribute('aWing', new THREE.BufferAttribute(w, 1))
    return g
  }
  const tail = new THREE.Shape()
  tail.moveTo(-0.03, 0.26); tail.lineTo(-0.09, 0.5); tail.lineTo(0, 0.43); tail.lineTo(0.09, 0.5); tail.lineTo(0.03, 0.26); tail.closePath()
  const tailG = new THREE.ShapeGeometry(tail).rotateX(Math.PI / 2)
  const parts = [body, beak, tailG]
  for (const p of parts) p.setAttribute('aWing', new THREE.BufferAttribute(new Float32Array(p.attributes.position.count), 1))
  const geos = [...parts, wing(1), wing(-1)]
  for (const g of geos) if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2))
  // Keep the smooth lathe normals (recomputing on merged triangles would facet the body)
  return mergeWithAttr(geos)
}

function Songbirds() {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const near = useRef(0)   // 0 = high and wide, 1 = low swirl over the clearing (music on)
  const { geo, mat, uniforms, data } = useMemo(() => {
    const rng = seededRNG(5150)
    const geo = songbirdGeo()
    instanceAttrs(geo, BIRDS, () => [rng() * 6.28, 0.85 + rng() * 0.3, 0, 0.75])
    const { m, uniforms } = flapMaterial({ color: '#2b2622', roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide }, 1, 0.75, 'rf-songbird')
    const data = Array.from({ length: BIRDS }, () => ({
      off: new THREE.Vector3((rng() - 0.5) * 6, (rng() - 0.5) * 2.5, (rng() - 0.5) * 6),
      lag: rng() * 0.9, ph: rng() * 6.28,
      pos: new THREE.Vector3(), prev: new THREE.Vector3(), init: false,
    }))
    return { geo, mat: m, uniforms, data }
  }, [])

  const ang = useRef(0)

  useFrame((state, rawDt) => {
    const m = mesh.current
    if (!m) return
    const dt = Math.min(rawDt, 0.05)
    const t = state.clock.elapsedTime
    const { isPlaying, energy } = useForestStore.getState()
    const day = 1 - daylight.fireflies
    near.current += ((isPlaying ? 1 : 0) - near.current) * (1 - Math.exp(-0.35 * dt))
    const n = near.current
    const R = 34 - n * 18 + Math.sin(t * 0.13) * 4             // circle radius
    const H = 26 - n * 11 + Math.sin(t * 0.21) * 2              // height
    const speed = (6.5 + n * energy * 6) / R                    // ~6–12 m/s along the circle
    ang.current += dt * speed
    uniforms.uTime.value = t
    uniforms.uRate.value = 15 + n * energy * 8

    for (let i = 0; i < BIRDS; i++) {
      const d = data[i]
      const a = ang.current - d.lag * 0.35
      // Flock spreads and pulses with the music, like a small murmuration
      const pulse = 1 + n * (0.35 + energy * 0.9) * Math.sin(t * 1.1 + d.ph)
      _v.set(
        WORLD_CENTER.x + Math.cos(a) * R + d.off.x * pulse,
        H + d.off.y * pulse + Math.sin(t * 0.8 + d.ph) * 0.6,
        WORLD_CENTER.z + Math.sin(a) * R + d.off.z * pulse,
      )
      if (!d.init) { d.pos.copy(_v); d.prev.copy(_v); d.init = true }
      d.prev.copy(d.pos)
      d.pos.lerp(_v, 1 - Math.exp(-2.2 * dt))
      _o.position.copy(d.pos)
      _look.subVectors(d.pos, d.prev)
      if (_look.lengthSq() > 1e-8) {
        _o.lookAt(_look.normalize().multiplyScalar(-1).add(d.pos))
        _o.rotateZ(Math.sign(speed) * 0.35)      // bank into the turn
      }
      _o.scale.setScalar(0.32 * day)               // ≈20 cm long, 40 cm wingspan
      _o.updateMatrix()
      m.setMatrixAt(i, _o.matrix)
    }
    m.instanceMatrix.needsUpdate = true
    m.visible = day > 0.02
  })

  return <instancedMesh ref={mesh} args={[geo, mat, BIRDS]} frustumCulled={false} />
}

export default function Creatures() {
  const atlas = useMemo(wingAtlas, [])
  return (
    <>
      <Butterflies atlas={atlas} />
      <Moths atlas={atlas} />
      <Songbirds />
    </>
  )
}
