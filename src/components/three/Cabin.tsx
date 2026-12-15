import { useSurvival } from '../../world/survival'
import { isFree } from '../../world/mode'
import React, { Suspense, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF, useTexture } from '@react-three/drei'
import * as THREE from 'three'
import { useForestStore } from '../../store/useForestStore'
import { seededRNG } from '../../utils/rng'
import { daylight } from '../../world/timeOfDay'
import { CABIN, CABIN_INNER_FLOOR, CABIN_DOOR, ROCKER } from '../../world/layout'
import { cabinDoor, playerPos, rocker } from '../../world/shared'
import { night as nightEv } from '../../world/night'
import { seasonLook } from '../../world/seasons'
import Decor from './Decor'
import { mergeGeos } from './Tree'

/**
 * Log cabin beside the campfire.
 *
 * Built from real-size logs (16 cm radius, notched corners, cut openings) and
 * dressed with Poly Haven photo-scanned 2K materials:
 *   rough_wood (logs) · roof_slates_02 (wood shingles) · rustic_stone_wall
 *   (foundation, chimney) · weathered_planks (gables, porch, door, frames).
 * Props and lanterns are Poly Haven models. Everything shares ~10 draw calls
 * and only two small point lights, so it stays light on the GPU.
 */

const TEX = '/textures/cabin/'
const LOG_R   = 0.16          // log radius
const COURSE  = 0.27          // vertical spacing of log courses (logs overlap = notched)
const OVER    = 0.25          // how far logs run past the corners
const WALL_TOP = 3.1          // underside of the roof at the eave walls
const PITCH   = THREE.MathUtils.degToRad(33)
const EAVE    = 0.5           // roof overhang past the eave walls
const ROOF_T  = 0.14          // roof thickness
const ROOF_X0 = -7.95, ROOF_X1 = -2.75

// Real-world sizes of one texture repeat (from Poly Haven)
const TILE = { log: 1.0, roof: 3.0, stone: 1.52, plank: 2.0 }

const { x: CX, z: CZ, halfD: HD, halfW: HW, floor: FLOOR } = CABIN
const TAN = Math.tan(PITCH)
const RIDGE_Y = WALL_TOP + HW * TAN // underside of the roof at the ridge

// ── Geometry helpers ─────────────────────────────────────────────────────────
type V3 = [number, number, number]

/** Box with UVs in metres / tile, so textures keep real-world scale on any size. */
function boxGeo(w: number, h: number, d: number, tile: number, off = 0) {
  const g = new THREE.BoxGeometry(w, h, d)
  const uv = g.attributes.uv as THREE.BufferAttribute
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
  for (let f = 0; f < 6; f++)
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k
      uv.setXY(i, uv.getX(i) * dims[f][0] / tile + off, uv.getY(i) * dims[f][1] / tile + off * 0.7)
    }
  return g
}

/**
 * A slightly irregular log lying along +X, centred on the origin.
 * Returns the bark body and two cut end caps (end grain).
 */
function logGeo(len: number, r: number, rng: () => number, radial = 16) {
  const segs = Math.max(2, Math.ceil(len / 0.3))
  const g = new THREE.CylinderGeometry(r, r, len, radial, segs, true)
  const pos = g.attributes.position as THREE.BufferAttribute
  const uv  = g.attributes.uv as THREE.BufferAttribute
  const p1 = rng() * 10, p2 = rng() * 10
  const taper = (rng() - 0.5) * 0.08
  const half = len / 2
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const th = Math.atan2(x, z)
    // Wobble fades out at the cut ends so the caps fit exactly
    const env = THREE.MathUtils.smoothstep(Math.min(half - Math.abs(y), 0.12), 0, 0.12)
    const k = 1 + taper * (y / half) +
      env * (0.035 * Math.sin(th * 3 + p1 + y * 1.3) + 0.018 * Math.sin(th * 7 + p2) + 0.025 * Math.sin(y * 2.1 + p1))
    pos.setXYZ(i, x * k, y, z * k)
  }
  const offU = rng(), offV = rng() * 4
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) * (Math.PI * 2 * r) / TILE.log + offU, uv.getY(i) * len / TILE.log + offV)
  g.computeVertexNormals()
  g.rotateY(rng() * Math.PI * 2)  // roll, so no two logs show the same face
  g.rotateZ(-Math.PI / 2)         // axis Y → X

  const cap = (sign: 1 | -1) => {
    const c = new THREE.CircleGeometry(r * (1 + taper * sign) * 1.01, radial)
    c.rotateZ(rng() * Math.PI * 2)
    c.rotateY(sign * Math.PI / 2)
    c.translate(sign * half, 0, 0)
    return c
  }
  return { body: g, caps: [cap(1), cap(-1)] }
}

const _xAxis = new THREE.Vector3(1, 0, 0)
/** Matrix that places an X-aligned part from a to b. */
function between(a: THREE.Vector3, b: THREE.Vector3) {
  const dir = b.clone().sub(a).normalize()
  const q = new THREE.Quaternion().setFromUnitVectors(_xAxis, dir)
  return new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1))
}

function gableGeo(halfBase: number, yBase: number, yApex: number, thick: number) {
  const s = new THREE.Shape()
  s.moveTo(-halfBase, yBase); s.lineTo(halfBase, yBase); s.lineTo(0, yApex); s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false })
  g.translate(0, 0, -thick / 2)
  const uv = g.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / TILE.plank, uv.getY(i) / TILE.plank)
  return g
}

// ── Procedural textures (end grain, window glow) ─────────────────────────────
function endGrainTexture() {
  const S = 512
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')!
  const rng = seededRNG(77)
  const m = S / 2
  // Weathered sapwood base
  const base = g.createRadialGradient(m, m, 0, m, m, m)
  base.addColorStop(0, '#9a8770'); base.addColorStop(0.7, '#8a765f'); base.addColorStop(0.93, '#6e5d4a'); base.addColorStop(1, '#3b3127')
  g.fillStyle = base; g.fillRect(0, 0, S, S)
  // Growth rings, slightly wobbly
  for (let r = 6; r < m * 0.92; r += 4 + rng() * 6) {
    g.beginPath()
    for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.08) {
      const rr = r * (1 + 0.025 * Math.sin(a * 3 + r * 0.05) + 0.015 * Math.sin(a * 7 + r))
      const x = m + Math.cos(a) * rr, y = m + Math.sin(a) * rr
      a === 0 ? g.moveTo(x, y) : g.lineTo(x, y)
    }
    g.strokeStyle = `rgba(60,44,30,${0.25 + rng() * 0.35})`
    g.lineWidth = 1 + rng() * 1.6
    g.stroke()
  }
  // Drying cracks from the pith
  for (let k = 0; k < 4; k++) {
    const a = rng() * Math.PI * 2
    const len = m * (0.4 + rng() * 0.5)
    g.beginPath(); g.moveTo(m, m)
    for (let t = 0; t <= 1; t += 0.1)
      g.lineTo(m + Math.cos(a + (rng() - 0.5) * 0.08) * len * t, m + Math.sin(a + (rng() - 0.5) * 0.08) * len * t)
    g.strokeStyle = 'rgba(25,18,12,0.85)'; g.lineWidth = 2 + rng() * 2; g.stroke()
  }
  // Grime and weathering speckle
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(${rng() < 0.5 ? '30,24,18' : '170,160,140'},${rng() * 0.12})`
    g.fillRect(rng() * S, rng() * S, 1 + rng() * 3, 1 + rng() * 3)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/** Warm lamplight seen through the glass: brightest low in the middle. */
function windowGlowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 84, 4, 64, 84, 96)
  grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.35, '#d9a066'); grd.addColorStop(1, '#3a2010')
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// ── Building geometry ────────────────────────────────────────────────────────
interface Opening { u0: number; u1: number; y0: number; y1: number; kind: 'door' | 'window'; shutters?: boolean }
interface WallDef { ox: number; oz: number; rotY: number; half: number; base: number; count: number; openings: Opening[] }

// u runs along the wall, w points outward. Front/back walls carry the gables.
const WALLS: WallDef[] = [
  { // front, facing the campfire (+X)
    ox: CX + HD, oz: CZ, rotY: Math.PI / 2, half: HW, base: FLOOR + LOG_R, count: 9,
    openings: [
      { u0: -0.48, u1: 0.48, y0: FLOOR, y1: 2.45, kind: 'door' },
      { u0: 0.9,  u1: 1.7,  y0: 1.25, y1: 2.35, kind: 'window' },
      { u0: -1.7, u1: -0.9, y0: 1.25, y1: 2.35, kind: 'window' },
    ],
  },
  { ox: CX - HD, oz: CZ, rotY: -Math.PI / 2, half: HW, base: FLOOR + LOG_R, count: 9, openings: [] },  // back
  { // south (+Z) — seen from the spawn point
    ox: CX, oz: CZ + HW, rotY: 0, half: HD, base: FLOOR + 0.025, count: 10,
    openings: [{ u0: -0.4, u1: 0.4, y0: 1.25, y1: 2.35, kind: 'window', shutters: true }],
  },
  { // north (−Z), chimney side
    ox: CX, oz: CZ - HW, rotY: Math.PI, half: HD, base: FLOOR + 0.025, count: 10,
    openings: [{ u0: -0.9, u1: -0.1, y0: 1.25, y1: 2.35, kind: 'window', shutters: true }],
  },
]

interface Built {
  logs: THREE.BufferGeometry; caps: THREE.BufferGeometry; planks: THREE.BufferGeometry
  stone: THREE.BufferGeometry; roof: THREE.BufferGeometry; metal: THREE.BufferGeometry
  glass: THREE.BufferGeometry; firewood: THREE.BufferGeometry; firewoodCaps: THREE.BufferGeometry
  doorPlanks: THREE.BufferGeometry; doorMetal: THREE.BufferGeometry; soot: THREE.BufferGeometry; rug: THREE.BufferGeometry
}

// Interior layout (world space)
const TIE_BEAM = { x: -6.0, y: 3.05 }
const FIRE     = { x: -6.85 }
const TABLE    = { x: -4.95, z: 1.5, top: CABIN_INNER_FLOOR + 0.76 }
/** Door hinge: south jamb of the front doorway, at the door's centre plane. */
const DOOR_PIVOT = { x: CX + HD + 0.02, z: CZ + 0.4 }

function buildCabin(): Built {
  const rng = seededRNG(2024)
  const B = {
    logs: [], caps: [], planks: [], stone: [], roof: [], metal: [], glass: [], firewood: [], firewoodCaps: [],
    doorPlanks: [], doorMetal: [], soot: [], rug: [],
  } as
    Record<keyof Built, THREE.BufferGeometry[]>
  const put = (bucket: keyof Built, g: THREE.BufferGeometry, m?: THREE.Matrix4) => { if (m) g.applyMatrix4(m); B[bucket].push(g) }
  const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z)

  const addLog = (m: THREE.Matrix4, len: number, r: number, bucket: 'logs' | 'firewood' = 'logs', radial = 16) => {
    const l = logGeo(len, r, rng, radial)
    put(bucket, l.body, m)
    for (const c of l.caps) put(bucket === 'logs' ? 'caps' : 'firewoodCaps', c, m)
  }
  const logFromTo = (a: V3, b: V3, r: number) => {
    const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b)
    addLog(between(A, Bv), A.distanceTo(Bv), r)
  }

  // ── Log walls with cut openings ───────────────────────────────────────────
  for (const w of WALLS) {
    const wm = new THREE.Matrix4().makeRotationY(w.rotY).setPosition(w.ox, 0, w.oz)
    const local = (m: THREE.Matrix4) => wm.clone().multiply(m)

    // Snap each opening to the log courses it cuts through
    const snapped = w.openings.map((o) => {
      const cut: number[] = []
      for (let i = 0; i < w.count; i++) {
        const yc = w.base + i * COURSE
        if (yc >= o.y0 - 0.001 && yc <= o.y1) cut.push(i)
      }
      const lo = cut[0], hi = cut[cut.length - 1]
      const yBot = o.kind === 'door' && lo === 0 ? FLOOR : w.base + lo * COURSE - COURSE + LOG_R
      const yTop = w.base + hi * COURSE + COURSE - LOG_R
      return { ...o, cut: new Set(cut), yBot, yTop }
    })

    for (let i = 0; i < w.count; i++) {
      const yc = w.base + i * COURSE
      let segs: [number, number][] = [[-w.half - OVER, w.half + OVER]]
      for (const o of snapped) {
        if (!o.cut.has(i)) continue
        segs = segs.flatMap(([a, b]): [number, number][] => {
          if (o.u1 <= a || o.u0 >= b) return [[a, b]]
          const out: [number, number][] = []
          if (o.u0 > a) out.push([a, o.u0])
          if (o.u1 < b) out.push([o.u1, b])
          return out
        })
      }
      for (const [a, b] of segs) if (b - a > 0.05) addLog(local(at((a + b) / 2, yc, 0)), b - a, LOG_R)
    }

    // Frames, door, glass, shutters
    const D = LOG_R * 2 + 0.06 // frame depth through the wall
    for (const o of snapped) {
      const width = o.u1 - o.u0, h = o.yTop - o.yBot, uc = (o.u0 + o.u1) / 2
      put('planks', boxGeo(0.08, h, D, TILE.plank, rng()), local(at(o.u0 + 0.04, o.yBot + h / 2, 0)))
      put('planks', boxGeo(0.08, h, D, TILE.plank, rng()), local(at(o.u1 - 0.04, o.yBot + h / 2, 0)))
      put('planks', boxGeo(width + 0.12, 0.09, D + 0.02, TILE.plank, rng()), local(at(uc, o.yTop - 0.045, 0)))
      const cu0 = o.u0 + 0.08, cu1 = o.u1 - 0.08, cw = cu1 - cu0
      const cy0 = o.kind === 'window' ? o.yBot + 0.06 : o.yBot
      const cy1 = o.yTop - 0.09, ch = cy1 - cy0, cyc = (cy0 + cy1) / 2

      if (o.kind === 'window') {
        // Sill sticks out a little, like a real one
        put('planks', boxGeo(width + 0.16, 0.06, D + 0.08, TILE.plank, rng()), local(at(uc, o.yBot + 0.03, 0.04)))
        const pane = new THREE.PlaneGeometry(cw, ch)
        put('glass', pane, local(at(uc, cyc, 0.02)))
        // Muntins: a cross of thin bars
        put('planks', boxGeo(0.035, ch, 0.05, TILE.plank, rng()), local(at(uc, cyc, 0.04)))
        put('planks', boxGeo(cw, 0.035, 0.05, TILE.plank, rng()), local(at(uc, cyc, 0.04)))
        if (o.shutters) {
          const sw = width / 2 + 0.01, sh = h + 0.06
          for (const s of [-1, 1]) {
            const su = s < 0 ? o.u0 - sw / 2 - 0.015 : o.u1 + sw / 2 + 0.015
            put('planks', boxGeo(sw, sh, 0.035, TILE.plank, rng()), local(at(su, o.yBot + h / 2, LOG_R + 0.03)))
            for (const by of [0.22, h - 0.22])
              put('planks', boxGeo(sw - 0.04, 0.07, 0.025, TILE.plank, rng()), local(at(su, o.yBot + by, LOG_R + 0.06)))
            put('metal', new THREE.BoxGeometry(0.16, 0.025, 0.01), local(at(s < 0 ? o.u0 - 0.06 : o.u1 + 0.06, o.yBot + 0.22, LOG_R + 0.075)))
          }
        }
      } else {
        // Plank door, recessed in the opening, with ledges, brace, strap hinges and ring pulls.
        // Built in its own buckets so it can swing on the hinge (see DOOR_PIVOT).
        put('doorPlanks', boxGeo(cw - 0.01, ch - 0.01, 0.06, TILE.plank, rng()), local(at(uc, cyc, 0.02)))
        const ly0 = cy0 + 0.32, ly1 = cy1 - 0.32
        for (const side of [1, -1]) {
          const lw = 0.02 + side * 0.045   // ledges on both faces
          for (const ly of [ly0, ly1]) put('doorPlanks', boxGeo(cw - 0.04, 0.12, 0.03, TILE.plank, rng()), local(at(uc, ly, lw)))
          const a = new THREE.Vector3(cu0 + 0.1, ly0 + 0.06, lw), b = new THREE.Vector3(cu1 - 0.1, ly1 - 0.06, lw)
          put('doorPlanks', boxGeo(a.distanceTo(b), 0.1, 0.03, TILE.plank, rng()), local(between(a, b)))
          const ring = new THREE.TorusGeometry(0.045, 0.008, 8, 20)
          put('doorMetal', ring, local(at(cu1 - 0.12, cy0 + 1.0, 0.02 + side * 0.07)))
          put('doorMetal', new THREE.CylinderGeometry(0.025, 0.025, 0.012, 12).rotateX(Math.PI / 2), local(at(cu1 - 0.12, cy0 + 1.045, 0.02 + side * 0.065)))
        }
        for (const ly of [ly0, ly1]) put('doorMetal', new THREE.BoxGeometry(0.38, 0.045, 0.012), local(at(cu0 + 0.19, ly, 0.086)))
        // Worn threshold board
        put('planks', boxGeo(width, 0.04, D, TILE.plank, rng()), local(at(uc, FLOOR, 0)))
      }
    }
  }

  // ── Gables (vertical boards) on the front and back walls ──────────────────
  const gBase = 2.85
  const gHalf = (RIDGE_Y - gBase) / TAN - 0.03
  for (const w of [WALLS[0], WALLS[1]]) {
    const wm = new THREE.Matrix4().makeRotationY(w.rotY).setPosition(w.ox, 0, w.oz)
    put('planks', gableGeo(gHalf, gBase, RIDGE_Y - 0.02, 0.09), wm)
  }

  // ── Stone foundation ──────────────────────────────────────────────────────
  put('stone', boxGeo(3.5, 0.5, 5.0, TILE.stone), at(CX - 0.05, FLOOR - 0.25, CZ))

  // ── Roof: two shingled slabs, plank ceiling, barge boards, fascia, ridge ──
  const L = (HW + EAVE) / Math.cos(PITCH) + 0.02
  const RX = ROOF_X1 - ROOF_X0, RXc = (ROOF_X0 + ROOF_X1) / 2
  for (const side of [1, -1]) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(side * PITCH, 0, 0))
    const d = new THREE.Vector3(0, -Math.sin(PITCH), side * Math.cos(PITCH))   // down the slope
    const n = new THREE.Vector3(0, Math.cos(PITCH), side * Math.sin(PITCH))    // out of the roof
    const P0 = new THREE.Vector3(RXc, RIDGE_Y, CZ)
    const place = (along: number, out: number, dx = 0) =>
      new THREE.Matrix4().compose(P0.clone().addScaledVector(d, along).addScaledVector(n, out).add(new THREE.Vector3(dx, 0, 0)), q, new THREE.Vector3(1, 1, 1))
    put('roof', boxGeo(RX, ROOF_T, L, TILE.roof), place(L / 2, ROOF_T / 2))
    put('planks', boxGeo(RX - 0.02, 0.02, L - 0.02, TILE.plank, rng()), place(L / 2, -0.011))
    for (const e of [-1, 1]) put('planks', boxGeo(0.05, ROOF_T + 0.12, L + 0.04, TILE.plank, rng()), place(L / 2, ROOF_T / 2 - 0.03, e * (RX / 2 + 0.025)))
    put('planks', boxGeo(RX + 0.1, ROOF_T + 0.1, 0.04, TILE.plank, rng()), place(L + 0.02, ROOF_T / 2 - 0.03))
  }
  logFromTo([ROOF_X0 - 0.03, RIDGE_Y + ROOF_T / Math.cos(PITCH) - 0.02, CZ], [ROOF_X1 + 0.03, RIDGE_Y + ROOF_T / Math.cos(PITCH) - 0.02, CZ], 0.085)

  // ── Porch: deck, step, posts, beam, knee braces, rails, gable ─────────────
  const P = CABIN.porch
  put('planks', boxGeo(P.x1 - P.x0, P.top - 0.02, P.z1 - P.z0, TILE.plank, 0.3), at((P.x0 + P.x1) / 2, (P.top + 0.02) / 2, CZ))
  put('planks', boxGeo(CABIN.step.x1 - P.x1, CABIN.step.top, P.z1 - P.z0, TILE.plank, 0.6), at((P.x1 + CABIN.step.x1) / 2, CABIN.step.top / 2, CZ))
  const PX = -3.05, BEAM_Y = 3.0
  for (const pz of [0.42, 4.98]) {
    logFromTo([PX, P.top, pz], [PX, BEAM_Y + 0.05, pz], 0.1)
    const s = pz < CZ ? 1 : -1
    logFromTo([PX, BEAM_Y - 0.45, pz], [PX, BEAM_Y - 0.05, pz + s * 0.45], 0.045)    // knee brace
    const wx = CX + HD + LOG_R
    logFromTo([wx, 1.37, pz], [PX, 1.37, pz], 0.045)                                 // top rail
    logFromTo([wx, 0.62, pz], [PX, 0.62, pz], 0.04)                                  // bottom rail
    for (let k = 1; k <= 3; k++) {
      const bx = wx + ((PX - wx) * k) / 4
      logFromTo([bx, P.top, pz], [bx, 1.37, pz], 0.028)                             // balusters
    }
  }
  logFromTo([PX, BEAM_Y, 0.18], [PX, BEAM_Y, 5.22], 0.11)                             // front beam
  const pgBase = BEAM_Y + 0.08
  put('planks', gableGeo((RIDGE_Y - pgBase) / TAN - 0.03, pgBase, RIDGE_Y - 0.02, 0.06),
    new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(PX, 0, CZ))

  // ── Stone chimney on the north wall ───────────────────────────────────────
  const chX = -6.95, chZ = -0.17
  put('stone', boxGeo(0.9, 3.35, 0.75, TILE.stone, 0.2), at(chX, 1.65, chZ))
  put('stone', boxGeo(0.8, 0.14, 0.68, TILE.stone, 0.5), at(chX, 3.36, chZ))
  put('stone', boxGeo(0.6, 2.1, 0.55, TILE.stone, 0.8), at(chX, 4.38, chZ))
  put('stone', boxGeo(0.72, 0.08, 0.66, TILE.stone, 0.1), at(chX, 5.47, chZ))
  put('metal', new THREE.BoxGeometry(0.34, 0.012, 0.28), at(chX, 5.515, chZ))

  // ── Lantern brackets (wrought iron) ───────────────────────────────────────
  const fx = CX + HD + LOG_R  // front wall face
  const sz = CZ + HW + LOG_R  // south wall face
  put('metal', new THREE.BoxGeometry(0.02, 0.22, 0.06), at(fx + 0.01, 2.3, 2.0))
  put('metal', new THREE.BoxGeometry(0.3, 0.018, 0.018), at(fx + 0.15, 2.38, 2.0))
  put('metal', new THREE.BoxGeometry(0.06, 0.22, 0.02), at(-4.95, 2.3, sz + 0.01))
  put('metal', new THREE.BoxGeometry(0.018, 0.018, 0.3), at(-4.95, 2.38, sz + 0.15))
  for (const [a, b] of [[[fx, 2.22, 2.0], [fx + 0.22, 2.37, 2.0]], [[-4.95, 2.22, sz], [-4.95, 2.37, sz + 0.22]]] as [V3, V3][]) {
    const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b)
    put('metal', new THREE.BoxGeometry(A.distanceTo(Bv), 0.014, 0.014), between(A, Bv))
  }

  // ── Woodpile under the south eave ─────────────────────────────────────────
  const wz = sz + 0.33
  for (const rz of [wz - 0.15, wz + 0.15]) logFromTo([-6.95, 0.05, rz], [-5.0, 0.05, rz], 0.05)
  for (let row = 0; row < 7; row++) {
    const y = 0.17 + row * 0.13
    const shift = (row % 2) * 0.07
    for (let x = -6.85 + shift; x < -5.1; x += 0.14 + rng() * 0.02) {
      const r = 0.055 + rng() * 0.025
      const len = 0.36 + rng() * 0.08
      const m = new THREE.Matrix4().makeRotationY(Math.PI / 2 + (rng() - 0.5) * 0.08)
        .setPosition(x, y + (rng() - 0.5) * 0.02, wz + (rng() - 0.5) * 0.05)
      addLog(m, len, r, 'firewood', 12)
    }
  }

  // ════ Interior ═══════════════════════════════════════════════════════════
  const IF = CABIN_INNER_FLOOR
  // Plank floor over the stone
  put('planks', boxGeo(2 * HD - 0.3, 0.03, 2 * HW - 0.3, TILE.plank, 0.45), at(CX, IF - 0.015, CZ))
  // Top plates close the gap between the last log and the sloping roof on the eave walls
  for (const w of [WALLS[2], WALLS[3]]) {
    const wm = new THREE.Matrix4().makeRotationY(w.rotY).setPosition(w.ox, 0, w.oz)
    put('planks', boxGeo(2 * HD - 2 * LOG_R, 0.22, 0.05, TILE.plank, rng()), wm.clone().multiply(at(0, 3.08, -(LOG_R - 0.04))))
  }
  // Tie beam across the room — the ceiling lantern hangs from it
  logFromTo([TIE_BEAM.x, TIE_BEAM.y, CZ - HW + 0.1], [TIE_BEAM.x, TIE_BEAM.y, CZ + HW - 0.1], 0.1)

  // Stone fireplace in the chimney corner, with a plank mantel
  const FX = FIRE.x, WZ = CZ - HW + LOG_R   // inner face of the north wall
  put('stone', boxGeo(1.5, 0.08, 0.8, TILE.stone, 0.3), at(FX, IF + 0.04, WZ + 0.4))                 // hearth
  for (const s of [-1, 1]) put('stone', boxGeo(0.32, 1.05, 0.55, TILE.stone, 0.4 + s * 0.2), at(FX + s * 0.56, IF + 0.08 + 0.525, WZ + 0.275))
  put('soot', boxGeo(0.8, 1.05, 0.06, TILE.stone), at(FX, IF + 0.08 + 0.525, WZ + 0.03))             // sooty back
  put('soot', boxGeo(0.8, 0.006, 0.5, TILE.stone), at(FX, IF + 0.083, WZ + 0.3))                     // ash bed
  put('stone', boxGeo(1.44, 0.24, 0.57, TILE.stone, 0.7), at(FX, IF + 1.13 + 0.12, WZ + 0.285))      // lintel
  put('planks', boxGeo(1.7, 0.07, 0.32, TILE.plank, 0.2), at(FX, IF + 1.405, WZ + 0.3))              // mantel
  put('stone', boxGeo(1.1, 3.2 - (IF + 1.37), 0.4, TILE.stone, 0.9), at(FX, (IF + 1.37 + 3.2) / 2, WZ + 0.2)) // chimney breast
  // Logs burning on the grate
  for (const [a, b, r] of [
    [[FX - 0.3, IF + 0.14, WZ + 0.28], [FX + 0.3, IF + 0.14, WZ + 0.36], 0.06],
    [[FX - 0.28, IF + 0.15, WZ + 0.46], [FX + 0.26, IF + 0.13, WZ + 0.4], 0.055],
    [[FX - 0.1, IF + 0.26, WZ + 0.3], [FX + 0.16, IF + 0.22, WZ + 0.48], 0.05],
  ] as [V3, V3, number][]) {
    const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b)
    addLog(between(A, Bv), A.distanceTo(Bv), r, 'firewood', 12)
  }

  // Heavy plank table under the front window
  const T = TABLE
  put('planks', boxGeo(0.72, 0.06, 1.12, TILE.plank, 0.15), at(T.x, T.top - 0.03, T.z))
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    put('planks', boxGeo(0.07, T.top - 0.06 - IF, 0.07, TILE.plank, rng()), at(T.x + sx * 0.28, (IF + T.top - 0.06) / 2, T.z + sz * 0.46))
  for (const sx of [-1, 1]) put('planks', boxGeo(0.04, 0.08, 0.92, TILE.plank, rng()), at(T.x + sx * 0.28, IF + 0.18, T.z))
  put('planks', boxGeo(0.5, 0.08, 0.04, TILE.plank, rng()), at(T.x, T.top - 0.1, T.z - 0.46))
  put('planks', boxGeo(0.5, 0.08, 0.04, TILE.plank, rng()), at(T.x, T.top - 0.1, T.z + 0.46))

  // Wool rug in the middle of the room
  put('rug', boxGeo(1.5, 0.012, 2.1, 1.2), at(-5.6, IF + 0.006, 2.9))

  const merged = {} as Built
  for (const k of Object.keys(B) as (keyof Built)[]) merged[k] = mergeGeos(B[k])
  // The door swings about its hinge
  merged.doorPlanks.translate(-DOOR_PIVOT.x, 0, -DOOR_PIVOT.z)
  merged.doorMetal.translate(-DOOR_PIVOT.x, 0, -DOOR_PIVOT.z)
  for (const k of Object.keys(merged) as (keyof Built)[]) merged[k].computeBoundingSphere()
  return merged
}

// ── Materials ────────────────────────────────────────────────────────────────
function useScan(name: string, gl: THREE.WebGLRenderer, tint = '#ffffff') {
  const [map, normalMap, roughnessMap] = useTexture([`${TEX}${name}_diff.jpg`, `${TEX}${name}_nor.jpg`, `${TEX}${name}_rough.jpg`])
  return useMemo(() => {
    const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy())
    for (const t of [map, normalMap, roughnessMap]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.anisotropy = aniso
      t.needsUpdate = true
    }
    map.colorSpace = THREE.SRGBColorSpace
    const m = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, color: tint, roughness: 1 })
    m.userData.rfNoLift = true
    return m
  }, [map, normalMap, roughnessMap, gl, tint])
}

const WARM = new THREE.Color('#ffb15a')

function CabinBuilding() {
  const gl = useThree((s) => s.gl)
  const geo = useMemo(buildCabin, [])

  const logMat   = useScan('rough_wood', gl, '#e6d6c2')
  const roofBase = useScan('roof_slates_02', gl, '#d8cbbb')
  // Winter: snow settles on the shingles (only on faces that look up)
  const roofMat = useMemo(() => {
    const m = roofBase
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uSnow = seasonLook.snow
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vRfUp;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvRfUp = normalize(mat3(modelMatrix) * objectNormal).y;')
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uSnow;\nvarying float vRfUp;')
        .replace('#include <map_fragment>', `#include <map_fragment>
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.91, 0.96), uSnow * smoothstep(0.55, 0.8, vRfUp) * 0.9);`)
    }
    m.customProgramCacheKey = () => 'rf-roof-snow'
    m.needsUpdate = true
    return m
  }, [roofBase])
  const stoneMat = useScan('rustic_stone_wall', gl, '#c9c2b8')
  const plankMat = useScan('weathered_planks', gl, '#f2e6d8')

  const rugMat   = useScan('dirty_carpet', gl, '#b9a48c')

  const mats = useMemo(() => {
    const cap = new THREE.MeshStandardMaterial({ map: endGrainTexture(), roughness: 0.92, color: '#d8ccbc' })
    const fwCap = new THREE.MeshStandardMaterial({ map: cap.map, roughness: 0.9, color: '#f0e2cc' })
    const metal = new THREE.MeshStandardMaterial({ color: '#25211d', metalness: 0.85, roughness: 0.55 })
    // Old window glass: mostly clear, a faint green-grey tint and a soft sheen. You see the room through it.
    const glass = new THREE.MeshStandardMaterial({
      color: '#a9b8b0', roughness: 0.04, metalness: 0.0,
      transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide,
      emissive: WARM, emissiveMap: windowGlowTexture(), emissiveIntensity: 0,
    })
    const soot = new THREE.MeshStandardMaterial({ color: '#141110', roughness: 1 })
    for (const m of [cap, fwCap, metal, glass, soot]) m.userData.rfNoLift = true
    return { cap, fwCap, metal, glass, soot }
  }, [])

  const door = useRef<THREE.Group>(null)

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const night = daylight.fireflies
    const t = state.clock.elapsedTime
    // Just a hint of the warm room behind the glass at night
    mats.glass.emissiveIntensity = 0.05 * night * (1 + Math.sin(t * 7.3) * 0.05)

    // The door opens only when you press E by it (and stays open until you press E again).
    // It can also be pushed slightly ajar from outside, unless it's bolted.
    const target = cabinDoor.want ? 1 : cabinDoor.ajar
    cabinDoor.open += (target - cabinDoor.open) * (1 - Math.exp(-(target > cabinDoor.open ? 2.6 : 3.0) * dt))
    // Knocking from outside rattles it in its frame
    const rattle = nightEv.knock > 0.01 ? Math.sin(t * 47) * 0.012 * Math.min(1, nightEv.knock) * (1 - cabinDoor.open) : 0
    nightEv.knock *= Math.exp(-5 * dt)
    if (door.current) door.current.rotation.y = THREE.MathUtils.smoothstep(cabinDoor.open, 0, 1) * 1.6 + rattle
  })

  return (
    <group>
      <group ref={door} position={[DOOR_PIVOT.x, 0, DOOR_PIVOT.z]}>
        <mesh geometry={geo.doorPlanks} material={plankMat} castShadow receiveShadow />
        <mesh geometry={geo.doorMetal} material={mats.metal} castShadow />
      </group>
      <mesh geometry={geo.soot} material={mats.soot} receiveShadow />
      <mesh geometry={geo.rug} material={rugMat} receiveShadow />
      <FireplaceFire />
      <mesh geometry={geo.logs} material={logMat} castShadow receiveShadow />
      <mesh geometry={geo.caps} material={mats.cap} castShadow receiveShadow />
      <mesh geometry={geo.planks} material={plankMat} castShadow receiveShadow />
      <mesh geometry={geo.stone} material={stoneMat} castShadow receiveShadow />
      <mesh geometry={geo.roof} material={roofMat} castShadow receiveShadow />
      <mesh geometry={geo.metal} material={mats.metal} castShadow />
      <mesh geometry={geo.glass} material={mats.glass} renderOrder={1} />
      <mesh geometry={geo.firewood} material={logMat} castShadow receiveShadow />
      <mesh geometry={geo.firewoodCaps} material={mats.fwCap} castShadow receiveShadow />
    </group>
  )
}

// ── Fire in the fireplace ────────────────────────────────────────────────────
function FireplaceFire() {
  const light = useRef<THREE.PointLight>(null)
  const flames = useRef<(THREE.Mesh | null)[]>([])
  const glow = useRef<THREE.Mesh>(null)

  const { parts, mats, glowMat } = useMemo(() => {
    const rng = seededRNG(31)
    const mk = (color: string, opacity: number) => {
      const m = new THREE.MeshBasicMaterial({
        color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide, toneMapped: false,
      })
      m.userData.rfNoLift = true
      return m
    }
    const mats = [mk('#ff5a14', 0.55), mk('#ff9a2e', 0.6), mk('#ffd27a', 0.7)]
    const parts = Array.from({ length: 7 }, (_, i) => {
      const h = 0.22 + rng() * 0.2
      const r = 0.05 + rng() * 0.04
      const g = new THREE.ConeGeometry(r, h, 7, 3, true)
      g.translate(0, h / 2, 0)
      const pos = g.attributes.position as THREE.BufferAttribute
      for (let k = 0; k < pos.count; k++) {
        const t = pos.getY(k) / h
        pos.setX(k, pos.getX(k) + (rng() - 0.5) * r * 0.5 * t)
        pos.setZ(k, pos.getZ(k) + (rng() - 0.5) * r * 0.5 * t)
      }
      return {
        geo: g, mat: i % 3,
        x: (rng() - 0.5) * 0.42, z: (rng() - 0.5) * 0.14,
        speed: 5 + rng() * 5, phase: rng() * 10,
      }
    })
    const glowMat = mk('#ff6a1a', 0.5)
    return { parts, mats, glowMat }
  }, [])

  const WZ = CZ - HW + LOG_R
  const base: V3 = [FIRE.x, CABIN_INNER_FLOOR + 0.16, WZ + 0.38]
  // Burns only while it has firewood (feed it at the hearth, E); dies down to embers, then cold
  const lit = useRef(useSurvival.getState().fuel > 0 ? 1 : 0)

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime
    const energy = useForestStore.getState().energy
    const fuel = isFree() ? 9 : useSurvival.getState().fuel
    lit.current += ((fuel > 0 ? Math.min(1, 0.35 + fuel / 3) : 0) - lit.current) * Math.min(1, dt * 0.8)
    const L = lit.current
    parts.forEach((p, i) => {
      const m = flames.current[i]
      if (!m) return
      m.visible = L > 0.04
      m.scale.set(
        (0.85 + Math.sin(t * p.speed + p.phase) * 0.15) * L,
        (0.75 + Math.sin(t * p.speed * 1.3 + p.phase * 2) * 0.25 + energy * 0.2) * L,
        (0.85 + Math.cos(t * p.speed * 0.9 + p.phase) * 0.15) * L,
      )
      m.rotation.y = t * 0.6 + p.phase
    })
    const flick = 1 + Math.sin(t * 8.1) * 0.12 + Math.sin(t * 14.7) * 0.08 + Math.sin(t * 23.3) * 0.05
    if (light.current) light.current.intensity = (1.5 + energy * 0.6) * flick * L
    if (glow.current) (glow.current.material as THREE.MeshBasicMaterial).opacity = (0.06 + 0.34 * L) * flick
  })

  return (
    <group position={base}>
      {parts.map((p, i) => (
        <mesh key={i} ref={(m) => { flames.current[i] = m }} geometry={p.geo} material={mats[p.mat]} position={[p.x, 0, p.z]} />
      ))}
      {/* Glowing embers under the logs */}
      <mesh ref={glow} material={glowMat} position={[0, -0.075, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.7, 0.4]} />
      </mesh>
      {/* Lights the room; kept short-range so it doesn't spill far outside */}
      <pointLight ref={light} color="#ff8a3d" position={[0, 0.35, 0.35]} distance={5} decay={2} intensity={1.6} />
    </group>
  )
}

// ── Hanging lanterns (Poly Haven Lantern_01) ─────────────────────────────────
const LANTERN_URL = '/models/Lantern_01/Lantern_01.gltf'
const LANTERN_H = 0.294
const LANTERN_SCALE = 1.2

interface LanternSpot { pos: V3; chain: number; sway: number }
const LANTERNS: LanternSpot[] = [
  { pos: [-3.05, 2.89, 1.3],  chain: 0.26, sway: 1 },     // porch beam, north
  { pos: [-3.05, 2.89, 4.1],  chain: 0.26, sway: 1 },     // porch beam, south
  { pos: [CX + HD + LOG_R + 0.28, 2.38, 2.0], chain: 0.06, sway: 0.5 },     // bracket by the door
  { pos: [-4.95, 2.38, CZ + HW + LOG_R + 0.28], chain: 0.06, sway: 0.5 },   // bracket on the south wall
  { pos: [TIE_BEAM.x, TIE_BEAM.y - 0.1, 2.75], chain: 0.32, sway: 0.25 },    // inside, from the tie beam
  { pos: [TABLE.x + 0.12, TABLE.top + LANTERN_H * LANTERN_SCALE, TABLE.z + 0.25], chain: 0, sway: 0 }, // on the table
]

function useLanternParts() {
  const { scene } = useGLTF(LANTERN_URL)
  return useMemo(() => {
    let brassGeo: THREE.BufferGeometry | null = null
    let glassGeo: THREE.BufferGeometry | null = null
    let src: THREE.MeshStandardMaterial | null = null
    scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const mat = m.material as THREE.MeshStandardMaterial
      if (mat.name.toLowerCase().includes('glass')) glassGeo = m.geometry
      else { brassGeo = m.geometry; src = mat }
    })
    // Plain standard material: the original uses transmission, which costs a full extra scene render.
    const s = src as THREE.MeshStandardMaterial | null
    const brass = new THREE.MeshStandardMaterial({
      map: s?.map ?? null, normalMap: s?.normalMap ?? null,
      roughnessMap: s?.roughnessMap ?? null, metalnessMap: s?.metalnessMap ?? null, aoMap: s?.aoMap ?? null,
      metalness: 1, roughness: 1,
    })
    brass.userData.rfNoLift = true
    return { brassGeo: brassGeo!, glassGeo: glassGeo!, brass }
  }, [scene])
}

function Lanterns() {
  const parts = useLanternParts()
  const swing = useRef<(THREE.Group | null)[]>([])
  const porchLight = useRef<THREE.PointLight>(null)
  const sideLight = useRef<THREE.PointLight>(null)

  const { glassMats, flameMat, chainMat, flameGeo, chainGeo } = useMemo(() => {
    const glassMats = LANTERNS.map(() => {
      const m = new THREE.MeshStandardMaterial({
        color: '#ffe2b0', emissive: WARM.clone(), emissiveIntensity: 1.5,
        roughness: 0.08, transparent: true, opacity: 0.82, depthWrite: false,
      })
      m.userData.rfNoLift = true
      return m
    })
    const flameMat = new THREE.MeshBasicMaterial({ color: '#ffd890', toneMapped: false })
    flameMat.userData.rfNoLift = true
    const chainMat = new THREE.MeshStandardMaterial({ color: '#2a2520', metalness: 0.9, roughness: 0.5 })
    chainMat.userData.rfNoLift = true
    const flameGeo = new THREE.SphereGeometry(1, 10, 8)
    flameGeo.scale(0.007, 0.018, 0.007)
    const chainGeo = new THREE.CylinderGeometry(0.004, 0.004, 1, 6)
    chainGeo.translate(0, -0.5, 0)
    return { glassMats, flameMat, chainMat, flameGeo, chainGeo }
  }, [])

  const tint = useMemo(() => new THREE.Color(), [])
  const zoneCol = useMemo(() => new THREE.Color(), [])

  useFrame((state) => {
    const t = state.clock.elapsedTime
    const { energy, lanternColor } = useForestStore.getState()
    const night = daylight.fireflies
    // Warm oil flame, nudged toward the zone's lantern colour
    tint.copy(WARM).lerp(zoneCol.set(lanternColor), 0.22)
    const base = 0.35 + 2.4 * night + energy * 0.5
    LANTERNS.forEach((l, i) => {
      const g = swing.current[i]
      if (g) {
        const a = (0.035 + energy * 0.03) * l.sway
        g.rotation.z = Math.sin(t * 1.25 + i * 1.7) * a
        g.rotation.x = Math.sin(t * 0.9 + i * 2.3) * a * 0.6
      }
      const flick = 1 + Math.sin(t * 11 + i * 3) * 0.06 + Math.sin(t * 23.7 + i) * 0.04
      glassMats[i].emissive.copy(tint)
      glassMats[i].emissiveIntensity = base * flick
    })
    const flick = 1 + Math.sin(t * 9.7) * 0.07 + Math.sin(t * 17.3) * 0.04
    if (porchLight.current) {
      porchLight.current.color.copy(tint)
      porchLight.current.intensity = (0.15 + 2.6 * night + energy * 0.5) * flick
    }
    if (sideLight.current) {
      sideLight.current.color.copy(tint)
      sideLight.current.intensity = (0.08 + 1.4 * night + energy * 0.3) * flick
    }
  })

  return (
    <group>
      {LANTERNS.map((l, i) => (
        <group key={i} position={l.pos}>
          <group ref={(g) => { swing.current[i] = g }}>
            {l.chain > 0 && <mesh geometry={chainGeo} material={chainMat} scale={[1, l.chain, 1]} />}
            <group position={[0, -l.chain - LANTERN_H * LANTERN_SCALE, 0]} scale={LANTERN_SCALE}>
              <mesh geometry={parts.brassGeo} material={parts.brass} castShadow />
              <mesh geometry={parts.glassGeo} material={glassMats[i]} renderOrder={2} />
              <mesh geometry={flameGeo} material={flameMat} position={[0, 0.094, 0]} />
            </group>
          </group>
        </group>
      ))}
      <pointLight ref={porchLight} position={[-3.45, 2.3, 2.7]} distance={9} decay={2} intensity={2} />
      <pointLight ref={sideLight} position={[-4.95, 2.0, 5.65]} distance={6} decay={2} intensity={1} />
    </group>
  )
}

// ── Poly Haven props: rocking chair, barrel, crate ───────────────────────────
function Prop({ url, position, rotY = 0, scale = 1 }: { url: string; position: V3; rotY?: number; scale?: number }) {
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

/**
 * Rocking chair on the porch. Its runners touch the deck around local z ≈ 0.16;
 * it tilts about that point by `rocker.angle` (set while the player sits in it).
 */
const RUNNER_LIFT = 0.1016   // the model's lowest point sits this far above its origin
const RUNNER_PIVOT_Z = 0.16
function RockingChair() {
  const tilt = useRef<THREE.Group>(null)
  useFrame(() => { if (tilt.current) tilt.current.rotation.x = rocker.angle })
  return (
    <group position={[ROCKER.x, CABIN.porch.top, ROCKER.z]} rotation={[0, ROCKER.rotY, 0]}>
      <group position={[0, 0, RUNNER_PIVOT_Z]}>
        <group ref={tilt}>
          <Prop url="/models/Rockingchair_01/Rockingchair_01.gltf" position={[0, -RUNNER_LIFT, -RUNNER_PIVOT_Z]} />
        </group>
      </group>
    </group>
  )
}

export default function Cabin() {
  const IF = CABIN_INNER_FLOOR
  return (
    <Suspense fallback={null}>
      <CabinBuilding />
      <Lanterns />
      <RockingChair />
      <Prop url="/models/wine_barrel_01/wine_barrel_01.gltf" position={[-7.55, 0, 5.72]} rotY={0.6} />
      <Prop url="/models/wooden_crate_02/wooden_crate_02.gltf" position={[-5.6, 0, -0.35]} rotY={Math.PI / 2 + 0.08} />
      {/* Inside */}
      <Prop url="/models/vintage_day_bed/vintage_day_bed.gltf" position={[-6.95, IF, 3.75]} rotY={Math.PI / 2} />
      <Prop url="/models/wooden_bookshelf_worn/wooden_bookshelf_worn.gltf" position={[-7.14, IF, 2.05]} rotY={Math.PI / 2} />
      <Prop url="/models/wooden_stool_01/wooden_stool_01.gltf" position={[-5.7, IF, 1.55]} rotY={0.4} />
      <Prop url="/models/wooden_bucket_02/wooden_bucket_02.gltf" position={[-5.75, IF, 0.85]} rotY={1.1} />
      {/* What you've crafted for the cabin */}
      <Decor />
    </Suspense>
  )
}

useGLTF.preload(LANTERN_URL)
