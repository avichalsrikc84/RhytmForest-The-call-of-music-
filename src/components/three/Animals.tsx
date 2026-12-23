import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
// drei loads models with three-stdlib's copy of GLTFLoader
import type { GLTFLoader, GLTFLoaderPlugin, GLTFParser } from 'three-stdlib'
import { useForestStore } from '../../store/useForestStore'
import { seededRNG } from '../../utils/rng'
import { daylight } from '../../world/timeOfDay'
import { playerPos, birdWorldPos, animalBodies } from '../../world/shared'
import { night as nightEv } from '../../world/night'
import { RARES, useStreak, type Rare } from '../../world/streaks'
import { friendOf, giftFor, useGifts } from '../../world/friends'
import { seasonNow } from '../../world/seasons'
import { useCraft } from '../../world/crafting'

/** Trust needed before an animal brings you gifts, and before it warns you of the Challava. */
const GIFT_TRUST = 3
const WARN_TRUST = 4
import { collidersNear, inCabinPlot, CAMPFIRE_XZ, MYSTIC_TREE_XZ, WORLD_CENTER, SEAT_XZ, terrainHeight, type Collider } from '../../world/layout'
import { Motion, fitModel, headBones, stripRootMotion, type Intent } from './animalMotion'
import { useSongTrees } from '../../world/songTrees'
import {
  ANIMAL_URLS, useAnimals, handFood, loadTrust, saveTrust,
  TRUST_FRIENDLY, TRUST_COMPANION, TRUST_MAX, type Food,
} from '../../world/animals'
import { FoodMesh } from './Food'
import { PoseLayer, Gait, findLegs, lookAt, findLifeBones, alive, type LookState } from './animalRig'
import { warmObject } from './Performance'

/**
 * Animated animals loaded from src/assets/animals/ (deer.glb, rabbit.glb …).
 *
 * Without music they graze and roam, and shy ones run if you rush at them.
 * When a song plays they gather round the campfire beside the cabin, face the
 * fire and listen peacefully, nodding along at the song's tempo; rabbits hop and
 * deer prance to lively songs. Running at them, or the bird swooping low past
 * them, scares them off for about 40 seconds before they come back.
 * Press F to feed the one you're next to, G to pet it. Each feed or pet builds
 * trust (remembered between sessions): friendly animals stop running from you,
 * and close friends follow you around for a while.
 */

type Behaviour = 'grazer' | 'hopper' | 'flyer' | 'rester'

export interface SpeciesCfg {
  file: string
  label: string
  count: number
  height: number          // real height in metres (top of the model)
  walk: number            // m/s
  run: number             // m/s
  behaviour: Behaviour
  food: Food | null
  shyness: number         // flee distance (m) while still shy
  day?: boolean
  night?: boolean
  /** Real-world size the model is scaled to: its height, or its length / wingspan */
  size: number
  sizeBy: 'height' | 'length'
  /** If the model has no walk clip, it can't stand either (lies in every frame): rest in place */
  restsWithoutWalk?: boolean
}

export const SPECIES: SpeciesCfg[] = [
  { file: 'deer',     label: 'deer',     count: 3, height: 1.75, size: 1.85, sizeBy: 'height', walk: 1.5, run: 6.0, behaviour: 'grazer', food: 'apple',  shyness: 4.5 },
  { file: 'elk',      label: 'elk',      count: 2, height: 2.3,  size: 2.35, sizeBy: 'height', walk: 1.2, run: 6.5, behaviour: 'grazer', food: 'apple',  shyness: 5.0 },
  { file: 'rabbit',   label: 'rabbit',   count: 5, height: 0.38, size: 0.42, sizeBy: 'height', walk: 0.9, run: 5.0, behaviour: 'hopper', food: 'carrot', shyness: 2.4 },
  { file: 'hare',     label: 'hare',     count: 3, height: 0.45, size: 0.5,  sizeBy: 'height', walk: 1.0, run: 5.5, behaviour: 'hopper', food: 'carrot', shyness: 2.6 },
  { file: 'fox',      label: 'fox',      count: 2, height: 0.6,  size: 1.05, sizeBy: 'length', walk: 1.3, run: 5.0, behaviour: 'rester', food: 'apple',  shyness: 3.0, restsWithoutWalk: true },
  { file: 'squirrel', label: 'squirrel', count: 3, height: 0.25, size: 0.42, sizeBy: 'length', walk: 1.2, run: 4.0, behaviour: 'hopper', food: 'acorn',  shyness: 2.0, day: true },
  // Realistic WildMesh_3D animals (see src/assets/animals/README.md for credits)
  { file: 'doe',      label: 'doe',      count: 4, height: 1.45, size: 1.45, sizeBy: 'height', walk: 1.4, run: 6.0, behaviour: 'grazer', food: 'apple',  shyness: 4.5 },
  { file: 'boar',     label: 'wild boar', count: 3, height: 0.95, size: 1.55, sizeBy: 'length', walk: 1.1, run: 5.5, behaviour: 'grazer', food: 'acorn',  shyness: 4.0 },
  { file: 'pheasant', label: 'pheasant', count: 3, height: 0.62, size: 0.85, sizeBy: 'length', walk: 0.7, run: 3.8, behaviour: 'grazer', food: 'acorn',  shyness: 2.6, day: true },
  { file: 'moose',    label: 'moose',    count: 1, height: 2.45, size: 2.55, sizeBy: 'height', walk: 1.1, run: 6.0, behaviour: 'grazer', food: 'apple',  shyness: 6.0 },
  { file: 'bear',     label: 'bear',     count: 1, height: 1.25, size: 2.05, sizeBy: 'length', walk: 1.1, run: 6.0, behaviour: 'grazer', food: 'apple',  shyness: 6.5 },
  { file: 'wolf',     label: 'wolf',     count: 2, height: 0.85, size: 1.55, sizeBy: 'length', walk: 1.4, run: 6.5, behaviour: 'grazer', food: 'apple',  shyness: 5.5, night: true },
]

const isSmall = (c: SpeciesCfg) => c.height < 0.8
/** How far off an animal hears you playing, and comes over to listen. */
const HEAR_MUSIC = 32
/** Dangerous kinds: they live by their own rules (Predators.tsx), never as visitors. */
export const PREDATOR_FILES = new Set(['wolf', 'bear', 'boar'])
/** Big grazers that only roam the deep forest (Wildlife.tsx). They never come to stand by the campfire. */
export const ROAMER_FILES = new Set(['deer', 'elk', 'moose'])
/** How close (from your eyes) any part of an animal may come to you. */
const PLAYER_CLEAR = 0.5
/** Where its body centre stands when it's face to face with you (nose ~half a metre away). */
const standOff = (s: { halfLen: number }) => s.halfLen + PLAYER_CLEAR + 0.08
const reachOf = (s: { halfLen: number }) => s.halfLen + 1.9        // close enough for the F / G prompt
const petReachOf = (s: { halfLen: number }) => s.halfLen + 1.25    // close enough to touch

// ── Clip picking ─────────────────────────────────────────────────────────────
// Patterns in order of preference. The plain clip ("Walk") beats its turning
// variants ("WalkL"), and transitions, hits and death poses are never used.
const CLIP_PREFS = {
  walk: [/(^|[|_ ])walk$/i, /walk_?slow(_f)?$/i, /walk/i, /trot$/i, /trot/i, /move|forward/i],
  run:  [/(^|[|_ ])run$/i, /(^|[|_ ])trot$/i, /sprint$/i, /run|gallop|sprint/i, /hop|jump/i],
  idle: [/stand_?breath/i, /idle/i, /breath/i, /stand/i, /look|alert|survey/i],
  // (Not "WalkGrazing": a walking clip would tread on the spot while it eats)
  eat:  [/stand_?eat/i, /^(?!.*walk).*graz/i, /^(?!.*walk).*(eat|feed|drink|sniff)/i],
  fly:  [/fly|flap|glide|soar/i],
}
type ClipKey = keyof typeof CLIP_PREFS | 'lieDown' | 'lying' | 'getUp' | 'howl'
/** Never used: transitions, getting hit, dying, death poses, fighting (the bear has all of these). */
const BAD_CLIP = /^trans|death|dead|die|hit_|pose|^take ?0|attack|angry|canon|cannon|_wolf$/i
const SIDE_VARIANT = /[a-z](L|R)$/        // case-sensitive: "WalkL", "RunR"

export { stripRootMotion } from './animalMotion'
export function pickClips(clips: THREE.AnimationClip[]) {
  for (const c of clips) stripRootMotion(c)
  const usable = clips.filter((c) => !BAD_CLIP.test(c.name.split('|').pop()!))
  const find = (k: keyof typeof CLIP_PREFS) => {
    for (const re of CLIP_PREFS[k]) {
      const hit = usable.find((c) => re.test(c.name) && !SIDE_VARIANT.test(c.name)) ?? usable.find((c) => re.test(c.name))
      if (hit) return hit
    }
    return null
  }
  const walk = find('walk'), run = find('run'), idle = find('idle'), eat = find('eat')
  // Lying down (the elk has these): stand → lie, a lying loop, and lie → stand
  const named = (re: RegExp) => clips.find((c) => re.test(c.name)) ?? null
  const lieDown = named(/trans_stand_to_lying/i), lying = named(/lying_breathing|lying_idle/i), getUp = named(/trans_lying_to_stand/i)
  const canLie = !!(lieDown && lying && getUp)
  return {
    // Missing clips stay missing. A clip like the fox's "Waking Up" is never
    // used as a standing pose: with no idle clip the model's rest pose is used,
    // and the legs are moved by the procedural gait.
    clips: {
      walk: walk ?? run,
      run:  run ?? walk,
      idle: idle ?? eat,
      eat:  eat ?? idle,
      fly:  find('fly') ?? clips[0] ?? null,
      lieDown: canLie ? lieDown : null,
      lying:   canLie ? lying : null,
      getUp:   canLie ? getUp : null,
      howl:    named(/howl/i),
    },
    hasWalkClip: !!(walk || run),
  }
}

// ── Loader plugin: the older spec-gloss material format ──────────────────────
// Many Sketchfab models still use KHR_materials_pbrSpecularGlossiness, which
// three.js dropped. Without this they load untextured. Diffuse becomes the
// colour map; fur and feathers are kept matte.
class SpecGlossPlugin implements GLTFLoaderPlugin {
  name = 'KHR_materials_pbrSpecularGlossiness'
  constructor(private parser: GLTFParser) {}
  extendMaterialParams(materialIndex: number, params: { [key: string]: unknown }) {
    const def = this.parser.json.materials?.[materialIndex]
    const ext = def?.extensions?.[this.name]
    if (!ext) return Promise.resolve()
    const f: number[] = ext.diffuseFactor ?? [1, 1, 1, 1]
    params.color = new THREE.Color().setRGB(f[0], f[1], f[2], THREE.LinearSRGBColorSpace)
    params.opacity = f[3]
    params.metalness = 0
    params.roughness = THREE.MathUtils.clamp(1 - (ext.glossinessFactor ?? 1), 0.55, 1)
    const pending: Promise<unknown>[] = []
    if (ext.diffuseTexture !== undefined) {
      // The loader takes the colour space as a 4th argument (missing from its typings)
      const assign = this.parser.assignTexture as unknown as (p: object, name: string, def: object, cs: string) => Promise<unknown>
      pending.push(assign.call(this.parser, params, 'map', ext.diffuseTexture, THREE.SRGBColorSpace))
    }
    return Promise.all(pending)
  }
}
export const extendLoader = (loader: GLTFLoader) => { loader.register((parser) => new SpecGlossPlugin(parser)) }

// ── Where animals can go ─────────────────────────────────────────────────────
// ── Cabin keep-out ──────────────────────────────────────────────────────────
// Animals never go into the cabin or onto its porch. The whole plot (walls,
// porch, chimney, woodpile) is one solid box to them: they walk round its
// corners, and anything they want that's inside it (you, when you're indoors)
// is swapped for the nearest spot outside, preferably by the porch step.
const KEEP = { x0: -8.0, x1: -2.45, z0: -0.6, z1: 5.9 }
const inKeep = (x: number, z: number, p: number) =>
  x > KEEP.x0 - p && x < KEEP.x1 + p && z > KEEP.z0 - p && z < KEEP.z1 + p

/** Does the segment a→b pass through the box grown by p? (slab test) */
function crossesKeep(ax: number, az: number, bx: number, bz: number, p: number) {
  let t0 = 0, t1 = 1
  const dx = bx - ax, dz = bz - az
  const slab = (o: number, d: number, lo: number, hi: number) => {
    if (Math.abs(d) < 1e-9) return o > lo && o < hi
    let a = (lo - o) / d, b = (hi - o) / d
    if (a > b) [a, b] = [b, a]
    t0 = Math.max(t0, a); t1 = Math.min(t1, b)
    return t0 < t1
  }
  return slab(ax, dx, KEEP.x0 - p, KEEP.x1 + p) && slab(az, dz, KEEP.z0 - p, KEEP.z1 + p)
}

/** Moves a point that's inside the (grown) box to just outside it. The porch side is favoured. */
function outOfKeep(v: { x: number; z: number }, p: number) {
  if (!inKeep(v.x, v.z, p)) return false
  const dFront = (KEEP.x1 + p - v.x) * 0.5          // open side, facing the fire
  const dBack = v.x - (KEEP.x0 - p)
  const dN = v.z - (KEEP.z0 - p), dS = KEEP.z1 + p - v.z
  const m = Math.min(dFront, dBack, dN, dS)
  if (m === dFront) { v.x = KEEP.x1 + p; v.z = THREE.MathUtils.clamp(v.z, KEEP.z0 + 0.6, KEEP.z1 - 0.6) }
  else if (m === dBack) v.x = KEEP.x0 - p
  else if (m === dN) v.z = KEEP.z0 - p
  else v.z = KEEP.z1 + p
  return true
}

/** Scratch lists for nearby colliders (no allocation per frame). */
const _nearSpot: Collider[] = [], _nearBody: Collider[] = [], _nearSteer: Collider[] = []
const _tgt = { x: 0, z: 0 }

/** `margin`: clearance from trunks and rocks (bigger for long-bodied animals). */
function freeSpot(x: number, z: number, margin = 0.5) {
  if (inCabinPlot(x, z, 1)) return false
  if (Math.hypot(x - CAMPFIRE_XZ.x, z - CAMPFIRE_XZ.z) < 1.8) return false
  if (Math.hypot(x - MYSTIC_TREE_XZ.x, z - MYSTIC_TREE_XZ.z) < 3) return false
  for (const c of collidersNear(x, z, _nearSpot)) if (Math.hypot(x - c.x, z - c.z) < c.r + margin) return false
  return true
}
function randomSpot(rng: () => number, cx: number, cz: number, rMin: number, rMax: number, out = new THREE.Vector3(), margin = 0.5) {
  for (let k = 0; k < 30; k++) {
    const a = rng() * Math.PI * 2
    const r = rMin + rng() * (rMax - rMin)
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r
    if (freeSpot(x, z, margin)) return out.set(x, 0, z)
  }
  return out.set(cx + rMax, 0, cz)
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

// ── Where each kind lives ────────────────────────────────────────────────────
// Animals live all over the forest, not round the campfire. Each kind has its
// own haunt (distance from the clearing), its own roaming range around its
// home, and how often it sets off to explore somewhere new.
interface Haunt { rMin: number; rMax: number; roam: number; explore: number }
const HAUNT: Record<string, Haunt> = {
  deer:     { rMin: 22, rMax: 82, roam: 15, explore: 0.2 },
  doe:      { rMin: 18, rMax: 80, roam: 12, explore: 0.16 },
  elk:      { rMin: 30, rMax: 86, roam: 18, explore: 0.22 },
  moose:    { rMin: 36, rMax: 88, roam: 16, explore: 0.12 },
  rabbit:   { rMin: 9,  rMax: 62, roam: 6,  explore: 0.08 },
  fox:      { rMin: 14, rMax: 76, roam: 13, explore: 0.28 },
  pheasant: { rMin: 11, rMax: 56, roam: 7,  explore: 0.1 },
}
const hauntOf = (file: string): Haunt => HAUNT[file] ?? { rMin: 15, rMax: 70, roam: 10, explore: 0.15 }
/** Every visitor's home, so no two of a kind settle in the same spot. */
const HOMES = new Map<string, { file: string; x: number; z: number }>()
/** Animals keep clear of the campfire unless they're passing through, or listening to you. */
const FIRE_CLEAR = 7

/** A home somewhere in the forest: in its kind's haunt, apart from others of its kind. */
function pickHome(rng: () => number, file: string, id: string, margin: number, out: THREE.Vector3) {
  const h = hauntOf(file)
  let best = -Infinity
  out.set(WORLD_CENTER.x + h.rMax, 0, WORLD_CENTER.z)
  for (let k = 0; k < 28; k++) {
    const a = rng() * Math.PI * 2
    const r = h.rMin + Math.sqrt(rng()) * (h.rMax - h.rMin)
    const x = WORLD_CENTER.x + Math.cos(a) * r, z = WORLD_CENTER.z + Math.sin(a) * r
    if (Math.hypot(x - CAMPFIRE_XZ.x, z - CAMPFIRE_XZ.z) < FIRE_CLEAR + 3) continue
    if (!freeSpot(x, z, margin)) continue
    let score = rng() * 6
    for (const [oid, o] of HOMES) {
      if (oid === id) continue
      const d = Math.hypot(x - o.x, z - o.z)
      score -= o.file === file ? Math.max(0, 34 - d) * 0.7 : Math.max(0, 12 - d) * 0.3
    }
    if (score > best) { best = score; out.set(x, 0, z) }
  }
  HOMES.set(id, { file, x: out.x, z: out.z })
  return out
}

/** Somewhere to wander to near its home: never right by the fire, never outside the old forest. */
function roamSpot(rng: () => number, home: THREE.Vector3, range: number, out: THREE.Vector3, margin: number) {
  for (let k = 0; k < 12; k++) {
    randomSpot(rng, home.x, home.z, range * 0.25, range, out, margin)
    if (Math.hypot(out.x - CAMPFIRE_XZ.x, out.z - CAMPFIRE_XZ.z) < FIRE_CLEAR) continue
    if (Math.hypot(out.x - WORLD_CENTER.x, out.z - WORLD_CENTER.z) > 90) continue
    return out
  }
  return out.copy(home)
}

// ── Hearts that float up when an animal is happy ─────────────────────────────
interface Heart { pos: THREE.Vector3; vel: THREE.Vector3; life: number; max: number; size: number }
const hearts: Heart[] = []
function emitHearts(x: number, y: number, z: number, n: number) {
  for (let i = 0; i < n; i++) {
    if (hearts.length > 40) hearts.shift()
    hearts.push({
      pos: new THREE.Vector3(x + (Math.random() - 0.5) * 0.25, y, z + (Math.random() - 0.5) * 0.25),
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.25, 0.45 + Math.random() * 0.35, (Math.random() - 0.5) * 0.25),
      life: 0, max: 1.6 + Math.random() * 0.8, size: 0.08 + Math.random() * 0.06,
    })
  }
}

function heartTexture() {
  const S = 128
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')!
  const path = new Path2D()
  path.moveTo(64, 108)
  path.bezierCurveTo(10, 72, 8, 30, 38, 24)
  path.bezierCurveTo(54, 21, 62, 34, 64, 42)
  path.bezierCurveTo(66, 34, 74, 21, 90, 24)
  path.bezierCurveTo(120, 30, 118, 72, 64, 108)
  g.shadowColor = 'rgba(255,80,110,0.9)'
  g.shadowBlur = 16
  const grd = g.createLinearGradient(0, 20, 0, 110)
  grd.addColorStop(0, '#ff8fa8'); grd.addColorStop(1, '#e8304f')
  g.fillStyle = grd
  g.fill(path)
  g.shadowBlur = 0
  g.fillStyle = 'rgba(255,255,255,0.55)'
  g.beginPath(); g.ellipse(44, 42, 9, 6, -0.6, 0, 7); g.fill()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function Hearts() {
  const POOL = 40
  const group = useRef<THREE.Group>(null)
  const mats = useMemo(() => {
    const map = heartTexture()
    return Array.from({ length: POOL }, () => {
      const m = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false })
      m.userData.rfNoLift = true
      return m
    })
  }, [])
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const g = group.current
    if (!g) return
    for (let i = hearts.length - 1; i >= 0; i--) {
      const h = hearts[i]
      h.life += dt
      h.pos.addScaledVector(h.vel, dt)
      h.vel.x += Math.sin(h.life * 4 + i) * 0.02
      if (h.life > h.max) hearts.splice(i, 1)
    }
    g.children.forEach((s, i) => {
      const h = hearts[i]
      s.visible = !!h
      if (!h) return
      s.position.copy(h.pos)
      const k = h.life / h.max
      const pop = Math.min(1, h.life * 6)
      s.scale.setScalar(h.size * pop * (1 + k * 0.3))
      ;(mats[i] as THREE.SpriteMaterial).opacity = (1 - k) * (1 - k)
    })
  })
  return (
    <group ref={group}>
      {mats.map((m, i) => <sprite key={i} material={m} visible={false} />)}
    </group>
  )
}

// ── Animal state (one per animal, shared with the interaction controller) ─────
type Mode = 'idle' | 'graze' | 'walk' | 'flee' | 'listen' | 'prance' | 'approach' | 'eat' | 'petted' | 'leave' | 'alert' | 'panic'
type Anim = Intent
/** age counts the animal's own (frame) time, so slow frames can't make it give up early */
interface Task { kind: 'feed' | 'pet'; age: number; spot?: THREE.Vector3; placed?: boolean }
interface AnimalState {
  id: string
  cfg: SpeciesCfg
  idx: number
  rng: () => number
  home: THREE.Vector3
  pos: THREE.Vector3
  target: THREE.Vector3
  yaw: number
  mode: Mode
  wait: number
  trust: number
  task: Task | null
  happyUntil: number
  followUntil: number
  corner: number                   // cabin corner it's walking round (-1: none)
  giftAt: number                   // when it may next bring you something
  warned: boolean                  // has warned you about the Challava this visit
  scaredUntil: number              // stays away from the gathering until then
  gone: boolean                    // has walked off; waiting to be removed
  away: number                     // owl: how far it has spiralled off when leaving
  gatherAt: THREE.Vector3 | null   // where the player was when it came to listen
  slotA: number                    // its place in the listening circle
  hop: number                      // current hop height
  heartT: number
  visible: boolean
  // ── Awareness ──
  body: number                     // body radius for spacing (m)
  halfLen: number                  // half its body length, nose to tail (m)
  halfW: number                    // half its body width (m)
  calm: number                     // 0 jumpy … 1 used to you (grows while you're near and gentle)
  alertT: number                   // seconds spent watching a threat
  alertMax: number
  resume: Mode                     // what to go back to after being alert
  threat: THREE.Vector3            // what it ran from / is watching
  watchPlayer: boolean             // alert at you (true) or at `threat` (false)
  lookT: THREE.Vector3             // head target this frame
  glance: THREE.Vector3 | null     // something it's glancing at while idle
  glanceT: number
  look: LookState
  curious: boolean                 // walking over to say hello
  lie: 0 | 1 | 2 | 3               // 0 standing, 1 lying down, 2 lying, 3 getting up
  listenT: number                  // seconds settled at the fire this song
  howlT: number                    // seconds left of a howl
  slotPos: THREE.Vector3           // its place in the circle round the fire
  prev: THREE.Vector3              // last frame's position (for the gait)
  vis: THREE.Vector3               // drawn position (smoothed)
  visYaw: number                   // drawn facing (smoothed)
  visInit: boolean
  visY: number
  visP: number
  avX: number; avZ: number         // smoothed avoidance steering
  avSide: number                   // which way it's going round the obstacle ahead
  immobile: boolean                // model can't stand (lying-only file): rests in place
  // ── Motion ──
  v: number                        // speed it's moving at (accelerates and slows like an animal)
  steered: boolean                 // moved under its own power this frame
  spd: number                      // measured ground speed (for the legs)
  turn: number                     // measured turning rate (for the legs)
  prevYaw: number
  stealth: boolean                 // creeping up carefully
  sit: 0 | 1 | 2 | 3               // 0 standing, 1 sitting down, 2 sitting, 3 standing up
  rear: 0 | 1 | 2 | 3              // the bear: 0 down, 1 rising onto its hind legs, 2 up, 3 coming down
  rearT: number
  jumpT: number                    // a playful jump, playing
  lodT: number                     // far away: its clips update less often
  // ── Getting unstuck ──
  bestD: number                    // closest it has come to its current target
  stuckT: number                   // seconds without getting any closer
  stuck: boolean                   // gave up on its target (blocked)
  lastTx: number; lastTz: number   // the target it was making progress toward
  jinkT: number                    // panicking: seconds until it swerves
}
const REG = new Map<string, AnimalState>()
// Dev-only handle for automated checks (removed from production builds)
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfAnimals = REG

/** Food on the ground for small animals (set down with F). */
const groundFood = { kind: 'carrot' as Food, pos: new THREE.Vector3(), visible: false }

// Tempo clock — animals nod and hop at the song's tempo
const beat = { phase: 0 }
const music = { playing: false, energy: 0.3, bpm: 90, birdFlying: false }
const FLYING = new Set(['flying_to_hand', 'flying_to_tree', 'song_descending'])
let playerSpeed = 0
/** Player's walking velocity (m/s), smoothed. Used to tell "walking toward me" from "passing by". */
const playerVel = new THREE.Vector3()

function say(text: string, spoken?: string) { useSongTrees.getState().showToast(text, spoken) }
const aOrAn = (word: string) => (/^[aeiou]/i.test(word) ? 'An' : 'A')

// ── One animal ───────────────────────────────────────────────────────────────
interface AnimalProps {
  cfg: SpeciesCfg
  url: string
  index: number
  leaveAt: number            // performance.now() time to head back into the forest
  rare?: Rare                // a rare visitor from your listening streak (tinted, glowing)
  onGone: () => void         // called once it has walked off into the trees
}

const _lat = new THREE.Vector3()

function Animal({ cfg, url, index, leaveAt, onGone, rare }: AnimalProps) {
  const { scene, animations } = useGLTF(url, false, false, extendLoader)
  const root = useRef<THREE.Group>(null)
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const scene3 = useThree((s) => s.scene)

  const rig = useMemo(() => {
    const model = cloneSkinned(scene) as THREE.Object3D
    const { head, neck } = headBones(model)
    model.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true
      m.receiveShadow = true
      m.frustumCulled = false        // skinned bounds are often wrong
      // A rare visitor gets its own coat: pale, silver or gold, with a soft glow
      if (rare) {
        const own = (x: THREE.Material) => {
          const c = x.clone() as THREE.MeshStandardMaterial
          if (c.color) c.color.lerp(new THREE.Color(rare.tint), 0.72)
          if (c.emissive) { c.emissive.set(rare.glow); c.emissiveIntensity = 0.32; if (c.map) c.emissiveMap = c.map }
          return c
        }
        m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material)
      }
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      for (const mat of mats) mat.userData.rfNoLift = true
    })
    const obj = new THREE.Group()
    obj.add(model)
    // Real size, feet on the ground, head along +Z (measured once per species)
    const hb = (head ?? neck) as THREE.Bone | null
    const fit = fitModel(`${url}|${cfg.size}|${cfg.sizeBy}`, model, obj, animations, cfg.size, cfg.sizeBy, hb)
    const mixer = new THREE.AnimationMixer(model)
    const motion = new Motion(mixer, animations, cfg.file, fit.heightM, { walk: cfg.walk, run: cfg.run }, fit.freeze)
    const hasWalkClip = motion.canWalk
    // A model with no walk clip that can only lie down rests in place
    const lyingOnly = !hasWalkClip && !!cfg.restsWithoutWalk
    // Legs: real walk clips if the model has them, otherwise a procedural gait
    const gait = new Gait(findLegs(model), cfg.height * 0.75)
    const immobile = lyingOnly || (!hasWalkClip && !gait.usable && cfg.behaviour !== 'flyer')
    const useGait = !hasWalkClip && !immobile && gait.usable && cfg.behaviour !== 'flyer'
    return {
      obj, mixer, motion, gait, useGait, immobile,
      head: hb, neck: (head ? neck : null) as THREE.Bone | null,
      canWalk: hasWalkClip || useGait,
      canLie: motion.canLie,
      layer: new PoseLayer(),
      life: findLifeBones(model),
    }
  }, [scene, animations, url, cfg.file, cfg.size, cfg.sizeBy, cfg.height, cfg.behaviour, cfg.walk, cfg.run, rare])
  const { obj, mixer, motion, gait, useGait, immobile, head, neck, canWalk, canLie, layer, life } = rig

  // Its name and story (deer-0 is always Willow, and so on)
  const friend = useMemo(() => friendOf(`${cfg.file}-${index}`, cfg.file), [cfg.file, index])
  const who = friend.name.startsWith('the ') ? friend.name[0].toUpperCase() + friend.name.slice(1) : `${friend.name} the ${cfg.label}`

  const st = useMemo<AnimalState>(() => {
    const id = `${cfg.file}-${index}`
    // Nose-to-tail length, so trunks keep clear of its head and rump, not just its middle
    const bodyLen = cfg.sizeBy === 'length' ? cfg.size : cfg.size * 1.02
    // A different path in every visit
    const rng = seededRNG((Math.random() * 2 ** 31) | 0)
    // Lives somewhere out in the forest, in its own kind's haunt, apart from
    // others of its kind. (A model that can only lie down rests at its home.)
    const home = pickHome(rng, cfg.file, id, 0.5 + bodyLen * 0.45, new THREE.Vector3())
    // Appears among the trees out of your sight: past its home if that's near you
    const start = home.clone()
    if (!immobile) {
      const dx = home.x - playerPos.x, dz = home.z - playerPos.z
      const d = Math.hypot(dx, dz) || 1
      if (d < 30) randomSpot(rng, playerPos.x + (dx / d) * 32, playerPos.z + (dz / d) * 32, 0, 4, start)
      else randomSpot(rng, home.x, home.z, 2, 8, start)
    }
    const yaw = immobile ? rng() * Math.PI * 2 : Math.atan2(home.x - start.x, home.z - start.z)
    return {
      id, cfg, idx: index, rng, home, immobile,
      pos: start, target: home.clone(), yaw,
      mode: immobile ? 'idle' : 'walk', wait: 1 + rng() * 4, trust: loadTrust(id),
      task: null, happyUntil: 0, followUntil: 0, corner: -1, giftAt: 40 + rng() * 60, warned: false, scaredUntil: 0, gatherAt: null,
      slotA: rng() * Math.PI * 2, hop: 0, heartT: 0, visible: true, gone: false, away: 0,
      body: cfg.height * 0.25 + 0.12, halfLen: bodyLen * 0.42, halfW: Math.max(0.08, bodyLen * 0.14), calm: 0, alertT: 0, alertMax: 4, resume: 'idle',
      threat: new THREE.Vector3(), watchPlayer: true, lookT: new THREE.Vector3(),
      glance: null, glanceT: 2 + rng() * 3, look: { yaw: 0, pitch: 0 },
      curious: false, lie: 0, listenT: 0, howlT: 0, slotPos: new THREE.Vector3(), prev: start.clone(),
      vis: start.clone(), visYaw: yaw, visInit: false, visY: NaN, visP: 0, avX: 0, avZ: 0, avSide: 1,
      v: 0, steered: false, spd: 0, turn: 0, prevYaw: yaw, stealth: false, sit: 0, rear: 0, rearT: 0, jumpT: 0, lodT: 0,
      bestD: Infinity, stuckT: 0, stuck: false, lastTx: NaN, lastTz: NaN, jinkT: 0,
    }
  }, [cfg, index, immobile])

  useEffect(() => {
    REG.set(st.id, st)
    if (import.meta.env.DEV) {
      (st as unknown as Record<string, unknown>).dbg = {
        motion, mixer, obj, gait: useGait ? gait : null,
        legs: gait.legs.map((l) => l.bones.map((b) => b?.name ?? '-').join('/')),
      }
    }
    return () => { REG.delete(st.id); HOMES.delete(st.id); animalBodies.delete(st.id); mixer.stopAllAction() }
  }, [st, mixer, gait, useGait, motion])

  // Compile its shaders and upload its textures in the background before it appears
  const warm = useRef(false)
  useEffect(() => {
    let live = true
    warmObject(gl, obj, camera, scene3).then(() => { if (live) warm.current = true })
    return () => { live = false }
  }, [gl, obj, camera, scene3])

  const tmp = useMemo(() => new THREE.Vector3(), [])

  /**
   * Keep the whole body (a capsule from nose to tail) out of trunks, rocks and
   * the cabin walls, not just its centre point.
   */
  const resolveBody = () => {
    const fx = Math.sin(st.yaw), fz = Math.cos(st.yaw)
    const reach = st.halfLen + st.halfW
    collidersNear(st.pos.x, st.pos.z, _nearBody)
    for (let pass = 0; pass < 2; pass++) {
      for (const c of _nearBody) {
        const vx = c.x - st.pos.x, vz = c.z - st.pos.z
        const lim = reach + c.r
        if (vx > lim || vx < -lim || vz > lim || vz < -lim) continue
        // Closest point on its spine to the obstacle
        const s = THREE.MathUtils.clamp(vx * fx + vz * fz, -st.halfLen, st.halfLen)
        const dx = st.pos.x + fx * s - c.x, dz = st.pos.z + fz * s - c.z
        const min = c.r + st.halfW
        const d2 = dx * dx + dz * dz
        if (d2 >= min * min) continue
        const d = Math.sqrt(d2)
        if (d > 1e-4) { st.pos.x += (dx / d) * (min - d); st.pos.z += (dz / d) * (min - d) }
        else { st.pos.x += -fz * min; st.pos.z += fx * min }     // dead centre: step sideways
      }
    }
    // …never any part of it in the cabin or on the porch (nose, middle, rump)…
    for (const s of [st.halfLen, 0, -st.halfLen]) {
      _tgt.x = st.pos.x + fx * s; _tgt.z = st.pos.z + fz * s
      const ox = _tgt.x, oz = _tgt.z
      if (!inKeep(ox, oz, st.halfW)) continue
      // shortest way out, along one axis
      const pen = [ox - (KEEP.x0 - st.halfW), KEEP.x1 + st.halfW - ox, oz - (KEEP.z0 - st.halfW), KEEP.z1 + st.halfW - oz]
      const m = Math.min(...pen)
      if (m === pen[0]) st.pos.x -= m
      else if (m === pen[1]) st.pos.x += m
      else if (m === pen[2]) st.pos.z -= m
      else st.pos.z += m
    }
    // …and no part of it inside you: nose, body and rump all keep clear
    const vx = playerPos.x - st.pos.x, vz = playerPos.z - st.pos.z
    const s = THREE.MathUtils.clamp(vx * fx + vz * fz, -st.halfLen, st.halfLen)
    const dx = st.pos.x + fx * s - playerPos.x, dz = st.pos.z + fz * s - playerPos.z
    const min = st.halfW + PLAYER_CLEAR
    const d2 = dx * dx + dz * dz
    if (d2 < min * min) {
      const d = Math.sqrt(d2)
      if (d > 1e-4) { st.pos.x += (dx / d) * (min - d); st.pos.z += (dz / d) * (min - d) }
      else { st.pos.x -= fx * min; st.pos.z -= fz * min }
    }
  }

  /**
   * Walk/run toward a point, looking ahead and curving around trunks, rocks,
   * the cabin and other animals instead of bumping into them. Returns the distance left.
   */
  const steer = (tx: number, tz: number, speed: number, turn: number, dt: number) => {
    // Never aim inside the cabin: wait just outside it instead
    _tgt.x = tx; _tgt.z = tz
    outOfKeep(_tgt, st.halfLen + 0.45)
    tx = _tgt.x; tz = _tgt.z
    const dist = Math.hypot(tx - st.pos.x, tz - st.pos.z)
    if (dist < 1e-3) return 0
    if (immobile) return dist          // can't stand up: never slides
    // ── Making progress? A new target starts the count again; no closer for a
    // few seconds (a trunk, you, another animal in the way) and it gives up.
    if (!(Math.abs(tx - st.lastTx) < 0.6 && Math.abs(tz - st.lastTz) < 0.6)) {
      st.lastTx = tx; st.lastTz = tz; st.bestD = dist; st.stuckT = 0
    } else if (dist < st.bestD - 0.3) { st.bestD = dist; st.stuckT = 0 }
    else if ((st.stuckT += dt) > 3.5) { st.stuck = true; st.stuckT = 0; st.bestD = dist }
    if (!canWalk) speed *= 0.55
    // Its legs set the limit (one-gait models can't gallop), except the little hoppers
    if (cfg.behaviour !== 'hopper' && motion.topSpeed > 0) speed = Math.min(speed, motion.topSpeed)
    // Builds up speed, and slows down before it arrives
    const ACC = speed > motion.pace('walk') * 1.6 ? 9 : 2.6, DEC = 4.5
    const arrive = Math.sqrt(2 * DEC * Math.max(0, dist - 0.12))
    const wantV = Math.min(speed, arrive + 0.15)
    st.v += Math.max(-DEC * dt, Math.min(ACC * dt, wantV - st.v))
    st.steered = true
    speed = Math.max(0, st.v)
    // Cabin in the way: head for the best corner of it first
    let wx = tx, wz = tz
    const pad = st.halfW + 0.3
    if (crossesKeep(st.pos.x, st.pos.z, tx, tz, pad)) {
      const cp = pad + st.halfLen * 0.6 + 0.3
      const corners = [[KEEP.x0 - cp, KEEP.z0 - cp], [KEEP.x1 + cp, KEEP.z0 - cp], [KEEP.x1 + cp, KEEP.z1 + cp], [KEEP.x0 - cp, KEEP.z1 + cp]]
      let best = -1, bestCost = Infinity, prevCost = Infinity
      corners.forEach(([cx, cz], i) => {
        if (crossesKeep(st.pos.x, st.pos.z, cx, cz, pad - 0.05)) return
        const cost = Math.hypot(cx - st.pos.x, cz - st.pos.z) + Math.hypot(tx - cx, tz - cz)
        if (cost < bestCost) { bestCost = cost; best = i }
        if (i === st.corner) prevCost = cost
      })
      // Keep the corner it already chose unless another is clearly shorter (no dithering)
      if (st.corner >= 0 && prevCost < bestCost + 1.5) best = st.corner
      if (best >= 0) { st.corner = best; wx = corners[best][0]; wz = corners[best][1] }
    } else st.corner = -1
    const dx = wx - st.pos.x, dz = wz - st.pos.z
    const wd = Math.max(1e-3, Math.hypot(dx, dz))
    const ax = dx / wd, az = dz / wd
    // ── Look ahead (from its nose) and curve around what's in the way ──
    const look = Math.min(dist + 0.4, 1.8 + speed * 0.45) + st.halfLen
    let sx = 0, sz = 0
    const avoid = (cx: number, cz: number, r: number) => {
      const vx = cx - st.pos.x, vz = cz - st.pos.z
      if (Math.abs(vx) > look + r || Math.abs(vz) > look + r) return
      const along = vx * ax + vz * az
      if (along <= 0 || along > look + r) return
      const lat = -vx * az + vz * ax            // which side of the path it's on
      const clear = r + st.halfW + 0.35
      if (Math.abs(lat) >= clear) return
      const w = ((clear - Math.abs(lat)) / clear) * (1 - Math.min(1, along / (look + r))) * 2.4
      // Nearly head-on: keep going round the same side (no left-right dithering)
      if (Math.abs(lat) > 0.15) st.avSide = Math.sign(lat)
      const side = st.avSide
      // push toward the other side of the path
      sx -= side * -az * w
      sz -= side * ax * w
    }
    for (const c of collidersNear(st.pos.x, st.pos.z, _nearSteer)) avoid(c.x, c.z, c.r)
    for (const o of REG.values()) if (o !== st && o.visible && o.cfg.behaviour !== 'flyer') avoid(o.pos.x, o.pos.z, o.body)

    // Smooth the swerve so the heading doesn't twitch as obstacles come into view
    const ks = 1 - Math.exp(-6 * dt)
    st.avX += (sx - st.avX) * ks
    st.avZ += (sz - st.avZ) * ks
    const dy = wrap(Math.atan2(ax + st.avX, az + st.avZ) - st.yaw)
    // A big change of direction is made almost on the spot (a quick pivot,
    // then off in a straight line), not as a wide skidding curve
    const facing = Math.max(0, Math.cos(dy))
    const f = facing * facing
    st.yaw += dy * (1 - Math.exp(-(turn + (1 - f) * 7) * dt))
    st.v = Math.min(st.v, Math.max(0.15, speed * (0.15 + 0.85 * f)))
    const step = Math.min(dist, Math.max(0, st.v) * dt * Math.max(0.06, f))
    st.pos.x += Math.sin(st.yaw) * step
    st.pos.z += Math.cos(st.yaw) * step

    // ── Hard limits: never inside a trunk, the cabin, another animal or you ──
    const pushOut = (cx: number, cz: number, min: number) => {
      const ox = st.pos.x - cx, oz = st.pos.z - cz
      const d2 = ox * ox + oz * oz
      if (d2 < min * min && d2 > 1e-6) {
        const d = Math.sqrt(d2)
        st.pos.x += (ox / d) * (min - d); st.pos.z += (oz / d) * (min - d)
      }
    }
    resolveBody()
    for (const o of REG.values()) if (o !== st && o.visible && o.cfg.behaviour !== 'flyer') pushOut(o.pos.x, o.pos.z, st.body + o.body)
    return dist
  }
  const face = (tx: number, tz: number, rate: number, dt: number) => {
    if (immobile) return               // lying down: only the head turns
    st.yaw += wrap(Math.atan2(tx - st.pos.x, tz - st.pos.z) - st.yaw) * (1 - Math.exp(-rate * dt))
  }
  const addTrust = (v: number) => {
    const before = st.trust
    st.trust = Math.min(TRUST_MAX, st.trust + v)
    saveTrust(st.id, st.trust)
    return Math.floor(before) < Math.floor(st.trust) ? Math.floor(st.trust) : 0
  }
  /** Something is coming: bolt away from the clearing and from you, out into the deep woods. */
  const startPanic = () => {
    st.mode = 'panic'; st.lie = 0; st.sit = 0; st.gatherAt = null; st.followUntil = 0; st.curious = false
    let ax = st.pos.x - WORLD_CENTER.x, az = st.pos.z - WORLD_CENTER.z
    const al = Math.hypot(ax, az) || 1; ax /= al; az /= al
    let px = st.pos.x - playerPos.x, pz = st.pos.z - playerPos.z
    const pl = Math.hypot(px, pz) || 1; px /= pl; pz /= pl
    const a = Math.atan2(ax * 0.7 + px * 0.5 + (st.rng() - 0.5) * 0.7, az * 0.7 + pz * 0.5 + (st.rng() - 0.5) * 0.7)
    const run = 45 + st.rng() * 15
    st.target.set(st.pos.x + Math.sin(a) * run, 0, st.pos.z + Math.cos(a) * run)
    st.jinkT = 0.3 + st.rng() * 0.6        // a startled first swerve
  }
  /** Run from a threat: pick the clearest escape route, away from it and toward the trees. */
  const flee = (fx: number, fz: number, t: number) => {
    // Lying-only model: it can't run, so it stays put and watches warily
    if (immobile) {
      st.mode = 'alert'; st.alertT = 0; st.alertMax = 4; st.resume = 'idle'
      st.threat.set(fx, 0, fz)
      return
    }
    let ax = st.pos.x - fx, az = st.pos.z - fz
    const al = Math.hypot(ax, az) || 1; ax /= al; az /= al
    let ox = st.pos.x - WORLD_CENTER.x, oz = st.pos.z - WORLD_CENTER.z
    const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol
    let best = -Infinity
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + st.rng() * 0.3
      const dx = Math.sin(a), dz = Math.cos(a)
      const run = 10 + st.rng() * 5
      const tx = st.pos.x + dx * run, tz = st.pos.z + dz * run
      let score = (dx * ax + dz * az) * 3 + (dx * ox + dz * oz) * 0.8
      if (!freeSpot(tx, tz)) score -= 4
      if (!freeSpot(st.pos.x + dx * 2.5, st.pos.z + dz * 2.5)) score -= 2.5
      if (score > best) { best = score; st.target.set(tx, 0, tz) }
    }
    st.threat.set(fx, 0, fz)
    st.mode = 'flee'
    st.lie = 0
    // Keeps its distance for a while, then comes back to listen
    st.scaredUntil = t + 20 + st.rng() * 10
    st.followUntil = 0
    st.gatherAt = null
  }

  useFrame((state, rawDt) => {
    const g = root.current
    if (!g) return
    const dt = Math.min(rawDt, 0.05)
    const t = state.clock.elapsedTime
    const night = daylight.fireflies
    const { playing, energy } = music

    // Time-of-day visibility
    const out = cfg.night ? night > 0.5 : cfg.day ? night < 0.5 : true
    // Stays hidden until its shaders are ready (it starts far off among the trees anyway)
    g.visible = st.visible = out && warm.current
    // The forest senses the Challava coming (and while it's out): every animal
    // stops what it's doing and bolts for the deep woods
    const panic = (nightEv.omen > 0.2 || nightEv.active) && !st.task
    const leaving = (performance.now() > leaveAt || panic) && !st.task
    const goneNow = () => { if (!st.gone) { st.gone = true; onGone() } }
    if (!out) { if (leaving) goneNow(); return }

    const dPlayer = Math.hypot(st.pos.x - playerPos.x, st.pos.z - playerPos.z)
    // Far off when it starts: already gone into the deep forest
    if (panic && !immobile && dPlayer > 45) { goneNow(); return }
    if (dPlayer > 70) return      // too far to see — skip the work

    let anim: Anim = 'idle'
    let animSpeed = 1
    let nod = 0                    // head nod amount this frame
    let lookT: THREE.Vector3 | null = null
    const lookAtPlayer = () => (lookT = st.lookT.set(playerPos.x, 1.55, playerPos.z))
    const lookAtFire = () => (lookT = st.lookT.set(CAMPFIRE_XZ.x, 0.6, CAMPFIRE_XZ.z))
    st.hop += (0 - st.hop) * (1 - Math.exp(-10 * dt))
    st.steered = false
    st.stealth = false

    // ── Owl: glides in loops over the clearing; lower and closer with music ─
    if (cfg.behaviour === 'flyer') {
      st.slotA += dt * (0.22 + (playing ? energy * 0.25 : 0))
      // Time to go: spirals out and up over the trees
      if (leaving) st.away += dt * 4
      const R = (playing ? 9 + Math.sin(t * 0.3) * 2 : 16) + st.away
      const y = (playing ? 7 + Math.sin(t * 0.5) * 1.5 : 11) + st.away * 0.35
      if (st.away > 45) goneNow()
      const nx = CAMPFIRE_XZ.x + Math.cos(st.slotA) * R, nz = CAMPFIRE_XZ.z + Math.sin(st.slotA) * R
      st.yaw = Math.atan2(nx - st.pos.x, nz - st.pos.z)
      st.pos.set(nx, y, nz)
      // Dev-only: automated checks can hold it still
      const hold = import.meta.env.DEV ? (st as unknown as { hold?: { x: number; y: number; z: number; yaw: number } }).hold : undefined
      if (hold) { st.pos.set(hold.x, hold.y, hold.z); st.yaw = hold.yaw }
      g.position.copy(st.pos)
      g.rotation.set(0, st.yaw, -0.25)
      motion.update(dt, 'fly', 0, 0, 1 + (playing ? energy * 0.5 : 0))
      mixer.update(dt)
      return
    }

    const small = isSmall(cfg)
    const shy = st.trust < TRUST_FRIENDLY && t > st.happyUntil
    const task = st.task

    // ── Awareness ────────────────────────────────────────────────────────────
    // It gets used to you while you stay near and move gently, and slowly forgets.
    if (dPlayer < 10 && playerSpeed < 1.6) st.calm = Math.min(1, st.calm + dt * 0.03)
    else if (dPlayer > 18) st.calm = Math.max(0, st.calm - dt * 0.01)
    const fleeD = cfg.shyness * (playing ? 0.5 : 1) * (1 - st.calm * 0.4)
    const noticeD = cfg.shyness * (playing ? 1.1 : 1.9) * (1 - st.calm * 0.45)
    // Are you walking toward it (not just past it)?
    const toward = ((st.pos.x - playerPos.x) * playerVel.x + (st.pos.z - playerPos.z) * playerVel.z) / Math.max(dPlayer, 0.01)
    const approaching = playerSpeed > 0.6 && toward > playerSpeed * 0.45
    // Shy animals bolt if you run at them or get too close
    const byPlayer = shy && dPlayer < fleeD && (playerSpeed > 2.4 || dPlayer < fleeD * 0.45)
    // The bird swooping low past them startles every animal, friends included
    const dBird = Math.hypot(st.pos.x - birdWorldPos.x, st.pos.z - birdWorldPos.z)
    const byBird = music.birdFlying && birdWorldPos.y < 4.5 && dBird < 3.5 + cfg.height

    // ── Lying down (elk, calm songs): gets up before doing anything else ─────
    if (st.lie) {
      const rise = !!task || leaving || !playing || energy > 0.55 || byPlayer || byBird || (shy && approaching && dPlayer < noticeD)
      if (st.lie === 1) { anim = 'lieDown'; if (motion.finished('lieDown')) st.lie = rise ? 3 : 2 }
      else if (st.lie === 2) { anim = 'lying'; if (rise) st.lie = 3 }
      else { anim = 'getUp'; if (motion.finished('getUp')) { st.lie = 0; st.mode = 'idle'; st.wait = 0.4 } }
      if (dPlayer < 12) lookAtPlayer()
      nod = st.lie === 2 && playing ? 0.03 : 0
    }
    // ── Sitting (listening): stands up before doing anything else ───────────
    else if (st.sit) {
      const rise = !!task || leaving || !playing || energy > 0.7 || byPlayer || byBird || (shy && approaching && dPlayer < noticeD)
      if (st.sit === 1) { anim = 'sitDown'; if (motion.finished('sitDown')) st.sit = rise ? 3 : 2 }
      else if (st.sit === 2) { anim = 'sitting'; animSpeed = 0.8; if (rise) st.sit = 3 }
      else { anim = 'sitUp'; if (motion.finished('sitUp')) { st.sit = 0; st.mode = 'idle'; st.wait = 0.4 } }
      if (dPlayer < 12) lookAtPlayer()
      nod = st.sit === 2 && playing ? 0.04 : 0
    }
    // ── Rearing up on its hind legs for a better look (the bear) ────────────
    else if (st.rear) {
      if (st.rear === 1) { anim = 'rearUp'; if (motion.finished('rearUp')) st.rear = 2 }
      else if (st.rear === 2) { anim = 'rearing'; st.rearT -= dt; if (st.rearT <= 0 || byPlayer) st.rear = 3 }
      else { anim = 'rearDown'; if (motion.finished('rearDown')) st.rear = 0 }
      lookAtPlayer()
      face(playerPos.x, playerPos.z, 0.8, dt)
      if (byPlayer && st.rear === 0) flee(playerPos.x, playerPos.z, t)
    }
    // ── Feeding ──────────────────────────────────────────────────────────────
    else if (task?.kind === 'feed') {
      task.age += dt
      const age = task.age
      let sx: number, sz: number, fx: number, fz: number
      if (small) {
        // Food goes on the ground; the animal comes to nibble it
        if (!task.placed && age > 0.9) {
          task.placed = true
          groundFood.kind = cfg.food!
          groundFood.pos.copy(task.spot!)
          groundFood.visible = true
          handFood.left = 1
          useAnimals.getState().setHand('none')
        }
        fx = task.spot!.x; fz = task.spot!.z
        const ax = st.pos.x - fx, az = st.pos.z - fz
        const ad = Math.max(1e-3, Math.hypot(ax, az))
        sx = fx + (ax / ad) * cfg.height * 0.55
        sz = fz + (az / ad) * cfg.height * 0.55
        if (immobile) { sx = st.pos.x; sz = st.pos.z }     // eats where it lies
        lookT = st.lookT.set(fx, 0.05, fz)
      } else {
        // Comes up to your outstretched hand
        const ax = st.pos.x - playerPos.x, az = st.pos.z - playerPos.z
        const ad = Math.max(1e-3, Math.hypot(ax, az))
        // Stops with its nose at your hand, not inside you
        const reach = standOff(st)
        sx = playerPos.x + (ax / ad) * reach
        sz = playerPos.z + (az / ad) * reach
        fx = playerPos.x; fz = playerPos.z
        lookT = st.lookT.set(playerPos.x, 1.15, playerPos.z)     // at the food in your hand
      }
      if (st.mode !== 'eat') {
        const ready = !small || task.placed
        // Shy ones come slowly, stopping now and then to check on you
        const pause = shy && Math.sin(age * 1.7) > 0.6
        st.stealth = shy
        const left = ready && !pause ? steer(sx, sz, (shy ? motion.pace('slow') * 0.8 : motion.pace('walk')) || cfg.walk, 4, dt) : Math.hypot(sx - st.pos.x, sz - st.pos.z)
        if (ready && left < 0.15) { st.mode = 'eat'; st.wait = 4 }
        else {
          anim = ready && !pause ? 'walk' : 'idle'
          if (!ready || pause) { face(fx, fz, 2, dt); lookAtPlayer() }
        }
        // Gave up: you walked off, or it took too long
        if ((!small && Math.hypot(sx - playerPos.x, sz - playerPos.z) > 5) || age > 25) {
          st.task = null
          groundFood.visible = false
          useAnimals.getState().setHand('none')
          say(`${who} wandered off`)
        }
      }
      if (st.mode === 'eat') {
        face(fx, fz, 5, dt)
        anim = 'eat'
        st.wait -= dt
        handFood.left = Math.max(0, st.wait / 4)
        nod = 0.08 * Math.max(0, Math.sin(age * 9))     // chewing
        if (st.wait <= 0) {
          st.task = null
          groundFood.visible = false
          useAnimals.getState().setHand('none')
          handFood.left = 1
          st.mode = 'idle'; st.wait = 3
          st.happyUntil = t + 10
          st.calm = Math.min(1, st.calm + 0.5)
          // A treat you crafted by the fire counts double
          const treat = useCraft.getState().useTreat()
          const level = addTrust(treat ? 2 : 1)
          if (treat) emitHearts(st.pos.x, cfg.height * 1.05, st.pos.z, 8)
          // Fed: it follows you around for a while (longer once it's a close friend)
          st.followUntil = t + (st.trust >= TRUST_COMPANION ? 150 : 90)
          emitHearts(st.pos.x, cfg.height * 1.05, st.pos.z, 6)
          say(level === TRUST_FRIENDLY ? `${who} trusts you now and follows you. Press G to pet ${friend.name.startsWith('the ') ? 'it' : 'them'}`
            : level === TRUST_COMPANION ? `${who} has become your friend`
            : level > 0 ? `${who} trusts you more. A new chapter of their story is in your journal.`
            : `${who} enjoyed that and follows you for a while`)
        }
      }
    }
    // ── Petting ──────────────────────────────────────────────────────────────
    else if (task?.kind === 'pet') {
      task.age += dt
      const age = task.age
      st.mode = 'petted'
      face(playerPos.x, playerPos.z, 4, dt)
      anim = 'idle'; animSpeed = 0.55
      lookAtPlayer()
      nod = 0.12 * Math.sin(age * 2.2)          // leans into your hand
      st.heartT -= dt
      if (st.heartT <= 0) { st.heartT = 0.4; emitHearts(st.pos.x, cfg.height * 1.02, st.pos.z, 1) }
      // Too close to stroke comfortably: it eases back a step
      if (dPlayer < standOff(st) - 0.05 && !immobile) {
        const ax = (st.pos.x - playerPos.x) / Math.max(dPlayer, 1e-3), az = (st.pos.z - playerPos.z) / Math.max(dPlayer, 1e-3)
        const back = Math.min(standOff(st) - dPlayer, 0.6 * dt)
        st.pos.x += ax * back; st.pos.z += az * back
      }
      if (age > 3.2 || dPlayer > petReachOf(st) + 0.9) {
        st.task = null
        st.mode = 'idle'; st.wait = 4
        st.happyUntil = t + 12
        st.calm = Math.min(1, st.calm + 0.3)
        useAnimals.getState().setHand('none')
        const level = addTrust(0.5)
        st.followUntil = Math.max(st.followUntil, t + 45)
        if (level === TRUST_COMPANION) say(`${who} has become your friend`, 'A new friend trusts you now.')
        else if (level > 0) say(`You and ${who} are closer. A new chapter of ${friend.name.startsWith('the ') ? 'its' : 'their'} story is in your journal.`)
      }
    }
    // ── Free behaviour ───────────────────────────────────────────────────────
    else {
      if (panic && !immobile && st.mode !== 'panic') startPanic()
      if (st.mode !== 'flee' && st.mode !== 'panic' && (byPlayer || byBird)) {
        flee(byBird ? birdWorldPos.x : playerPos.x, byBird ? birdWorldPos.z : playerPos.z, t)
        st.watchPlayer = !byBird
      }
      // Notices you walking toward it: freezes and watches you before deciding
      else if (shy && st.mode !== 'flee' && st.mode !== 'leave' && st.mode !== 'alert' && st.mode !== 'panic' && dPlayer < noticeD && approaching) {
        st.resume = st.mode === 'listen' || st.mode === 'graze' ? st.mode : 'idle'
        st.mode = 'alert'; st.alertT = 0; st.alertMax = 5 + st.rng() * 3; st.watchPlayer = true
      }

      // Its visit is over: wander back into the forest
      if (leaving && !panic && st.mode !== 'flee' && st.mode !== 'leave') {
        // Away from you, deeper into the trees
        const ax = st.pos.x - playerPos.x, az = st.pos.z - playerPos.z
        const ad = Math.hypot(ax, az) || 1
        randomSpot(st.rng, st.pos.x + (ax / ad) * 30, st.pos.z + (az / ad) * 30, 0, 6, st.target)
        st.mode = 'leave'
        st.gatherAt = null
        st.followUntil = 0
        if (!immobile) say(`${who} is heading back into the forest`)
      }

      // A close friend leaves you a gift now and then, and warns you when the Challava is coming
      if (st.trust >= GIFT_TRUST && !leaving && t > st.giftAt && st.mode !== 'flee') {
        st.giftAt = t + 150 + st.rng() * 150
        const gift = giftFor(cfg.file)
        useGifts.getState().add(gift, who)
        emitHearts(st.pos.x, cfg.height * 1.05, st.pos.z, 3)
        say(`${who} brought you a ${gift}! (It's in your journal)`)
      }
      if (st.trust >= WARN_TRUST && !st.warned && nightEv.active) {
        st.warned = true
        say(`${who} goes stiff, staring into the dark… then bolts for the trees. Something is coming.`, 'Something is coming.')
      }

      if (st.mode === 'panic') {
        // Herd animals run together: it follows the first of its kind that bolted
        let lead: AnimalState | null = null
        for (const o of REG.values()) {
          if (o !== st && o.cfg.file === cfg.file && o.mode === 'panic' && o.idx < st.idx && Math.hypot(o.pos.x - st.pos.x, o.pos.z - st.pos.z) < 14) { lead = o; break }
        }
        if (lead) {
          const side = (st.idx % 2 ? 1 : -1) * (1.6 + (st.idx % 3) * 0.7)
          const ly = lead.yaw
          st.target.set(lead.pos.x + Math.sin(ly) * 6 + Math.cos(ly) * side, 0, lead.pos.z + Math.cos(ly) * 6 - Math.sin(ly) * side)
        }
        // (It bolts in a straight line: one sharp turn at the start, then flat out)
        const left = steer(st.target.x, st.target.z, Math.max(cfg.run, motion.pace('run')), 7, dt)
        anim = 'run'
        if (cfg.behaviour === 'hopper') st.hop = Math.abs(Math.sin(t * 9)) * cfg.height * 0.25
        lookT = st.lookT.set(st.pos.x + Math.sin(st.yaw) * 6, cfg.height, st.pos.z + Math.cos(st.yaw) * 6)
        // Out of sight in the deep woods: gone
        if (dPlayer > 42 || left < 2 || (st.stuck && dPlayer > 20)) goneNow()
        if (st.stuck) { st.stuck = false; startPanic() }
      } else if (st.mode === 'flee') {
        // Bolts at full speed, then eases off as it gets clear
        const fl = Math.hypot(st.target.x - st.pos.x, st.target.z - st.pos.z)
        const left = steer(st.target.x, st.target.z, Math.max(cfg.run, fl > 6 ? motion.pace('run') : motion.pace('trot')), 8, dt)
        anim = 'run'
        if (cfg.behaviour === 'hopper') st.hop = Math.abs(Math.sin(t * 9)) * cfg.height * 0.25
        // Safe (or cornered): stops and looks back at what scared it
        if (left < 0.4 || st.stuck) { st.mode = 'alert'; st.alertT = 0; st.alertMax = 3 + st.rng() * 3; st.resume = 'idle' }
      } else if (st.mode === 'alert') {
        st.alertT += dt
        anim = 'idle'; animSpeed = 0.5
        if (motion.canRear && st.rear === 0 && st.alertT < 0.1 && st.rng() < 0.7) { st.rear = 1; st.rearT = 2.5 + st.rng() * 2 }
        if (st.watchPlayer) lookAtPlayer()
        else lookT = st.lookT.set(st.threat.x, 1.2, st.threat.z)
        face(lookT!.x, lookT!.z, 0.8, dt)
        // Relaxes once you stop or back off, getting a little more used to you
        const settled = !st.watchPlayer || playerSpeed < 0.5 || dPlayer > noticeD * 1.25
        if (st.alertT > st.alertMax || (settled && st.alertT > 2.2)) {
          st.mode = st.resume; st.wait = 1 + st.rng() * 2
          if (st.watchPlayer) st.calm = Math.min(1, st.calm + 0.2)
        }
      } else if (st.mode === 'leave' && immobile) {
        // Slips away once you're not close by
        anim = 'idle'
        if (dPlayer > 9) goneNow()
      } else if (st.mode === 'leave') {
        const left = steer(st.target.x, st.target.z, cfg.walk * 1.2, 3, dt)
        anim = 'walk'
        if (cfg.behaviour === 'hopper') st.hop = Math.abs(Math.sin(t * 6)) * cfg.height * 0.12
        // Out of sight among the trees (or stuck): gone
        if (left < 1 || dPlayer > 34 || st.stuck) goneNow()
      } else if (playing && t > st.scaredUntil && !(t < st.followUntil && !immobile) && (st.gatherAt || dPlayer < HEAR_MUSIC)) {
        // (An animal you've just fed follows you instead; see the next branch.)
        // ── Music: the ones close enough to hear come over and listen ──
        // They gather round YOU (wherever you're playing), keeping a polite
        // distance: small ones nearer, big ones further back, each in its own
        // spot, never in the fire, the cabin or the log seat.
        const ringR = small ? 2.6 + (st.idx % 3) * 0.6 : 4.4 + (st.idx % 3) * 1.1
        // Where you are (just outside if you're in the cabin)
        _tgt.x = playerPos.x; _tgt.z = playerPos.z
        if (inKeep(_tgt.x, _tgt.z, 0)) { _tgt.x = KEEP.x1 + 3.4; _tgt.z = 4.8 }
        // You've moved on: the circle moves with you
        if (st.gatherAt && Math.hypot(st.gatherAt.x - _tgt.x, st.gatherAt.z - _tgt.z) > 6) st.gatherAt = null
        const cx = st.gatherAt ? st.gatherAt.x : _tgt.x, cz = st.gatherAt ? st.gatherAt.z : _tgt.z
        const slotOk = (a: number) => {
          const x = cx + Math.cos(a) * ringR, z = cz + Math.sin(a) * ringR
          if (!freeSpot(x, z, 0.4 + st.halfLen) || Math.hypot(x - SEAT_XZ.x, z - SEAT_XZ.z) < 1.3) return false
          if (Math.hypot(x - CAMPFIRE_XZ.x, z - CAMPFIRE_XZ.z) < 2.2) return false
          for (const o of REG.values()) {
            if (o === st) continue
            if (o.gatherAt && Math.hypot(x - o.slotPos.x, z - o.slotPos.z) < st.body + o.body + 0.6) return false
            if (Math.hypot(x - o.pos.x, z - o.pos.z) < st.body + o.body + 0.3) return false
          }
          return true
        }
        const takeSlot = (a: number) => {
          st.slotA = a
          // Lying-only model listens from where it rests
          if (immobile) st.slotPos.copy(st.pos)
          else st.slotPos.set(cx + Math.cos(a) * ringR, 0, cz + Math.sin(a) * ringR)
        }
        if (!st.gatherAt) {
          st.gatherAt = new THREE.Vector3(cx, 0, cz)
          // Starts looking for a spot on its own side of you
          st.slotA = Math.atan2(st.pos.z - cz, st.pos.x - cx)
          let a = st.slotA
          for (let k = 0; k < 24; k++) {
            const cand = st.slotA + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.3
            if (slotOk(cand)) { a = cand; break }
          }
          takeSlot(a)
          st.listenT = 0
          if (st.mode !== 'listen' && st.mode !== 'prance') st.mode = 'walk'
        }
        const dSlot = Math.hypot(st.slotPos.x - st.pos.x, st.slotPos.z - st.pos.z)
        if (st.mode === 'listen' && dSlot > 2) st.mode = 'walk'

        if (st.mode === 'walk' || st.mode === 'idle' || st.mode === 'graze' || st.mode === 'prance') {
          // Comes over at an easy walk (a trot only if it's a long way off)
          const far = dSlot > 14
          const left = steer(st.slotPos.x, st.slotPos.z, far ? Math.max(cfg.walk * 1.6, motion.pace('trot') || 0) : cfg.walk, 3.5, dt)
          anim = far ? 'run' : 'walk'
          if (cfg.behaviour === 'hopper') st.hop = Math.abs(Math.sin(t * 7)) * cfg.height * 0.15
          if (dSlot < 6) lookAtPlayer()
          // There (or as close as it can get: it settles where it is)
          if (left < 0.25 || st.stuck) {
            if (st.stuck) st.slotPos.copy(st.pos)
            st.mode = 'listen'; st.wait = 4 + st.rng() * 5
          }
        } else if (st.mode === 'listen') {
          // Turns to you and listens peacefully
          face(playerPos.x, playerPos.z, 1.2, dt)
          st.listenT += dt
          // Mostly watches you; now and then looks about, or at the fire
          if (Math.sin(t * 0.23 + st.idx * 2.1) > 0.75) lookAtFire()
          else lookAtPlayer()
          if (energy < 0.35) {
            // Calm song: settles, sways slowly, sometimes grazes
            anim = st.wait < 1.5 && !small ? 'eat' : 'idle'; animSpeed = 0.7
            nod = 0.04
          } else {
            // Lively song: ears up, head bobbing gently with the beat (no jumping)
            anim = 'idle'; animSpeed = 0.9 + energy * 0.2
            nod = 0.04 + energy * 0.07
          }
          // A calm song and a warm fire: the elk lies down to listen
          if (canLie && energy < 0.42 && st.listenT > 14 && !shy && st.sit === 0) st.lie = 1
          // …or sits down to listen (the bear, the deer)
          else if (motion.canSit && energy < 0.6 && st.listenT > 9 && !shy && st.lie === 0 && st.sit === 0 && st.rng() < dt * 0.15) st.sit = 1
          // At night the fox sometimes howls along with the song
          if (st.howlT > 0) {
            st.howlT -= dt
            anim = 'howl'; nod = 0
            lookT = null
          }
          st.wait -= dt
          if (st.wait <= 0) {
            st.wait = 4 + st.rng() * 5
            if (motion.has('howl') && night > 0.5 && st.listenT > 8 && st.rng() < 0.3) st.howlT = motion.duration('howl')
            // Lively song: big animals trot to a new free place now and then
            // Now and then it shifts quietly to a spot nearby (more often to a lively song)
            if (st.rng() < 0.12 + energy * 0.25) {
              const cand = st.slotA + (st.rng() < 0.5 ? -1 : 1) * (0.3 + st.rng() * 0.35)
              if (slotOk(cand)) { takeSlot(cand); st.mode = 'walk' }
            }
          }
        }
      } else if (t < st.followUntil && !immobile) {
        // ── Friend: stays close to you ───────────────────────────────────────
        st.gatherAt = null
        const ax = st.pos.x - playerPos.x, az = st.pos.z - playerPos.z
        const ad = Math.max(1e-3, Math.hypot(ax, az))
        const keep = small ? 1.4 : 2.4
        lookAtPlayer()
        if (inKeep(playerPos.x, playerPos.z, 0)) {
          // You're in the cabin (or on its porch): it waits outside by the
          // porch step, each friend in its own spot, watching the door
          // (South of the step, well clear of the campfire and the log seat)
          const wx = KEEP.x1 + st.halfLen + 0.8 + (st.idx % 2) * 0.9
          const wz = 4.4 + (st.idx % 3) * 1.0
          const left = steer(wx, wz, cfg.walk * 1.2, 4, dt)
          if (st.stuck) { st.stuck = false; st.followUntil = 0 }      // can't get there: wanders off instead
          else if (left > 0.4) { anim = 'walk'; st.mode = 'walk'; if (cfg.behaviour === 'hopper') st.hop = Math.abs(Math.sin(t * 7)) * cfg.height * 0.15 }
          else { face(KEEP.x1 - 1, 2.7, 1.5, dt); anim = 'idle'; st.mode = 'idle' }
        } else if (ad > keep + 1.2 || st.mode === 'walk') {
          const left = steer(playerPos.x + (ax / ad) * keep, playerPos.z + (az / ad) * keep, cfg.walk * (ad > 6 ? 2.5 : 1.2), 4, dt)
          anim = ad > 6 ? 'run' : 'walk'
          if (cfg.behaviour === 'hopper') st.hop = Math.abs(Math.sin(t * 7)) * cfg.height * 0.15
          st.mode = left < 0.3 ? 'idle' : 'walk'
        } else {
          face(playerPos.x, playerPos.z, 1.2, dt)
          anim = 'idle'
        }
      } else {
        // ── No music: roam, graze, look around ───────────────────────────────
        st.gatherAt = null
        st.listenT = 0
        if (st.mode === 'listen' || st.mode === 'prance' || st.mode === 'petted' || st.mode === 'approach') { st.mode = 'idle'; st.wait = 1 + st.rng() * 3 }
        if (st.mode === 'walk') {
          const left = steer(st.target.x, st.target.z, cfg.walk, 3, dt)
          anim = 'walk'
          if (cfg.behaviour === 'hopper') st.hop = Math.abs(Math.sin(t * 6)) * cfg.height * 0.12
          if (st.curious || dPlayer < 4) lookAtPlayer()
          // Blocked: stops, looks about, and picks somewhere else
          if (st.stuck) { st.stuck = false; st.curious = false; st.mode = 'idle'; st.wait = 0.8 + st.rng() * 1.5 }
          else if (left < 0.4) {
            if (st.curious) { st.mode = 'idle'; st.wait = 4 + st.rng() * 2 }
            else { st.mode = st.rng() < 0.55 ? 'graze' : 'idle'; st.wait = 3 + st.rng() * 7 }
          }
        } else {
          anim = st.mode === 'graze' ? 'eat' : 'idle'
          // Looks around: at you if you're nearby, or at sounds in the forest
          st.glanceT -= dt
          if (st.glanceT <= 0) {
            st.glanceT = 2 + st.rng() * 4
            const r = st.rng()
            if (st.curious || (dPlayer < 12 && r < 0.5)) st.glance = null     // null here → watch the player
            else if (r < 0.85) {
              const a = st.yaw + (st.rng() - 0.5) * 2.4
              st.glance = (st.glance ?? new THREE.Vector3()).set(st.pos.x + Math.sin(a) * 6, 0.4 + st.rng() * 1.2, st.pos.z + Math.cos(a) * 6)
            } else st.glance = null
          }
          if (st.mode !== 'graze') {
            if (st.curious || (dPlayer < 12 && !st.glance)) lookAtPlayer()
            else if (st.glance) lookT = st.lookT.copy(st.glance)
          }
          st.wait -= dt
          if (st.wait <= 0) {
            st.curious = false
            if (st.trust >= TRUST_FRIENDLY && dPlayer < 9 && st.rng() < 0.35) {
              // Friends wander over to say hello
              const ax = st.pos.x - playerPos.x, az = st.pos.z - playerPos.z
              const ad = Math.max(1e-3, Math.hypot(ax, az))
              st.target.set(playerPos.x + (ax / ad) * (1.3 + cfg.height * 0.4), 0, playerPos.z + (az / ad) * (1.3 + cfg.height * 0.4))
              st.curious = true
            } else {
              // Wanders and grazes round its own part of the forest. Now and
              // then it sets off to explore and makes a new home there (so
              // animals cross paths, and the forest never looks staged).
              const h = hauntOf(cfg.file)
              if (st.rng() < h.explore) pickHome(st.rng, cfg.file, st.id, 0.5 + st.halfLen, st.home)
              roamSpot(st.rng, st.home, h.roam, st.target, 0.5 + st.halfLen)
            }
            // Lying-only model stays where it is and just looks around
            if (immobile) { st.mode = 'idle'; st.wait = 4 + st.rng() * 4; st.curious = false }
            else st.mode = 'walk'
          }
        }
      }
    }

    // ── Apply ────────────────────────────────────────────────────────────────
    // Turning on the spot can swing its head or rump into a trunk: clear that too
    if (!immobile) resolveBody()
    st.stuck = false                // (each branch deals with being stuck the frame it happens)
    layer.restore()                 // undo last frame's bone tweaks
    if (!st.steered) st.v = Math.max(0, st.v - 6 * dt)
    const moved = Math.hypot(st.pos.x - st.prev.x, st.pos.z - st.prev.z)
    st.prev.copy(st.pos)
    // How fast it's really going and turning (pushes off trunks smoothed away)
    st.spd += (Math.min(moved / Math.max(dt, 1e-4), 25) - st.spd) * (1 - Math.exp(-9 * dt))
    const yawRate = wrap(st.yaw - st.prevYaw) / Math.max(dt, 1e-4)
    st.prevYaw = st.yaw
    st.turn += (Math.max(-6, Math.min(6, yawRate)) - st.turn) * (1 - Math.exp(-7 * dt))
    motion.update(dt, anim, st.spd, st.turn, animSpeed, st.stealth)
    // What you see glides toward the simulation, so tiny push-outs never jitter
    if (!st.visInit) { st.vis.copy(st.pos); st.visYaw = st.yaw; st.visInit = true }
    const kp = 1 - Math.exp(-14 * dt), ky = 1 - Math.exp(-10 * dt)
    st.vis.x += (st.pos.x - st.vis.x) * kp
    st.vis.z += (st.pos.z - st.vis.z) * kp
    st.visYaw += wrap(st.yaw - st.visYaw) * ky
    // Its body follows the ground under its front and back legs (on a slope it
    // tilts with it, instead of its legs going into the ground)
    const fx = Math.sin(st.visYaw) * st.halfLen, fz = Math.cos(st.visYaw) * st.halfLen
    const hF = terrainHeight(st.vis.x + fx, st.vis.z + fz), hB = terrainHeight(st.vis.x - fx, st.vis.z - fz)
    // (Height and tilt eased, so a bumpy pond bank can't make the body shake)
    const gyWant = Math.max(terrainHeight(st.vis.x, st.vis.z), (hF + hB) / 2)
    const gpWant = Math.max(-0.45, Math.min(0.45, Math.atan2(hB - hF, st.halfLen * 2 || 1)))
    const ke = 1 - Math.exp(-12 * dt)
    if (Number.isNaN(st.visY)) { st.visY = gyWant; st.visP = gpWant }
    else { st.visY += (gyWant - st.visY) * ke; st.visP += (gpWant - st.visP) * ke }
    g.position.set(st.vis.x, st.hop + st.visY, st.vis.z)
    const pitch = st.visP
    // Leans into its turns when it's moving fast
    const lean = Math.max(-0.05, Math.min(0.05, st.turn * st.spd * 0.007))
    g.rotation.order = 'YXZ'
    g.rotation.set(pitch, st.visYaw, -lean)
    // Far away, its clips update half as often (you can't see the difference)
    st.lodT += dt
    if (dPlayer < 28 || st.lodT >= 0.066) { mixer.update(st.lodT); st.lodT = 0 }
    g.updateMatrixWorld(true)
    _lat.set(Math.cos(st.visYaw), 0, -Math.sin(st.visYaw))
    // Share its body with the player controller, so you can't walk into it
    animalBodies.set(st.id, { x: st.vis.x, z: st.vis.z, fx: Math.sin(st.visYaw), fz: Math.cos(st.visYaw), halfLen: st.halfLen, halfW: st.halfW })
    // Legs follow the ground they cover (no foot sliding)
    if (useGait) g.position.y += gait.apply(layer, _lat, moved, moved / Math.max(dt, 1e-4), anim === 'run', dt)
    // Head turns toward what it's paying attention to, and nods with the beat
    const nodNow = nod > 0 ? Math.sin((beat.phase + st.idx * 0.13) * Math.PI * 2) * nod : 0
    lookAt(layer, head, neck, st.visYaw, _lat, lookT, st.look, dt, nodNow)
    // Breathing, a swaying tail and twitching ears while it stands (so none ever looks like a statue)
    if (dPlayer < 40) alive(layer, life, _lat, performance.now() / 1000 + st.idx * 1.7, st.idx * 2.3, Math.max(0, 1 - st.spd / 0.8))
  })

  return (
    <group ref={root}>
      <primitive object={obj} />
    </group>
  )
}

// ── Interactions: nearest animal, F to feed, G to pet ────────────────────────
function Interactions() {
  const camera = useThree((s) => s.camera)
  const last = useRef(new THREE.Vector3().copy(playerPos))
  const lastKey = useRef('')

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    // Song state and tempo
    const s = useForestStore.getState()
    music.playing = s.isPlaying
    music.energy = s.energy
    music.bpm = s.currentTrack?.tempo || 90
    music.birdFlying = FLYING.has(s.birdPhase)
    beat.phase += dt * (music.bpm / 60) * (music.playing ? 1 : 0.5)

    // How fast the player is moving (for scaring shy animals)
    const moved = Math.hypot(playerPos.x - last.current.x, playerPos.z - last.current.z)
    // A jump of over a metre in one frame (standing up from a seat) isn't running
    const sp = moved > 1 ? 0 : moved / Math.max(dt, 1e-3)
    playerSpeed += (sp - playerSpeed) * (1 - Math.exp(-8 * dt))
    const k = 1 - Math.exp(-8 * dt)
    const inv = moved > 1 ? 0 : 1 / Math.max(dt, 1e-3)
    playerVel.x += ((playerPos.x - last.current.x) * inv - playerVel.x) * k
    playerVel.z += ((playerPos.z - last.current.z) * inv - playerVel.z) * k
    last.current.copy(playerPos)

    // Nearest animal you can interact with
    let best: AnimalState | null = null
    let bestD = Infinity
    let busy: AnimalState | null = null
    for (const a of REG.values()) {
      if (a.task) busy = a
      if (!a.visible || !a.cfg.food) continue
      const d = Math.hypot(a.pos.x - playerPos.x, a.pos.z - playerPos.z)
      if (d < reachOf(a) && d < bestD) { bestD = d; best = a }
    }
    const pick = busy ?? best
    const busyName = busy ? friendOf(busy.id, busy.cfg.file).name : ''
    const status = busy ? (busy.task!.kind === 'feed' ? `Feeding ${busyName}…` : `Petting ${busyName}…`) : null
    const key = pick ? `${pick.id}|${Math.floor(pick.trust * 2)}|${status}` : ''
    if (key !== lastKey.current) {
      lastKey.current = key
      useAnimals.getState().setNear(pick
        ? { id: pick.id, label: pick.cfg.label, name: friendOf(pick.id, pick.cfg.file).name, food: pick.cfg.food, trust: pick.trust, status }
        : null)
    }
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || (e.code !== 'KeyF' && e.code !== 'KeyG')) return
      const a = document.activeElement
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return
      const fs = useForestStore.getState()
      if (fs.seated || fs.birdPhase !== 'idle') return
      const near = useAnimals.getState().near
      if (!near || near.status) return
      const st = REG.get(near.id)
      if (!st || st.task) return
      if (e.code === 'KeyF') {
        if (!st.cfg.food) return
        const task: Task = { kind: 'feed', age: 0 }
        if (isSmall(st.cfg)) {
          // Set it on the ground a step in front of you
          const fwd = new THREE.Vector3()
          camera.getWorldDirection(fwd)
          fwd.y = 0
          if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1)
          fwd.normalize()
          task.spot = st.immobile
            // Resting animal: put it right by its nose
            ? new THREE.Vector3(st.pos.x + Math.sin(st.yaw) * 0.45, 0, st.pos.z + Math.cos(st.yaw) * 0.45)
            : new THREE.Vector3(playerPos.x + fwd.x * 0.9, 0, playerPos.z + fwd.z * 0.9)
          useAnimals.getState().setHand('place', st.cfg.food)
        } else {
          useAnimals.getState().setHand('feed', st.cfg.food)
        }
        handFood.left = 1
        st.mode = 'approach'
        st.task = task
        if (st.trust < TRUST_FRIENDLY) say(`Hold still… the ${st.cfg.label} is a little shy`)
      } else {
        const d = Math.hypot(st.pos.x - playerPos.x, st.pos.z - playerPos.z)
        if (d > petReachOf(st)) { say(`Step a little closer to the ${st.cfg.label}`); return }
        if (st.trust < TRUST_FRIENDLY && !music.playing && clockNow() > st.happyUntil) {
          say(`The ${st.cfg.label} is still shy. Feed it first, or play some music to calm it`)
          return
        }
        useAnimals.getState().setHand('pet')
        st.task = { kind: 'pet', age: 0 }
        st.heartT = 0
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [camera])

  return null
}

// The R3F clock, readable from event handlers
let _clock: THREE.Clock | null = null
const clockNow = () => _clock?.elapsedTime ?? 0
function ClockTap() {
  const clock = useThree((s) => s.clock)
  _clock = clock
  return null
}

function GroundFood() {
  const g = useRef<THREE.Group>(null)
  const [kind, setKind] = useState<Food>('carrot')
  const [left, setLeft] = useState(1)
  useFrame(() => {
    if (!g.current) return
    g.current.visible = groundFood.visible
    if (!groundFood.visible) return
    g.current.position.copy(groundFood.pos)
    if (groundFood.kind !== kind) setKind(groundFood.kind)
    const l = Math.round(handFood.left * 20) / 20
    if (l !== left) setLeft(l)
  })
  return (
    <group ref={g} visible={false} rotation={[0, 0.6, 0]}>
      <FoodMesh kind={kind} left={left} />
    </group>
  )
}

// ── Visits ───────────────────────────────────────────────────────────────────
/** A random animal wanders in after a random gap of 2–5 minutes… */
const VISIT_MIN_MS = 50 * 1000
const VISIT_MAX_MS = 2 * 60 * 1000
/** At most this many visitors in the clearing at once (keeps it smooth). */
const MAX_VISITORS = 6
/** …and stays this long (4–5 minutes) before heading back into the forest. */
const STAY_MIN_MS = 4 * 60 * 1000
const STAY_MAX_MS = 5 * 60 * 1000
/** The first visitor shows up soon after you enter. */
const FIRST_VISIT_MS = 20 * 1000

interface Visitor { key: string; cfg: SpeciesCfg; index: number; leaveAt: number; rare?: Rare }
/** Chance that more of the same kind come along with the first one. */
const HERDS: Record<string, number> = { deer: 0.35, doe: 0.6, boar: 0.55, wolf: 0.6, rabbit: 0.5, pheasant: 0.4 }
const plural = (l: string) => (l === 'deer' || l === 'moose' || l === 'wild boar' ? l : l === 'wolf' ? 'wolves' : l + 's')

/** Sometimes, one of the rare animals your streak has unlocked comes instead. */
function pickRare(present: SpeciesCfg[], here: Visitor[]): Visitor | null {
  const ids = useStreak.getState().unlocked
  const pool = RARES.filter((r) => ids.includes(r.id) && present.some((s) => s.file === r.file) && !here.some((v) => v.rare?.id === r.id))
  if (!pool.length || Math.random() > 0.3) return null
  const rare = pool[Math.floor(Math.random() * pool.length)]
  const base = present.find((s) => s.file === rare.file)!
  return {
    key: `rare-${rare.id}`, rare, index: 7,
    cfg: { ...base, label: rare.label },
    leaveAt: performance.now() + STAY_MIN_MS + Math.random() * (STAY_MAX_MS - STAY_MIN_MS),
  }
}

/** A random animal that suits the time of day and isn't already here. */
function pickVisitor(present: SpeciesCfg[], here: Visitor[], lastFile: string | null): Visitor | null {
  const night = daylight.fireflies > 0.5
  const allowed = present.filter((s) => !ROAMER_FILES.has(s.file) && (s.night ? night : s.day ? !night : true))
  // Prefer a different kind of animal from the last one
  const pool = allowed.length > 1 ? allowed.filter((s) => s.file !== lastFile) : allowed
  // Each season brings its own visitors more often
  const SEASON_W: Record<string, Record<string, number>> = {
    spring: { deer: 2, doe: 2, rabbit: 2, hare: 2, pheasant: 1.5 },
    summer: { deer: 1.5, doe: 1.5, fox: 1.2, squirrel: 1.5, bear: 1.2 },
    autumn: { fox: 2, squirrel: 2, elk: 1.5, boar: 1.8, bear: 1.4 },
    winter: { elk: 2.5, fox: 2, wolf: 2, moose: 1.5, rabbit: 0.4, squirrel: 0.3, bear: 0.2, pheasant: 0.6 },
  }
  // The big ones are rarer guests at the fire
  const BASE_W: Record<string, number> = { bear: 0.45, moose: 0.5, wolf: 0.7 }
  const sw = SEASON_W[seasonNow.season] ?? {}
  const weightOf = (c: SpeciesCfg) => (sw[c.file] ?? 1) * (BASE_W[c.file] ?? 1)
  const total = pool.reduce((s, c) => s + weightOf(c), 0)
  const pickOne = () => {
    let r = Math.random() * total
    for (const c of pool) { r -= weightOf(c); if (r <= 0) return c }
    return pool[0]
  }
  for (let tries = 0; tries < 12 && pool.length; tries++) {
    const cfg = pickOne()
    const index = Math.floor(Math.random() * cfg.count)
    const key = `${cfg.file}-${index}`
    if (here.some((v) => v.key === key)) continue
    return { key, cfg, index, leaveAt: performance.now() + STAY_MIN_MS + Math.random() * (STAY_MAX_MS - STAY_MIN_MS) }
  }
  return null
}

export default function Animals() {
  // The owl isn't a visitor: it's the messenger that carries your song requests (see Bird)
  const present = useMemo(() => SPECIES.filter((s) => ANIMAL_URLS[s.file] && s.behaviour !== 'flyer' && !PREDATOR_FILES.has(s.file)), [])
  const [visitors, setVisitors] = useState<Visitor[]>([])
  const last = useRef<string | null>(null)

  useEffect(() => {
    if (!present.length) return
    const arrive = () => setVisitors((here) => {
      if (nightEv.active || nightEv.omen > 0.05) return here     // nothing wanders in while it's out there
      if (here.length >= MAX_VISITORS) return here
      const v = pickRare(present, here) ?? pickVisitor(present, here, last.current)
      if (!v) return here
      last.current = v.cfg.file
      // Herd animals often come together: a pair of does, a family of boar, a small wolf pack
      const out = [...here, v]
      if (!v.rare && HERDS[v.cfg.file] && Math.random() < HERDS[v.cfg.file]) {
        for (let i = 0; i < v.cfg.count && out.length < MAX_VISITORS; i++) {
          const key = `${v.cfg.file}-${i}`
          if (out.some((o) => o.key === key)) continue
          out.push({ ...v, key, index: i, leaveAt: v.leaveAt + (Math.random() - 0.5) * 20000 })
          if (Math.random() < 0.45) break
        }
      }
      // (Ordinary animals just live in the woods now; only a rare one is announced)
      if (v.rare) say(`A ${v.cfg.label} is somewhere in the forest, drawn by your music…`)
      return out
    })
    // First visitor soon after you enter, then a random 2–5 minute gap each time
    let next = 0
    const schedule = (ms: number) => {
      next = window.setTimeout(() => { arrive(); schedule(VISIT_MIN_MS + Math.random() * (VISIT_MAX_MS - VISIT_MIN_MS)) }, ms)
    }
    schedule(FIRST_VISIT_MS)
    // A fire bundle blazing: an animal comes to see, soon after
    let blazeT = 0
    const offBlaze = useCraft.subscribe((s, prev) => {
      if (s.blazeUntil > prev.blazeUntil) { clearTimeout(blazeT); blazeT = window.setTimeout(arrive, 12000) }
    })
    // Load the models in the background, so a visit doesn't stutter
    const pre = setTimeout(() => { for (const s of present) useGLTF.preload(ANIMAL_URLS[s.file], false, false, extendLoader) }, 6000)
    return () => { clearTimeout(next); clearTimeout(pre); clearTimeout(blazeT); offBlaze() }
  }, [present])

  const leave = (key: string) => setVisitors((here) => here.filter((v) => v.key !== key))

  // Dev-only: bring in a given animal right away (automated checks)
  useEffect(() => {
    if (!import.meta.env.DEV) return
    ;(window as unknown as Record<string, unknown>).__rfSpawn = (file: string) => {
      const rare = RARES.find((r) => r.id === file)
      if (rare) {
        const base = present.find((s) => s.file === rare.file)
        if (base) setVisitors((here) => [...here, { key: `rare-${rare.id}`, rare, index: 7, cfg: { ...base, label: rare.label }, leaveAt: performance.now() + 3.6e6 }])
        return
      }
      const cfg = present.find((s) => s.file === file)
      if (cfg) setVisitors((here) => {
        const index = [...Array(cfg.count).keys()].find((i) => !here.some((v) => v.key === `${file}-${i}`))
        return index === undefined ? here : [...here, { key: `${file}-${index}`, cfg, index, leaveAt: performance.now() + 3.6e6 }]
      })
    }
  }, [present])

  if (!present.length) return null
  return (
    <>
      <ClockTap />
      <Interactions />
      <Hearts />
      <GroundFood />
      {visitors.map((v) => (
        // Each animal loads on its own, so one arriving never hides the others
        <Suspense key={v.key} fallback={null}>
          <Animal cfg={v.cfg} url={ANIMAL_URLS[v.cfg.file]} index={v.index} leaveAt={v.leaveAt} rare={v.rare} onGone={() => leave(v.key)} />
        </Suspense>
      ))}
    </>
  )
}
