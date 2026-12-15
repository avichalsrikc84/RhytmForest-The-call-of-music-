import { inPlaceClearing, cairns } from './places'
import { onEscapeClearing } from './escapeRoute'

/**
 * The deep forest, which never ends. The world is cut into 64 m tiles; each
 * tile's trees come from its own seed, so a tile is the same every time you
 * walk back to it. Only the tiles around you exist at any moment.
 * (Everything within 100 m of the clearing is the hand-made forest.)
 */
export const TILE = 64
export const RING = 2          // tiles in each direction around you (5×5 = 320 m across)
export const INNER_R = 100     // the hand-made forest ends here

export interface DeepTree { x: number; z: number; scale: number; variant: number; rotY: number }

function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}
const hash = (tx: number, tz: number) => ((tx * 73856093) ^ (tz * 19349663) ^ 0x5bd1e995) >>> 0

const trailPts = cairns()
const nearTrail = (x: number, z: number) => trailPts.some((c) => Math.abs(c.x - x) < 2.4 && Math.abs(c.z - z) < 2.4)

const cache = new Map<string, DeepTree[]>()
/** The trees of one tile (cached). */
export function tileTrees(tx: number, tz: number): DeepTree[] {
  const key = `${tx},${tz}`
  const hit = cache.get(key)
  if (hit) return hit
  const r = rng(hash(tx, tz))
  const out: DeepTree[] = []
  const SP = 7
  for (let gx = 0; gx < TILE; gx += SP) {
    for (let gz = 0; gz < TILE; gz += SP) {
      const x = tx * TILE + gx + (r() - 0.5) * SP * 0.8
      const z = tz * TILE + gz + (r() - 0.5) * SP * 0.8
      const scale = 1.3 + r() * 1.6
      const variant = Math.floor(r() * 3)
      const rotY = r() * Math.PI * 2
      const keep = r() > 0.22
      if (!keep) continue
      if (Math.hypot(x, z + 4) < INNER_R) continue            // the hand-made forest is here
      if (inPlaceClearing(x, z, 2)) continue                  // the pond, the den, the workshop…
      if (nearTrail(x, z)) continue                           // keep the cairn trails open
      if (onEscapeClearing(x, z, 1.6)) continue               // the spirits' path, and the road at the forest's edge
      out.push({ x, z, scale, variant, rotY })
    }
  }
  if (cache.size > 200) cache.delete(cache.keys().next().value!)
  cache.set(key, out)
  return out
}

/** Tile coordinate for a position. */
export const tileOf = (v: number) => Math.floor(v / TILE)

/** Trunks near (x, z) in the deep forest, for collisions. */
export function deepColliders(x: number, z: number, out: { x: number; z: number; r: number }[] = []) {
  out.length = 0
  const tx = tileOf(x), tz = tileOf(z)
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const t of tileTrees(tx + i, tz + j)) {
        if (Math.abs(t.x - x) < 6 && Math.abs(t.z - z) < 6) out.push({ x: t.x, z: t.z, r: 0.38 * t.scale })
      }
    }
  }
  return out
}
