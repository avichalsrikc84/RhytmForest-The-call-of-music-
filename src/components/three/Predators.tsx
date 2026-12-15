import { Suspense, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ANIMAL_URLS } from '../../world/animals'
import { playerPos, animalBodies } from '../../world/shared'
import { WORLD_CENTER, CAMPFIRE_XZ, terrainHeight, getColliders, inCabinPlot } from '../../world/layout'
import { deepColliders } from '../../world/deepForest'
import { PLACE, cairns, inPlaceClearing } from '../../world/places'
import { pondPushOut } from '../../world/pondGround'
import { night, isIndoors } from '../../world/night'
import { daylight } from '../../world/timeOfDay'
import { cinematic } from '../../world/cinematic'
import { isFree } from '../../world/mode'
import { useSurvival } from '../../world/survival'
import { difficulty } from '../../world/objectives'
import { threats, useThreat, warningFor, type Threat } from '../../world/threats'
import { extendLoader, SPECIES } from './Animals'
import { Motion, fitModel, headBones, type Intent } from './animalMotion'
import { warmObject } from './Performance'
import { spatialSound, prepareBeastSounds } from './beastAudio'

/**
 * The dangerous animals of the forest, each with its own way of being dangerous:
 *
 *  Wolves hunt as a pack. By day they lie up near the ranger camp; at dusk
 *  they range the whole forest. If they find you outside they shadow you,
 *  spread out and circle, and then take turns darting in to bite. A fire
 *  or the cabin keeps them off. They fear the Chalawa more than you do.
 *
 *  The bear keeps to its territory round the Hollow. Walk in and it rears up
 *  to look at you and roars; come closer and it charges. Leave and it lets you go.
 *
 *  Wild boar root about in a sounder. Get too close, or run at them, and the
 *  big one paws the ground, grunts, and charges in a straight line.
 *
 *  Snakes lie coiled and hidden in the leaves near the trails. They rattle
 *  when you're close. Step closer and they strike.
 */
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const DRAW = 95                                  // models are drawn this close to you

interface Sim {
  id: string
  x: number; z: number; yaw: number; v: number
  intent: Intent; pace: number; stealth: boolean
  on: boolean
  mode: string; t: number
  m: Motion | null                               // its clips (set once it's loaded)
  len: number
}
const sim = (id: string, x: number, z: number): Sim => ({ id, x, z, yaw: Math.random() * 6.28, v: 0, intent: 'idle', pace: 1, stealth: false, on: false, mode: 'idle', t: 0, m: null, len: 1.5 })

// ── Collisions: trees (a coarse grid of the hand-made forest), deep trunks, the cabin, the pond ──
let grid: Map<string, { x: number; z: number; r: number }[]> | null = null
const CELL = 8
function nearTrunks(x: number, z: number) {
  if (!grid) {
    grid = new Map()
    for (const c of getColliders()) {
      const k = `${Math.floor(c.x / CELL)},${Math.floor(c.z / CELL)}`
      let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(c)
    }
  }
  return grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`)
}
const _deep: { x: number; z: number; r: number }[] = []
function collide(b: Sim, r: number) {
  const gx = Math.floor(b.x / CELL), gz = Math.floor(b.z / CELL)
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const list = grid?.get(`${gx + i},${gz + j}`)
    if (list) for (const c of list) push(b, c.x, c.z, c.r + r)
  }
  if (Math.hypot(b.x - WORLD_CENTER.x, b.z - WORLD_CENTER.z) > 76) for (const c of deepColliders(b.x, b.z, _deep)) push(b, c.x, c.z, c.r + r)
  if (inCabinPlot(b.x, b.z, r)) { b.x = Math.max(b.x, -2.45 + r + 0.05) }
  const p = pondPushOut(b.x, b.z, r); b.x = p.x; b.z = p.z
}
function push(b: Sim, cx: number, cz: number, min: number) {
  const ox = b.x - cx, oz = b.z - cz, d2 = ox * ox + oz * oz
  if (d2 < min * min && d2 > 1e-6) { const d = Math.sqrt(d2); b.x = cx + (ox / d) * min; b.z = cz + (oz / d) * min }
}
/** Walk or run toward a point; speed builds and eases like an animal's. Returns the distance left. */
function moveTo(b: Sim, tx: number, tz: number, speed: number, turn: number, dt: number) {
  const dx = tx - b.x, dz = tz - b.z, d = Math.hypot(dx, dz)
  const want = Math.min(speed, Math.sqrt(2 * 4 * Math.max(0, d - 0.25)) + 0.1)
  const acc = want > b.v ? (speed > 3 ? 9 : 2.5) : 5
  b.v += Math.max(-acc * dt, Math.min(acc * dt, want - b.v))
  if (d > 0.05) {
    const head = Math.atan2(dx, dz)
    b.yaw += wrap(head - b.yaw) * Math.min(1, dt * turn / (1 + b.v * 0.1))
    const step = b.v * dt * Math.max(0.2, Math.cos(wrap(head - b.yaw)))
    b.x += Math.sin(b.yaw) * step; b.z += Math.cos(b.yaw) * step
  }
  collide(b, b.len * 0.28)
  return d
}
function stop(b: Sim, dt: number, faceX?: number, faceZ?: number) {
  b.v = Math.max(0, b.v - 6 * dt)
  if (b.v > 0.05) { b.x += Math.sin(b.yaw) * b.v * dt; b.z += Math.cos(b.yaw) * b.v * dt }
  if (faceX !== undefined && faceZ !== undefined) b.yaw += wrap(Math.atan2(faceX - b.x, faceZ - b.z) - b.yaw) * Math.min(1, dt * 2.5)
}
/** The clip that suits how fast it's going. */
function gaitIntent(b: Sim, idle: Intent = 'idle'): Intent {
  const walk = b.m?.pace('walk') || 1.2
  return b.v < 0.12 ? idle : b.v < walk * 1.7 ? 'walk' : 'run'
}
const playerSafe = () => isIndoors(playerPos.x, playerPos.z) || Math.hypot(playerPos.x - CAMPFIRE_XZ.x, playerPos.z - CAMPFIRE_XZ.z) < 5.5
const awayFromChalawa = () => night.omen > 0.2 || night.active

function hurt(n: number, by: string, sx: number, sz: number) {
  if (isFree()) return
  useSurvival.getState().hurt(n, by)
  cinematic.flinch = 1
  spatialSound('bite', sx, 0.8, sz, { gain: 1.2 })
}

// ── The wolf pack ────────────────────────────────────────────────────────────
const DEN = { x: PLACE.camp.x + 17, z: PLACE.camp.z - 12 }
const FORM = [[0, 0], [-1.9, -2.3], [2.0, -2.6], [0.2, -4.6]]
const pack = {
  x: DEN.x, z: DEN.z, yaw: 0, mode: 'den' as 'den' | 'roam' | 'stalk' | 'circle' | 'attack' | 'retreat' | 'scatter',
  t: 0, wx: DEN.x, wz: DEN.z, ring: 0, lunger: -1, next: 4, howled: false,
  wolves: [0, 1, 2, 3].map((i) => sim(`wolf-${i}`, DEN.x + i, DEN.z + i)),
}
function newWaypoint() {
  for (let k = 0; k < 20; k++) {
    const a = Math.random() * Math.PI * 2, r = 28 + Math.random() * 115
    const x = WORLD_CENTER.x + Math.cos(a) * r, z = WORLD_CENTER.z + Math.sin(a) * r
    if (Math.hypot(x - CAMPFIRE_XZ.x, z - CAMPFIRE_XZ.z) < 22 || inPlaceClearing(x, z, 2)) continue
    pack.wx = x; pack.wz = z; return
  }
}
function updateWolves(dt: number) {
  const n = 2 + Math.round(difficulty() * 2)
  const dark = daylight.fireflies > 0.42
  const pd = Math.hypot(pack.x - playerPos.x, pack.z - playerPos.z)
  const safe = playerSafe()
  pack.t += dt
  const go = (m: typeof pack.mode) => { pack.mode = m; pack.t = 0 }
  // ── What the pack is doing ──
  if (cinematic.active) { if (pack.mode !== 'scatter') go('scatter') }
  else if (awayFromChalawa() && pack.mode !== 'scatter') go('scatter')
  switch (pack.mode) {
    case 'scatter': {
      // Away from the clearing, fast, then back to the den once it's over
      const a = Math.atan2(pack.z - WORLD_CENTER.z, pack.x - WORLD_CENTER.x)
      pack.wx = WORLD_CENTER.x + Math.cos(a) * 170; pack.wz = WORLD_CENTER.z + Math.sin(a) * 170
      if (!awayFromChalawa() && !cinematic.active && pack.t > 20) go(dark ? 'roam' : 'den')
      break
    }
    case 'den':
      pack.wx = DEN.x; pack.wz = DEN.z
      if (dark) { go('roam'); newWaypoint(); pack.howled = false }
      // Come too close to their den by day and they come for you
      else if (Math.hypot(playerPos.x - DEN.x, playerPos.z - DEN.z) < 26) go('stalk')
      break
    case 'roam':
      if (!dark && pack.t > 10) { go('den'); break }
      if (Math.hypot(pack.wx - pack.x, pack.wz - pack.z) < 4 || pack.t > 90) { newWaypoint(); pack.t = 0 }
      if (pd < 52 && !safe) go('stalk')
      break
    case 'stalk':
      pack.wx = playerPos.x; pack.wz = playerPos.z
      if (safe) go('retreat')
      else if (pd < 17) { go('circle'); pack.ring = Math.atan2(pack.x - playerPos.x, pack.z - playerPos.z); spatialSound('growl', pack.x, 0.6, pack.z, { gain: 1.1 }) }
      else if (pd > 72) go('roam')
      break
    case 'circle':
      pack.ring += dt * 0.28
      if (safe) go('retreat')
      else if (pack.t > 9 - difficulty() * 4) { go('attack'); pack.next = 0.6 }
      else if (pd > 40) go('stalk')
      break
    case 'attack':
      pack.ring += dt * 0.35
      if (safe) { go('retreat'); pack.lunger = -1 }
      else if (pd > 40) { go('stalk'); pack.lunger = -1 }
      break
    case 'retreat':
      // Fire and walls keep them off: they hang back, then give up
      if (pack.t > 12 || pd > 45) { go(dark ? 'roam' : 'den'); newWaypoint() }
      else if (!safe && pack.t > 4 && pd < 30) go('stalk')
      break
  }
  // ── The anchor moves ──
  const anchorSpeed = pack.mode === 'scatter' ? 6.5 : pack.mode === 'stalk' ? 3.4 : pack.mode === 'roam' ? 1.7 : 1.4
  if (pack.mode !== 'circle' && pack.mode !== 'attack') {
    const dx = pack.wx - pack.x, dz = pack.wz - pack.z, d = Math.hypot(dx, dz)
    const stopAt = pack.mode === 'stalk' ? 14 : pack.mode === 'retreat' ? 18 : 0.5
    if (d > stopAt) { pack.yaw = Math.atan2(dx, dz); pack.x += (dx / d) * Math.min(d - stopAt, anchorSpeed * dt); pack.z += (dz / d) * Math.min(d - stopAt, anchorSpeed * dt) }
    if (pack.mode === 'retreat') {
      // Hang back at the edge of the firelight
      const ax = pack.x - playerPos.x, az = pack.z - playerPos.z, ad = Math.hypot(ax, az) || 1
      if (ad < 18) { pack.x = playerPos.x + (ax / ad) * 18; pack.z = playerPos.z + (az / ad) * 18 }
    }
  } else { pack.x = playerPos.x + Math.sin(pack.ring) * 11; pack.z = playerPos.z + Math.cos(pack.ring) * 11 }

  // ── Each wolf ──
  if (pack.mode === 'attack') {
    pack.next -= dt
    if (pack.lunger < 0 && pack.next <= 0) { pack.lunger = Math.floor(Math.random() * n); pack.wolves[pack.lunger].t = 0; spatialSound('snarl', pack.wolves[pack.lunger].x, 0.6, pack.wolves[pack.lunger].z, { gain: 1.3 }) }
  }
  pack.wolves.forEach((w, i) => {
    w.on = i < n
    if (!w.on) return
    w.t += dt
    let speed = anchorSpeed + 0.4, tx: number, tz: number
    w.stealth = pack.mode === 'stalk'
    if (pack.mode === 'circle' || pack.mode === 'attack') {
      const a = pack.ring + (i / n) * Math.PI * 2
      const r = pack.mode === 'attack' ? 9 : 12
      tx = playerPos.x + Math.sin(a) * r; tz = playerPos.z + Math.cos(a) * r
      speed = 3.2
      if (i === pack.lunger) {
        // Darts in, bites, and peels away
        if (w.mode !== 'back') {
          tx = playerPos.x; tz = playerPos.z; speed = 7.4
          if (Math.hypot(w.x - playerPos.x, w.z - playerPos.z) < 1.35) {
            hurt(10 + difficulty() * 8, 'bitten by wolves', w.x, w.z)
            w.mode = 'back'; w.t = 0
          } else if (w.t > 3.5) { w.mode = 'back'; w.t = 0 }
        } else {
          speed = 6
          if (w.t > 1.6) { w.mode = 'idle'; pack.lunger = -1; pack.next = 3.5 + Math.random() * 3 - difficulty() * 1.5 }
        }
      }
    } else {
      const c = Math.cos(pack.yaw), s = Math.sin(pack.yaw)
      const [ox, oz] = FORM[i]
      tx = pack.x + ox * c + oz * s; tz = pack.z - ox * s + oz * c
    }
    const left = moveTo(w, tx, tz, speed, 4.5, dt)
    w.intent = gaitIntent(w, pack.mode === 'den' ? (Math.sin(w.t * 0.2 + i) > 0.3 ? 'eat' : 'idle') : 'idle')
    // The leader howls as night comes and they set out
    if (i === 0 && pack.mode === 'roam' && !pack.howled && pack.t < 3) {
      pack.howled = true
      spatialSound('howl', w.x, 1, w.z, { gain: 1.4, rate: 0.95 })
      if (w.m?.has('howl')) { w.mode = 'howl'; w.t = 0 }
    }
    if (w.mode === 'howl') { w.intent = 'howl'; w.v = 0; if (w.t > (w.m?.duration('howl') ?? 3)) w.mode = 'idle' }
    if (left < 0.4 && (pack.mode === 'circle' || pack.mode === 'attack')) w.yaw += wrap(Math.atan2(playerPos.x - w.x, playerPos.z - w.z) - w.yaw) * Math.min(1, dt * 3)
    // A snarl now and then while they circle
    if ((pack.mode === 'circle' || pack.mode === 'attack') && Math.random() < dt * 0.15) spatialSound(Math.random() < 0.5 ? 'growl' : 'snarl', w.x, 0.6, w.z, { gain: 0.9, rate: 0.9 + Math.random() * 0.3 })
  })
  // ── What you know about it ──
  let near = Infinity, nx = pack.x, nz = pack.z
  for (const w of pack.wolves) if (w.on) { const d = Math.hypot(w.x - playerPos.x, w.z - playerPos.z); if (d < near) { near = d; nx = w.x; nz = w.z } }
  const level = pack.mode === 'attack' ? 3 : pack.mode === 'circle' ? 2 : (pack.mode === 'stalk' && near < 30) ? 2 : near < 48 && pack.mode !== 'scatter' && pack.mode !== 'den' ? 1 : pack.mode === 'stalk' ? 1 : 0
  if (level && near < 60) threats.set('wolves', { kind: 'wolf', x: nx, z: nz, level: level as Threat['level'], pack: n })
  else threats.delete('wolves')
}

// ── The bear of the Hollow ───────────────────────────────────────────────────
const BEAR_HOME = { x: PLACE.hollow.x + 10, z: PLACE.hollow.z + 9 }
const BEAR_TERR = 34
const bear = sim('bear', BEAR_HOME.x, BEAR_HOME.z)
const bearAI = { wx: BEAR_HOME.x, wz: BEAR_HOME.z, wait: 3, cool: 0 }
function updateBear(dt: number) {
  const b = bear
  b.on = !cinematic.active
  b.t += dt
  const pd = Math.hypot(b.x - playerPos.x, b.z - playerPos.z)
  const inTerr = Math.hypot(playerPos.x - BEAR_HOME.x, playerPos.z - BEAR_HOME.z) < BEAR_TERR
  bearAI.cool -= dt
  const M = b.m
  switch (b.mode) {
    case 'idle':
    case 'wander': {
      if (b.mode === 'idle') { stop(b, dt); b.intent = Math.sin(b.t * 0.3) > 0 ? 'eat' : 'idle'; if ((bearAI.wait -= dt) <= 0) { b.mode = 'wander'; const a = Math.random() * 6.28, r = Math.random() * 22; bearAI.wx = BEAR_HOME.x + Math.cos(a) * r; bearAI.wz = BEAR_HOME.z + Math.sin(a) * r } }
      else { if (moveTo(b, bearAI.wx, bearAI.wz, M?.pace('walk') || 1, 2, dt) < 0.8) { b.mode = 'idle'; bearAI.wait = 6 + Math.random() * 10 }; b.intent = gaitIntent(b) }
      if (inTerr && pd < 24 && bearAI.cool <= 0) { b.mode = 'alert'; b.t = 0; spatialSound('roar', b.x, 1.4, b.z, { gain: 1.3 }) }
      break
    }
    case 'alert': {
      // Up on its hind legs to see you better, then a roar
      stop(b, dt, playerPos.x, playerPos.z)
      if (M?.canRear) b.intent = b.t < 1.2 ? 'rearUp' : b.t < 3 ? 'rearing' : 'rearDown'
      else b.intent = 'idle'
      if (b.t > (M?.canRear ? 3 + (M.duration('rearDown') || 1) : 2.5)) {
        if (inTerr && pd < 18) { b.mode = 'charge'; b.t = 0; spatialSound('roar', b.x, 1.2, b.z, { gain: 1.5, rate: 1.1 }) }
        else if (!inTerr || pd > 26) { b.mode = 'wander'; bearAI.cool = 6 }
        else { b.t = 2.6 }
      }
      break
    }
    case 'charge': {
      moveTo(b, playerPos.x, playerPos.z, 6.2, 3.2, dt)
      b.intent = 'run'
      if (pd < 1.9) { hurt(24 + difficulty() * 10, 'mauled by the bear', b.x, b.z); spatialSound('roar', b.x, 1.2, b.z, { gain: 1.2 }); b.mode = 'return'; b.t = 0; bearAI.cool = 14 }
      else if (!inTerr && Math.hypot(playerPos.x - BEAR_HOME.x, playerPos.z - BEAR_HOME.z) > BEAR_TERR + 10) { b.mode = 'return'; b.t = 0; bearAI.cool = 8 }
      else if (b.t > 10) { b.mode = 'return'; b.t = 0; bearAI.cool = 8 }
      break
    }
    case 'return': {
      if (moveTo(b, BEAR_HOME.x, BEAR_HOME.z, M?.pace('walk') || 1.1, 2, dt) < 2) { b.mode = 'idle'; bearAI.wait = 8 }
      b.intent = gaitIntent(b)
      break
    }
    default: b.mode = 'idle'
  }
  const level = b.mode === 'charge' ? 3 : b.mode === 'alert' || (inTerr && pd < 40) ? 2 : pd < 40 ? 1 : 0
  if (level && b.on) threats.set('bear', { kind: 'bear', x: b.x, z: b.z, level: level as Threat['level'] })
  else threats.delete('bear')
}

// ── A sounder of wild boar ───────────────────────────────────────────────────
const sounder = { x: 70, z: 40, wx: 70, wz: 40, t: 0, boars: [0, 1, 2].map((i) => sim(`boar-${i}`, 70 + i * 2, 40 + i)) }
const boarAI = sounder.boars.map(() => ({ ox: (Math.random() - 0.5) * 7, oz: (Math.random() - 0.5) * 7, cdx: 0, cdz: 0, wait: 2 }))
function updateBoars(dt: number, playerVx: number, playerVz: number) {
  const n = 2 + (difficulty() > 0.4 ? 1 : 0)
  sounder.t += dt
  const dark = daylight.fireflies > 0.5
  // The sounder drifts slowly from one rooting place to the next
  if (Math.hypot(sounder.wx - sounder.x, sounder.wz - sounder.z) < 2 || sounder.t > 120) {
    sounder.t = 0
    for (let k = 0; k < 20; k++) {
      const a = Math.random() * 6.28, r = 38 + Math.random() * 80
      const x = WORLD_CENTER.x + Math.cos(a) * r, z = WORLD_CENTER.z + Math.sin(a) * r
      if (inPlaceClearing(x, z, 4) || Math.hypot(x - sounder.x, z - sounder.z) > 60) continue
      sounder.wx = x; sounder.wz = z; break
    }
  }
  if (!dark) {
    const dx = sounder.wx - sounder.x, dz = sounder.wz - sounder.z, d = Math.hypot(dx, dz) || 1
    sounder.x += (dx / d) * Math.min(d, 0.5 * dt); sounder.z += (dz / d) * Math.min(d, 0.5 * dt)
  }
  if (awayFromChalawa()) { sounder.x += (sounder.x - WORLD_CENTER.x) * dt * 0.05; sounder.z += (sounder.z - WORLD_CENTER.z) * dt * 0.05 }
  let worst = 0, wx = 0, wz = 0, wd = Infinity
  sounder.boars.forEach((b, i) => {
    b.on = i < n && !cinematic.active
    if (!b.on) return
    const ai = boarAI[i]
    b.t += dt
    const pd = Math.hypot(b.x - playerPos.x, b.z - playerPos.z)
    // Running straight at it is a threat; walking past at a distance isn't
    const toward = ((b.x - playerPos.x) * playerVx + (b.z - playerPos.z) * playerVz) / Math.max(pd, 0.01)
    const threatened = pd < (dark ? 6 : 8.5) || (pd < 14 && toward > 3)
    switch (b.mode) {
      case 'threat': {
        // Head down, pawing the ground, grunting
        stop(b, dt, playerPos.x, playerPos.z)
        b.intent = 'idle'
        if (b.t > 1.1) {
          b.mode = 'charge'; b.t = 0
          const d = Math.max(pd, 0.01); ai.cdx = (playerPos.x - b.x) / d; ai.cdz = (playerPos.z - b.z) / d
          spatialSound('squeal', b.x, 0.5, b.z, { gain: 1.1 })
        }
        break
      }
      case 'charge': {
        // A straight line through where you were: it doesn't turn
        moveTo(b, b.x + ai.cdx * 6, b.z + ai.cdz * 6, 7.6, 1.2, dt)
        b.intent = 'run'
        if (pd < 1.3) { hurt(13 + difficulty() * 7, 'gored by a boar', b.x, b.z); spatialSound('thud', b.x, 0.4, b.z); b.mode = 'recover'; b.t = 0 }
        else if (b.t > 2.4) { b.mode = 'recover'; b.t = 0 }
        break
      }
      case 'recover': {
        moveTo(b, b.x + ai.cdx * 3, b.z + ai.cdz * 3, 1.3, 2, dt)
        b.intent = gaitIntent(b)
        if (b.t > 2.6) b.mode = threatened ? 'threat' : 'graze'
        b.t > 2.6 && (b.t = 0)
        break
      }
      case 'flee': {
        const ax = b.x - playerPos.x, az = b.z - playerPos.z, ad = Math.hypot(ax, az) || 1
        moveTo(b, b.x + (ax / ad) * 8, b.z + (az / ad) * 8, b.m?.pace('run') || 4.5, 4, dt)
        b.intent = 'run'
        if (pd > 18 || b.t > 6) { b.mode = 'graze'; b.t = 0 }
        break
      }
      default: {
        // Rooting about near the others
        const left = moveTo(b, sounder.x + ai.ox, sounder.z + ai.oz, b.m?.pace('walk') || 1, 2, dt)
        b.intent = left < 0.5 ? (dark ? 'idle' : 'eat') : gaitIntent(b, 'eat')
        if ((ai.wait -= dt) <= 0) { ai.wait = 6 + Math.random() * 8; ai.ox = (Math.random() - 0.5) * 8; ai.oz = (Math.random() - 0.5) * 8 }
        if (threatened && !cinematic.active) {
          // The big one stands its ground; the others run
          if (i === 0) { b.mode = 'threat'; b.t = 0; spatialSound('grunt', b.x, 0.5, b.z, { gain: 1.2 }) }
          else { b.mode = 'flee'; b.t = 0 }
        }
      }
    }
    const lv = b.mode === 'charge' ? 3 : b.mode === 'threat' ? 2 : pd < 26 ? 1 : 0
    if (lv > worst || (lv === worst && pd < wd)) { worst = lv; wx = b.x; wz = b.z; wd = pd }
  })
  if (worst) threats.set('boar', { kind: 'boar', x: wx, z: wz, level: worst as Threat['level'] })
  else threats.delete('boar')
}

// ── Snakes, hidden near the trails ───────────────────────────────────────────
const SEG = 26
interface Snake { lx: number; lz: number; x: number; z: number; yaw: number; mode: 'hidden' | 'warn' | 'strike' | 'slither' | 'cool'; t: number; tx: number; tz: number; rattle: number; spine: Float32Array; coil: number; rise: number }
const snakes: Snake[] = (() => {
  const trail = cairns().filter((c) => { const r = Math.hypot(c.x - WORLD_CENTER.x, c.z - WORLD_CENTER.z); return r > 40 && r < 150 })
  const out: Snake[] = []
  for (let i = 3; i < trail.length && out.length < 6; i += 4) {
    const c = trail[i]
    const a = i * 2.39, x = c.x + Math.cos(a) * 1.8, z = c.z + Math.sin(a) * 1.8
    const spine = new Float32Array(SEG * 2)
    for (let k = 0; k < SEG; k++) { spine[k * 2] = x; spine[k * 2 + 1] = z }
    out.push({ lx: x, lz: z, x, z, yaw: a, mode: 'hidden', t: 0, tx: x, tz: z, rattle: 0, spine, coil: 1, rise: 0 })
  }
  return out
})()
function updateSnakes(dt: number) {
  let worst = 0, wx = 0, wz = 0
  for (const s of snakes) {
    const pd = Math.hypot(s.x - playerPos.x, s.z - playerPos.z)
    if (pd > 40) continue
    s.t += dt
    const facePlayer = () => { s.yaw += wrap(Math.atan2(playerPos.x - s.x, playerPos.z - s.z) - s.yaw) * Math.min(1, dt * 4) }
    switch (s.mode) {
      case 'hidden':
        s.coil += (1 - s.coil) * Math.min(1, dt * 2); s.rise += (0 - s.rise) * Math.min(1, dt * 3)
        if (pd < 4.6) { s.mode = 'warn'; s.t = 0; s.rattle = 0 }
        break
      case 'warn':
        facePlayer()
        s.rise += (1 - s.rise) * Math.min(1, dt * 4)
        if ((s.rattle -= dt) <= 0) { s.rattle = 1.3; spatialSound('rattle', s.x, 0.1, s.z, { gain: 1.1 }) }
        if (pd < 1.8) { s.mode = 'strike'; s.t = 0; spatialSound('hiss', s.x, 0.2, s.z, { gain: 1.2 }) }
        else if (pd > 6.5) { s.mode = 'hidden'; s.t = 0 }
        break
      case 'strike':
        facePlayer()
        if (s.t > 0.2 && s.t - dt <= 0.2 && pd < 2.2) hurt(14 + difficulty() * 6, 'bitten by a snake', s.x, s.z)
        if (s.t > 0.45) {
          // Slips away into the leaves somewhere nearby
          s.mode = 'slither'; s.t = 0
          const a = Math.atan2(s.x - playerPos.x, s.z - playerPos.z) + (Math.random() - 0.5) * 1.2
          s.tx = s.lx + Math.sin(a) * (3 + Math.random() * 4); s.tz = s.lz + Math.cos(a) * (3 + Math.random() * 4)
        }
        break
      case 'slither': {
        s.coil += (0 - s.coil) * Math.min(1, dt * 4); s.rise += (0 - s.rise) * Math.min(1, dt * 4)
        const dx = s.tx - s.x, dz = s.tz - s.z, d = Math.hypot(dx, dz)
        const head = Math.atan2(dx, dz) + Math.sin(s.t * 7) * 0.6        // the S-curve of a moving snake
        s.yaw += wrap(head - s.yaw) * Math.min(1, dt * 6)
        const sp = Math.min(d, 1.6 * dt)
        s.x += Math.sin(s.yaw) * sp; s.z += Math.cos(s.yaw) * sp
        if (d < 0.3 || s.t > 8) { s.mode = 'cool'; s.t = 0 }
        break
      }
      case 'cool':
        s.coil += (1 - s.coil) * Math.min(1, dt * 1.5)
        if (s.t > 9) s.mode = 'hidden'
        break
    }
    // The body follows the head, each piece the same distance behind the one before
    s.spine[0] = s.x; s.spine[1] = s.z
    for (let k = 1; k < SEG; k++) {
      const px = s.spine[(k - 1) * 2], pz = s.spine[(k - 1) * 2 + 1]
      let cx = s.spine[k * 2], cz = s.spine[k * 2 + 1]
      // Coiled: each piece is pulled toward its place in the coil
      if (s.coil > 0.01) {
        const a = s.yaw + Math.PI + k * 0.62, r = 0.05 + k * 0.0105
        const qx = s.x + Math.sin(a) * r - Math.sin(s.yaw) * 0.06, qz = s.z + Math.cos(a) * r - Math.cos(s.yaw) * 0.06
        cx += (qx - cx) * Math.min(1, dt * 5 * s.coil); cz += (qz - cz) * Math.min(1, dt * 5 * s.coil)
      }
      const dx = cx - px, dz = cz - pz, d = Math.hypot(dx, dz) || 1e-4
      const gap = 0.05
      if (s.coil < 0.5 || d > gap * 1.5) { cx = px + (dx / d) * gap; cz = pz + (dz / d) * gap }
      s.spine[k * 2] = cx; s.spine[k * 2 + 1] = cz
    }
    const lv = s.mode === 'strike' ? 3 : s.mode === 'warn' ? 2 : 0
    if (lv > worst) { worst = lv; wx = s.x; wz = s.z }
  }
  if (worst) threats.set('snake', { kind: 'snake', x: wx, z: wz, level: worst as Threat['level'] })
  else threats.delete('snake')
}

function SnakeBodies() {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const geo = useMemo(() => new THREE.SphereGeometry(1, 10, 7), [])
  const mat = useMemo(() => { const m = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 }); m.userData.rfNoLift = true; return m }, [])
  const o = useMemo(() => new THREE.Object3D(), [])
  useEffect(() => {
    const m = mesh.current
    if (!m) return
    // Banded: dark brown and dusty tan, darker head
    const c = new THREE.Color()
    for (let s = 0; s < snakes.length; s++) for (let k = 0; k < SEG; k++) {
      c.set(k < 2 ? '#3a2e1f' : (Math.floor(k / 2) % 2 ? '#6e5b3c' : '#3f3424'))
      m.setColorAt(s * SEG + k, c)
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [])
  const idle = useRef(false)
  useFrame(() => {
    const m = mesh.current
    if (!m) return
    // No snake near you: nothing to move (and nothing to send to the graphics card)
    const any = !cinematic.active && !isFree() && snakes.some((s) => Math.hypot(s.x - playerPos.x, s.z - playerPos.z) < 40)
    if (!any && idle.current) return
    idle.current = !any
    let i = 0
    for (const s of snakes) {
      const near = Math.hypot(s.x - playerPos.x, s.z - playerPos.z) < 40 && !cinematic.active
      for (let k = 0; k < SEG; k++) {
        if (!near) { o.scale.setScalar(0); o.updateMatrix(); m.setMatrixAt(i++, o.matrix); continue }
        const x = s.spine[k * 2], z = s.spine[k * 2 + 1]
        const t = k / (SEG - 1)
        const r = (k === 0 ? 0.034 : 0.04 * (1 - 0.75 * Math.pow(t, 1.4)) + 0.006)
        // The front of it rises up to strike (an S of neck), the rest stays on the ground
        const up = s.rise * Math.max(0, 1 - k / 6) * 0.2 + (s.mode === 'strike' ? Math.max(0, 1 - k / 5) * 0.08 * Math.sin(Math.min(1, s.t / 0.2) * Math.PI) : 0)
        let fx = x, fz = z
        if (s.mode === 'strike' && k < 6) { const l = Math.sin(Math.min(1, s.t / 0.25) * Math.PI) * 0.45 * (1 - k / 6); fx += Math.sin(s.yaw) * l; fz += Math.cos(s.yaw) * l }
        o.position.set(fx, terrainHeight(fx, fz) + r * 0.8 + up + (s.coil > 0.5 ? k * 0.003 : 0), fz)
        o.scale.set(k === 0 ? r * 1.25 : r, r * 0.8, k === 0 ? r * 1.6 : r)
        o.rotation.set(0, s.yaw, 0)
        o.updateMatrix()
        m.setMatrixAt(i++, o.matrix)
      }
    }
    m.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={mesh} args={[geo, mat, snakes.length * SEG]} frustumCulled={false} receiveShadow />
}

// ── One wolf, the bear, a boar: the model following its simulation ──────────
function Beast({ file, b }: { file: string; b: Sim }) {
  const cfg = SPECIES.find((s) => s.file === file)!
  const url = ANIMAL_URLS[file]
  const { scene, animations } = useGLTF(url, false, false, extendLoader)
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const scene3 = useThree((s) => s.scene)
  const root = useRef<THREE.Group>(null)
  const rig = useMemo(() => {
    const model = cloneSkinned(scene) as THREE.Object3D
    model.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true
      m.frustumCulled = false
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.userData.rfNoLift = true
    })
    const holder = new THREE.Group()
    holder.add(model)
    const { head, neck } = headBones(model)
    const fit = fitModel(`${url}|${cfg.size}|${cfg.sizeBy}`, model, holder, animations, cfg.size, cfg.sizeBy, head ?? neck)
    const mixer = new THREE.AnimationMixer(model)
    const motion = new Motion(mixer, animations, cfg.file, fit.heightM, { walk: cfg.walk, run: cfg.run }, fit.freeze)
    return { holder, mixer, motion, len: cfg.sizeBy === 'length' ? cfg.size : cfg.size * 1.02 }
  }, [scene, animations, cfg, url])
  const [shown, setShown] = useState(false)
  useEffect(() => {
    b.m = rig.motion; b.len = rig.len
    let off = false
    void warmObject(gl, rig.holder, camera, scene3).then(() => { if (!off) setShown(true) })
    return () => { off = true; animalBodies.delete(b.id); rig.mixer.stopAllAction() }
  }, [gl, rig, camera, scene3, b])
  const meas = useRef({ px: b.x, pz: b.z, spd: 0, turn: 0, yaw: b.yaw, lod: 0 })
  useFrame((_, rawDt) => {
    const g = root.current
    if (!g) return
    const dt = Math.min(rawDt, 0.05)
    const pd = Math.hypot(b.x - playerPos.x, b.z - playerPos.z)
    g.visible = shown && b.on && pd < DRAW
    if (!g.visible) { animalBodies.delete(b.id); return }
    const M = meas.current
    const moved = Math.hypot(b.x - M.px, b.z - M.pz)
    M.px = b.x; M.pz = b.z
    M.spd += (Math.min(moved / Math.max(dt, 1e-4), 25) - M.spd) * (1 - Math.exp(-9 * dt))
    M.turn += (Math.max(-6, Math.min(6, wrap(b.yaw - M.yaw) / Math.max(dt, 1e-4))) - M.turn) * (1 - Math.exp(-7 * dt))
    M.yaw = b.yaw
    g.position.set(b.x, terrainHeight(b.x, b.z), b.z)
    g.rotation.order = 'YXZ'
    g.rotation.set(0, b.yaw, -Math.max(-0.05, Math.min(0.05, M.turn * M.spd * 0.007)))
    animalBodies.set(b.id, { x: b.x, z: b.z, fx: Math.sin(b.yaw), fz: Math.cos(b.yaw), halfLen: rig.len * 0.42, halfW: Math.max(0.1, rig.len * 0.14) })
    rig.motion.update(dt, b.intent, M.spd, M.turn, b.pace, b.stealth)
    M.lod += dt
    if (pd < 30 || M.lod >= 0.066) { rig.mixer.update(M.lod); M.lod = 0 }
  })
  return <group ref={root} visible={false}><primitive object={rig.holder} /></group>
}

/** Which beasts are near enough to draw (changes rarely, so React re-renders rarely). */
function useNearSet(list: Sim[]) {
  const [, force] = useReducer((n: number) => n + 1, 0)
  const near = useRef(new Set<string>())
  useFrame(() => {
    let changed = false
    for (const b of list) {
      const d = Math.hypot(b.x - playerPos.x, b.z - playerPos.z)
      const n = b.on && (near.current.has(b.id) ? d < DRAW + 15 : d < DRAW)
      if (n !== near.current.has(b.id)) { changed = true; if (n) near.current.add(b.id); else near.current.delete(b.id) }
    }
    if (changed) force()
  })
  return near.current
}

export default function Predators() {
  const last = useRef({ x: playerPos.x, z: playerPos.z, vx: 0, vz: 0 })
  const warnT = useRef(0)
  const lastWarn = useRef<{ kind: string; level: number } | null>(null)
  const prepared = useRef(false)
  const all = useMemo(() => [...pack.wolves, bear, ...sounder.boars], [])
  const near = useNearSet(all)

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    if (!prepared.current) { prepared.current = true; prepareBeastSounds() }
    nearTrunks(0, 0)                         // (builds the tree grid once)
    // Your velocity: boar take it badly when you run at them
    const L = last.current
    const moved = Math.hypot(playerPos.x - L.x, playerPos.z - L.z)
    if (moved < 2) { const k = 1 - Math.exp(-6 * dt); L.vx += ((playerPos.x - L.x) / Math.max(dt, 1e-3) - L.vx) * k; L.vz += ((playerPos.z - L.z) / Math.max(dt, 1e-3) - L.vz) * k }
    L.x = playerPos.x; L.z = playerPos.z
    // Free play: the forest is peaceful. No wolves, bear, boar or snakes.
    if (isFree()) {
      for (const b of all) b.on = false
      if (threats.size) threats.clear()
      if (useThreat.getState().warning) useThreat.getState().set(null)
      return
    }
    updateWolves(dt)
    updateBear(dt)
    updateBoars(dt, L.vx, L.vz)
    updateSnakes(dt)

    // ── The warning on screen: the most urgent threat near you ──
    warnT.current -= dt
    if (warnT.current > 0) return
    warnT.current = 0.25
    let best: Threat | null = null, bestScore = -Infinity, bestD = 0
    for (const t of threats.values()) {
      const d = Math.hypot(t.x - playerPos.x, t.z - playerPos.z)
      const score = t.level * 100 - d
      if (score > bestScore) { bestScore = score; best = t; bestD = d }
    }
    const cur = useThreat.getState().warning
    if (!best || cinematic.active) { if (cur) useThreat.getState().set(null); lastWarn.current = null; return }
    const safeNear = Math.hypot(playerPos.x - (-4.4), playerPos.z - 2.7) < 60
    const w = warningFor(best, bestD, safeNear)
    // A sting when a new danger appears, or one gets worse
    const lw = lastWarn.current
    if (!lw || lw.kind !== w.kind || w.level > lw.level) spatialSound('sting', 0, 0, 0, { flat: true, gain: w.level >= 3 ? 1.2 : 0.8 })
    lastWarn.current = { kind: w.kind, level: w.level }
    if (!cur || cur.kind !== w.kind || cur.level !== w.level || Math.abs(cur.dist - w.dist) > 3 || cur.body !== w.body) useThreat.getState().set(w)
  })

  return (
    <>
      <SnakeBodies />
      {all.map((b) => near.has(b.id) && (
        <Suspense key={b.id} fallback={null}>
          <Beast file={b.id.split('-')[0]} b={b} />
        </Suspense>
      ))}
    </>
  )
}
