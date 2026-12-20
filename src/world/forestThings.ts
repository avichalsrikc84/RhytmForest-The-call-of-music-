import { seededRNG } from '../utils/rng'
import { WORLD_CENTER, CAMPFIRE_XZ, MYSTIC_TREE_XZ, getColliders, collidersNear, inCabinPlot, terrainHeight, type Collider } from './layout'
import { PLACES, cairns, inPlaceClearing } from './places'
import { onEscapeClearing } from './escapeRoute'
import { gameClock } from './timeOfDay'

/**
 * Things to find and do all over the forest. Each has its own use:
 *
 *  bush     berries to pick (they grow back)
 *  flowers  wildflowers to pick (they grow back); herbs for wards and offerings
 *  chime    wind chimes on a post: ring them, they play a little tune
 *  drum     a hollow log to drum on
 *  dig      loose earth with a stick in it: dig for what's buried (once)
 *  hive     a bee hive box beside a tree: lift the lid, take honey, and run: the bees chase you
 *  nest     a bird's nest on a limb of a tree, with a bird sitting in it by day: peek in, sometimes find a feather
 *  sign     a signpost that points the way to one of the places, and marks it on your map
 *  stone    an old mossy stone that whispers about the forest
 *  well     an old stone well: drink, and fill your flask
 *  shrine   a little wayside shrine: light a candle (warms you, once a day)
 *  woodpile a stack of cut firewood someone left: take some (it's restocked)
 *  mushlog  a mossy fallen log with mushrooms growing on it (they grow back)
 *
 * They're laid out the same way every game (seeded), so they're always where
 * you remember them. What you've used is saved.
 */
export type ThingType = 'bush' | 'flowers' | 'chime' | 'drum' | 'dig' | 'hive' | 'nest' | 'sign' | 'stone' | 'well' | 'shrine' | 'woodpile' | 'mushlog'
export interface Thing {
  id: number
  type: ThingType
  x: number; z: number
  /** Height above the ground (things on trunks). */
  h: number
  rot: number
  s: number
  /** A signpost's place, or a chime's / stone's number. */
  n: number
}

/** How long (forest hours) before a thing is ready again. */
export const COOLDOWN: Partial<Record<ThingType, number>> = { bush: 14, flowers: 14, hive: 36, nest: 20, dig: 1e9, shrine: 20, woodpile: 24, mushlog: 18 }

const KEY = 'rf.things.v1'
let used: Record<string, number> = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } })()
const abs = () => gameClock.day * 24 + gameClock.hour
/** Is this thing ready to use? */
export function ready(t: Thing) {
  const u = used[t.id]
  if (u === undefined) return true
  const cd = COOLDOWN[t.type]
  if (cd === undefined) return true
  // (A new game starts the clock again: anything stamped in the "future" is ready)
  return u > abs() + 0.01 || abs() - u >= cd
}
export function markUsed(t: Thing) {
  used[t.id] = abs()
  try { localStorage.setItem(KEY, JSON.stringify(used)) } catch { /* full */ }
}
export function resetThings() {
  used = {}
  try { localStorage.removeItem(KEY) } catch { /* fine */ }
}

let _things: Thing[] | null = null
export function getThings(): Thing[] {
  if (_things) return _things
  const rng = seededRNG(5150)
  const out: Thing[] = []
  let id = 0
  const free = (x: number, z: number, pad: number, space: number, kind?: ThingType) => {
    if (Math.hypot(x - CAMPFIRE_XZ.x, z - CAMPFIRE_XZ.z) < 11) return false
    if (Math.hypot(x - MYSTIC_TREE_XZ.x, z - MYSTIC_TREE_XZ.z) < 8) return false
    if (inCabinPlot(x, z, 2) || inPlaceClearing(x, z, 5) || onEscapeClearing(x, z, 2.5, 0)) return false
    for (const c of collidersNear(x, z, _near)) if (Math.hypot(x - c.x, z - c.z) < c.r + pad) return false
    for (const t of out) if (Math.hypot(x - t.x, z - t.z) < (kind ? (t.type === kind ? space : 4) : space)) return false
    return true
  }
  const ground = (rMin: number, rMax: number, pad: number, space = 5, kind?: ThingType) => {
    for (let k = 0; k < 120; k++) {
      const a = rng() * Math.PI * 2, r = rMin + Math.sqrt(rng()) * (rMax - rMin)
      const x = WORLD_CENTER.x + Math.cos(a) * r, z = WORLD_CENTER.z + Math.sin(a) * r
      if (free(x, z, pad, space, kind)) return { x, z }
    }
    return null
  }
  const add = (type: ThingType, p: { x: number; z: number } | null, extra: Partial<Thing> = {}) => {
    if (!p) return
    out.push({ id: id++, type, x: p.x, z: p.z, h: 0, rot: rng() * Math.PI * 2, s: 0.85 + rng() * 0.35, n: 0, ...extra })
  }
  // Trees to hang things on: sturdy trunks, away from the clearing
  const trunks = getColliders().filter((c) => !c.ao && c.r > 0.4 && c.r < 1.3 && Math.hypot(c.x - CAMPFIRE_XZ.x, c.z - CAMPFIRE_XZ.z) > 16 &&
    Math.hypot(c.x - WORLD_CENTER.x, c.z - WORLD_CENTER.z) < 96 && !inPlaceClearing(c.x, c.z, 6) && !onEscapeClearing(c.x, c.z, 3, 0))
  const onTrunk = (type: ThingType, h: number, extra: Partial<Thing> = {}) => {
    for (let k = 0; k < 40 && trunks.length; k++) {
      const c = trunks[Math.floor(rng() * trunks.length)]
      // Faces the middle of the forest, where you're likely to come from
      const face = Math.atan2(WORLD_CENTER.x - c.x, WORLD_CENTER.z - c.z) + (rng() - 0.5) * 1.1
      const x = c.x + Math.sin(face) * (c.r + 0.03), z = c.z + Math.cos(face) * (c.r + 0.03)
      if (out.some((t) => Math.hypot(x - t.x, z - t.z) < 7)) continue
      out.push({ id: id++, type, x, z, h, rot: face, s: 1, n: 0, ...extra })
      return
    }
  }
  for (let i = 0; i < 46; i++) add('bush', ground(13, 98, 1.0, 4))
  for (let i = 0; i < 36; i++) add('flowers', ground(13, 98, 0.8, 4))
  for (let i = 0; i < 9; i++) add('chime', ground(15, 90, 1.2, 14), { n: i })
  for (let i = 0; i < 9; i++) add('drum', ground(15, 90, 1.3, 12), { n: i })
  for (let i = 0; i < 28; i++) add('dig', ground(14, 98, 1.0, 6))
  for (let i = 0; i < 12; i++) add('stone', ground(18, 96, 1.2, 9), { n: i })
  for (let i = 0; i < 6; i++) add('well', ground(20, 92, 1.6, 22, 'well'))
  for (let i = 0; i < 8; i++) add('shrine', ground(16, 95, 1.2, 16, 'shrine'), { n: i })
  for (let i = 0; i < 10; i++) add('woodpile', ground(14, 90, 1.3, 10, 'woodpile'))
  for (let i = 0; i < 10; i++) add('mushlog', ground(15, 96, 1.8, 10, 'mushlog'))
  for (let i = 0; i < 8; i++) onTrunk('hive', 0)
  for (let i = 0; i < 10; i++) onTrunk('nest', 2.7)
  // A signpost at the start of each trail, pointing the way
  const seen = new Set<string>()
  for (const c of cairns()) {
    if (seen.has(c.place)) continue
    seen.add(c.place)
    const pi = PLACES.findIndex((p) => p.id === c.place)
    const p = PLACES[pi]
    const dir = Math.atan2(p.x - c.x, p.z - c.z)
    // Beside the trail, not on it
    const x = c.x + Math.cos(dir) * 2.2, z = c.z - Math.sin(dir) * 2.2
    out.push({ id: id++, type: 'sign', x, z, h: 0, rot: dir, s: 1, n: pi })
  }
  _things = out
  return out
}
const _near: Collider[] = []

export const groundY = (t: Thing) => terrainHeight(t.x, t.z)
/** Which bird nests here (by nest), and how big its nest is: a robin's is small, a magpie's is big. */
export const NEST_BIRDS = [{ file: 'robin', size: 0.2, nest: 0.85 }, { file: 'blue-jay', size: 0.3, nest: 1.1 }, { file: 'red-cardinal', size: 0.23, nest: 0.9 }, { file: 'eurasian-magpie', size: 0.4, nest: 1.35 }] as const
export const nestBird = (t: Thing) => NEST_BIRDS[t.id % NEST_BIRDS.length]
export const nestScale = (t: Thing) => nestBird(t).nest
