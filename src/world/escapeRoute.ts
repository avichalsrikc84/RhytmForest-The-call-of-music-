/**
 * The way out of the forest: the path the spirits walk you along on the
 * sixth evening, from Dadi's tree, south through the old trees and the deep
 * forest, to a highway that runs along the forest's edge.
 *
 * No trees grow on the path (deep forest) or on the road and its verges; the forest
 * goes on, thick, on both sides of the road.
 */
/** Where the path starts: just past the Mystic Tree's roots. */
const START = { x: -16, z: -21.5 }
/** Heading of the path (unit vector), and across it. */
const DIR = { x: -0.174, z: -0.985 }
const ACROSS = { x: 0.985, z: -0.174 }
/** Length of the walk to the road (m). */
export const ROUTE_LEN = 238
/** The road crosses this far along the route. */
export const ROAD_AT = 263
/** Half the width of the road and its verges (no trees): the paved road is 20 m wide, and a gravel verge each side. */
export const ROAD_CLEAR = 17

/** A gentle wander, so it's a forest path and not a ruler line. */
const wiggle = (s: number) => Math.sin(s * 0.034) * 7 + Math.sin(s * 0.09 + 1.3) * 2

/** A point on the path, s metres along it. */
export function routePoint(s: number) {
  const w = wiggle(s)
  return { x: START.x + DIR.x * s + ACROSS.x * w, z: START.z + DIR.z * s + ACROSS.z * w }
}

/** Points along the path, every `step` m (the road end included). */
export function routePoints(step = 6) {
  const out: { x: number; z: number; s: number }[] = []
  for (let s = 0; s <= ROAD_AT - 4; s += step) out.push({ ...routePoint(s), s })
  return out
}

/** The road: a point on its centre line, its direction, and its normal (toward the forest). */
export const ROAD = {
  x: START.x + DIR.x * ROAD_AT + ACROSS.x * wiggle(ROAD_AT),
  z: START.z + DIR.z * ROAD_AT + ACROSS.z * wiggle(ROAD_AT),
  dir: ACROSS,
  toForest: { x: -DIR.x, z: -DIR.z },
  /** Its heading (yaw of something driving along it). */
  yaw: Math.atan2(ACROSS.x, ACROSS.z),
}

/** How far along the route (s) and how far off it a point is (m, positive either side). */
export function routeCoords(x: number, z: number) {
  const rx = x - START.x, rz = z - START.z
  const s = rx * DIR.x + rz * DIR.z
  const p = routePoint(Math.max(0, Math.min(ROAD_AT, s)))
  return { s, off: Math.hypot(x - p.x, z - p.z) }
}

/** No trees here: on the path (past `fromS`), or along the road and its verges. */
export function onEscapeClearing(x: number, z: number, pad = 0, fromS = 70) {
  const { s, off } = routeCoords(x, z)
  // The road and its verges: a strip across the forest (the trees stand on both sides of it)
  if (Math.abs(s - ROAD_AT) < ROAD_CLEAR + pad) return true
  // The path itself (a little wider as it nears the road)
  return s > fromS && s < ROAD_AT && off < 3.2 + pad + Math.max(0, s - 220) * 0.12
}
