import { seededRNG } from '../utils/rng'
import { pondHeight, POND_BENCH, POND_BENCH_STAND, POND_BENCH_EYE } from './pondGround'

/**
 * Shared world layout — used by the scene (to place things) and by the
 * player controller (to collide with them and walk on the ground).
 */

export interface TreeSpot { x: number; z: number; scale: number; variant: number }

let _trees: TreeSpot[] | null = null

/** Tree positions — same deterministic sequence the forest always used. */
export function getTreeLayout(): TreeSpot[] {
  if (_trees) return _trees
  const rng = seededRNG(42)
  const trees: TreeSpot[] = []

  // Far ring — big old trees
  for (let i = 0; i < 20; i++) {
    const angle = (i / 20) * Math.PI * 2
    const r = 17 + rng() * 10
    trees.push({
      x: Math.sin(angle) * r + (rng() - 0.5) * 4,
      z: Math.cos(angle) * r + (rng() - 0.5) * 4 - 5,
      scale: 1.5 + rng() * 1.3,
      variant: Math.floor(rng() * 3),
    })
  }
  // Mid ring
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2 + 0.22
    const r = 10 + rng() * 5
    trees.push({
      x: Math.sin(angle) * r + (rng() - 0.5) * 2,
      z: Math.cos(angle) * r + (rng() - 0.5) * 2 - 3,
      scale: 0.9 + rng() * 0.9,
      variant: Math.floor(rng() * 3),
    })
  }
  // Side trees
  for (let i = 0; i < 8; i++) {
    trees.push({
      x: (i % 2 === 0 ? -1 : 1) * (7 + rng() * 4),
      z: -4 + rng() * 10,
      scale: 0.75 + rng() * 0.6,
      variant: Math.floor(rng() * 3),
    })
  }
  // No trees growing into the cabin: keep trunks and canopies clear of its walls
  // and roof (canopy reach grows with the tree's size)
  _trees = trees.filter((t) => !inCabinPlot(t.x, t.z, 1.2 + t.scale * 1.2))
  return _trees
}

export const MYSTIC_TREE_XZ = { x: -14, z: -16 }
export const CAMPFIRE_XZ    = { x: 0,   z: 1 }
/** Log seat beside the campfire. Sitting faces the fire (yaw 0 looks toward -Z). */
export const SEAT_XZ        = { x: 0,   z: 2.9 }
export const SEAT_REACH     = 2.2      // metres — how close you must be to sit
export const SPAWN          = { x: 0, z: 8.5, yaw: 0 }   // facing the campfire
export const WORLD_CENTER   = { x: 0, z: -4 }
export const WORLD_RADIUS   = 85

/**
 * Log cabin beside the campfire. The body spans x -7.6…-4.4, z 0.4…5.0 and
 * the porch faces the fire (+X). Chimney on the north side, woodpile on the south.
 */
export const CABIN = {
  x: -6.0, z: 2.7,
  halfD: 1.6,            // half depth along X (wall centre lines)
  halfW: 2.3,            // half width along Z
  floor: 0.45,           // top of the stone foundation
  porch: { x0: -4.3, x1: -2.9, z0: 0.3, z1: 5.1, top: 0.47 },
  step:  { x1: -2.45, top: 0.24 },
} as const

/** True inside the cabin's plot (body, porch, step, chimney, woodpile), grown by `pad` metres. */
export function inCabinPlot(x: number, z: number, pad = 0): boolean {
  return x > -8.0 - pad && x < -2.45 + pad && z > -0.6 - pad && z < 5.9 + pad
}

/** Plank floor inside the cabin (on top of the stone foundation). */
export const CABIN_INNER_FLOOR = 0.47

/** Extra standing height on the porch, its step and the cabin floor (0 elsewhere). */
export function floorHeight(x: number, z: number): number {
  // Inside the cabin (walls stop you short of the edges)
  if (x >= CABIN.x - CABIN.halfD && x <= CABIN.x + CABIN.halfD &&
      z >= CABIN.z - CABIN.halfW && z <= CABIN.z + CABIN.halfW) return CABIN_INNER_FLOOR
  const p = CABIN.porch
  if (z < p.z0 || z > p.z1) return 0
  if (x >= p.x0 && x <= p.x1) return p.top
  if (x > p.x1 && x <= CABIN.step.x1) return CABIN.step.top
  return 0
}

/** Front door: hinge on the south jamb, swings inward. Clear opening z 2.3…3.1. */
export const CABIN_DOOR = { x: CABIN.x + CABIN.halfD, z: CABIN.z, z0: 2.22, z1: 3.18, openReach: 1.9 }

/** Circles that close the doorway while the door is shut (checked by the player controller). */
export const DOOR_BLOCKERS: Collider[] = [2.42, 2.62, 2.82, 3.0].map((z) => ({ x: CABIN_DOOR.x, z, r: 0.2, pr: 0.18 }))

// ── Seats ────────────────────────────────────────────────────────────────────
export type SeatId = 'log' | 'rocker' | 'pond' | 'stool' | 'armchair'
export interface Seat {
  id: SeatId
  x: number; z: number
  eye: number           // seated eye height, world Y
  yaw: number           // view direction when seated
  pitch: number
  reach: number         // how close you must be to sit
  stand: { x: number; z: number }   // where you stand up
  prompt: string
  idle: string          // seated text when no song is playing
  /** Only there once this crafted thing stands in the cabin (a decor id). */
  needs?: string
}

/** Rocking chair on the porch, turned to face the campfire. */
export const ROCKER = {
  x: -3.5, z: 0.85,
  rotY: Math.atan2(CAMPFIRE_XZ.x - -3.5, CAMPFIRE_XZ.z - 0.85),
}

export const SEATS: Seat[] = [
  {
    id: 'log', x: SEAT_XZ.x, z: SEAT_XZ.z, eye: 1.08, yaw: 0, pitch: -0.22, reach: SEAT_REACH,
    stand: { x: SEAT_XZ.x, z: SEAT_XZ.z + 0.8 },
    prompt: 'Sit by the fire', idle: 'The fire crackles softly…',
  },
  {
    id: 'rocker',
    // Eye sits a little behind the seat's centre, over the hips
    x: ROCKER.x - Math.sin(ROCKER.rotY) * 0.05, z: ROCKER.z - Math.cos(ROCKER.rotY) * 0.05,
    eye: CABIN.porch.top + 1.15,
    // Camera forward is (-sin yaw, -cos yaw); match the chair's facing (sin rotY, cos rotY)
    yaw: Math.atan2(-Math.sin(ROCKER.rotY), -Math.cos(ROCKER.rotY)),
    pitch: -0.12, reach: 1.25,
    stand: { x: ROCKER.x + Math.sin(ROCKER.rotY) * 0.8, z: ROCKER.z + Math.cos(ROCKER.rotY) * 0.8 },
    prompt: 'Sit in the rocking chair', idle: 'The chair creaks gently on the porch…',
  },
  {
    // The bench at Amma's pond, deep in the forest (pond centre −78, −112; bench on its south bank)
    // (On the east bank of the scanned pond, a metre below the forest floor: see pondGround.ts)
    id: 'pond', x: POND_BENCH.x, z: POND_BENCH.z, eye: POND_BENCH_EYE,
    yaw: POND_BENCH.yaw, pitch: -0.3, reach: 1.4,
    stand: { x: POND_BENCH_STAND.x, z: POND_BENCH_STAND.z },
    prompt: 'Sit by the pond', idle: 'The fish turn slow circles under the water…',
  },
  {
    // The stool at the plank table under the front window, facing the table (and your diary on it)
    id: 'stool', x: -5.74, z: 1.55, eye: CABIN_INNER_FLOOR + 1.12,
    yaw: -Math.PI / 2, pitch: -0.42, reach: 0.95,
    stand: { x: -5.95, z: 2.25 },
    prompt: 'Sit at the table', idle: 'The lantern hisses softly. Your diary lies open in front of you.',
  },
  {
    // The armchair you can craft for the fireside (crafting.ts SLOTS.fireside), turned toward the fire
    id: 'armchair', x: -6.35, z: 1.97, eye: CABIN_INNER_FLOOR + 1.05,
    yaw: 0.4, pitch: -0.14, reach: 1.0,
    stand: { x: -5.85, z: 2.45 },
    prompt: 'Sit in the armchair', idle: 'The fire pops and settles. It is warm here.',
    needs: 'ArmChair_01',
  },
]

function cabinColliders(): Collider[] {
  const out: Collider[] = []
  // pr: player radius against these — smaller, so the doorway and rooms feel roomy
  const PR = 0.18
  const line = (x0: number, z0: number, x1: number, z1: number, r: number, step: number, pr?: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step))
    for (let i = 0; i <= n; i++) out.push({ x: x0 + ((x1 - x0) * i) / n, z: z0 + ((z1 - z0) * i) / n, r, pr })
  }
  const X0 = CABIN.x - CABIN.halfD, X1 = CABIN.x + CABIN.halfD
  const Z0 = CABIN.z - CABIN.halfW, Z1 = CABIN.z + CABIN.halfW
  const O = 0.25 // log ends past the corners
  // Front wall, leaving the doorway open (jamb posts are thin)
  line(X1, Z0 - O, X1, CABIN_DOOR.z0 - 0.12, 0.2, 0.3, PR)
  line(X1, CABIN_DOOR.z1 + 0.12, X1, Z1 + O, 0.2, 0.3, PR)
  out.push({ x: X1, z: CABIN_DOOR.z0 + 0.02, r: 0.08, pr: PR }, { x: X1, z: CABIN_DOOR.z1 - 0.02, r: 0.08, pr: PR })
  line(X0, Z0 - O, X0, Z1 + O, 0.2, 0.3, PR)       // back wall
  line(X0 - O, Z0, X1 + O, Z0, 0.2, 0.3, PR)       // north wall
  line(X0 - O, Z1, X1 + O, Z1, 0.2, 0.3, PR)       // south wall
  // Furniture inside
  line(-7.4, 0.95, -6.2, 0.95, 0.3, 0.3, PR)       // fireplace
  line(-7.15, 1.3, -7.15, 2.6, 0.3, 0.3, PR)       // bookshelf
  line(-6.95, 2.95, -6.95, 4.55, 0.42, 0.4, PR)    // bed
  line(-4.95, 1.05, -4.95, 1.95, 0.38, 0.45, PR)   // table
  out.push({ x: -5.7, z: 1.55, r: 0.22, pr: PR })  // stool
  out.push({ x: -5.85, z: 0.85, r: 0.3, pr: PR })  // bucket
  out.push({ x: -6.95, z: -0.17, r: 0.55 })    // chimney
  out.push({ x: -3.05, z: 0.42, r: 0.12 }, { x: -3.05, z: 4.98, r: 0.12 }) // porch posts
  line(-4.24, 0.42, -3.05, 0.42, 0.08, 0.3)    // porch side rails
  line(-4.24, 4.98, -3.05, 4.98, 0.08, 0.3)
  out.push({ x: ROCKER.x, z: ROCKER.z, r: 0.38 })  // rocking chair
  out.push({ x: -7.55, z: 5.72, r: 0.4 })      // barrel
  line(-6.8, 5.47, -5.1, 5.47, 0.25, 0.4)      // woodpile
  line(-6.05, -0.35, -5.15, -0.35, 0.3, 0.45)  // crate
  return out
}

/** Ground height at a world (x, z). The forest floor is flat, except down the banks of Amma's pond. */
export function terrainHeight(x: number, z: number): number {
  return pondHeight(x, z) ?? 0
}

export interface OuterTree extends TreeSpot { rotY: number }

let _outer: OuterTree[] | null = null

/**
 * The wider forest around the original clearing — a jittered grid from ~26 m
 * out to ~100 m, with gaps for natural clearings. Rendered instanced.
 */
export function getOuterTreeLayout(): OuterTree[] {
  if (_outer) return _outer
  const rng = seededRNG(9001)
  const inner = getTreeLayout()
  const SPACING = 7
  const out: OuterTree[] = []
  for (let gx = -100; gx <= 100; gx += SPACING) {
    for (let gz = -100; gz <= 100; gz += SPACING) {
      const x = gx + (rng() - 0.5) * SPACING * 0.75
      const z = gz + (rng() - 0.5) * SPACING * 0.75
      const scale = 1.3 + rng() * 1.5
      const variant = Math.floor(rng() * 3)
      const rotY = rng() * Math.PI * 2
      const keep = rng() > 0.2                      // ~20% gaps → clearings
      const r = Math.hypot(x - WORLD_CENTER.x, z - WORLD_CENTER.z)
      if (!keep || r < 26 || r > 100) continue
      if (Math.hypot(x - MYSTIC_TREE_XZ.x, z - MYSTIC_TREE_XZ.z) < 6) continue
      if (inner.some((t) => Math.hypot(x - t.x, z - t.z) < 3.5)) continue
      out.push({ x, z, scale, variant, rotY })
    }
  }
  _outer = out
  return out
}
/** pr: player radius to use against this collider (defaults to the normal one). */
/** `ao`: only animals go round it (logs, rocks, stumps: low enough for you to step over). */
export interface Collider { x: number; z: number; r: number; pr?: number; ao?: boolean }
/** Logs, rocks and stumps on the forest floor (registered by the props that draw them). */
const _extra: Collider[] = []
/** Low props that animals walk round instead of through. Call once, with fixed positions. */
export function addAnimalObstacles(list: Collider[]) {
  for (const c of list) { c.ao = true; _extra.push(c); _colliders?.push(c) }
  _cgrid = null
}
/** A log as a row of circles (x0, z0 to x1, z1, radius r). */
export function logObstacle(x0: number, z0: number, x1: number, z1: number, r: number): Collider[] {
  const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.ceil(len / 0.45))
  return Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, z: z0 + ((z1 - z0) * i) / n, r: r + 0.06 }))
}

let _colliders: Collider[] | null = null

/** Circles the player can't walk through. */
/**
 * Only the colliders near (x, z): everything within at least 8 m of it.
 * (A grid built once, so per-frame checks look at a dozen trunks, not 700.)
 */
let _cgrid: Map<number, Collider[]> | null = null
const GCELL = 8
const gkey = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096)
export function collidersNear(x: number, z: number, out: Collider[] = []): Collider[] {
  if (!_cgrid) {
    _cgrid = new Map()
    for (const c of getColliders()) {
      const k = gkey(Math.floor(c.x / GCELL), Math.floor(c.z / GCELL))
      let a = _cgrid.get(k); if (!a) _cgrid.set(k, (a = [])); a.push(c)
    }
  }
  out.length = 0
  const ci = Math.floor(x / GCELL), cj = Math.floor(z / GCELL)
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const a = _cgrid.get(gkey(ci + i, cj + j))
    if (a) for (const c of a) out.push(c)
  }
  return out
}
export function getColliders(): Collider[] {
  if (_colliders) return _colliders
  _colliders = [
    ...getTreeLayout().map((t) => ({ x: t.x, z: t.z, r: 0.38 * t.scale })),
    ...getOuterTreeLayout().map((t) => ({ x: t.x, z: t.z, r: 0.38 * t.scale })),
    ..._extra,
    { x: MYSTIC_TREE_XZ.x, z: MYSTIC_TREE_XZ.z, r: 1.9 },
    { x: CAMPFIRE_XZ.x,    z: CAMPFIRE_XZ.z,    r: 0.85 },
    // The seat log lies across X; two circles approximate it
    { x: SEAT_XZ.x - 0.45, z: SEAT_XZ.z, r: 0.28 },
    { x: SEAT_XZ.x + 0.45, z: SEAT_XZ.z, r: 0.28 },
    ...cabinColliders(),
  ]
  return _colliders
}
