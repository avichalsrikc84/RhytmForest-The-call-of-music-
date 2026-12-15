import * as THREE from 'three'
import { PLACE } from './places'

/**
 * Amma's pond is a real place: a photogrammetry scan of a woodland pond
 * ("La Mare aux Sangliers" by norgeotloic, CC-BY). Its water lies about two
 * metres below the surrounding ground, among mossy boulders, with a rock face
 * on the far side and a little footbridge over the outflow.
 *
 * Everything about its ground is worked out ahead of time (bakepond.mjs in
 * the checks) and loaded as a small file, so nothing is calculated while you
 * play: the height you walk on (lightly smoothed, so the view doesn't
 * jitter), a signed distance to everything you can't walk into (the water,
 * rock faces), how far each spot is from the shore, and where the forest
 * floor is cut away so the basin shows. The scan's outer edge was eased down
 * to the forest floor in the model itself, so there's no seam.
 */

/** The scan's root: rotated so its low, walkable east bank faces the trail from the cabin. */
export const POND_XF = {
  x: -77.83, z: -109.82, rot: -0.9459,
  /** Lifts the scan so the east rim sits on the forest floor. */
  y: -0.13,
}
/** The water surface in the scan's own space. */
const WATER_LOCAL_Y = -2.14
/** World height of the pond's surface. */
export const POND_WATER_Y = WATER_LOCAL_Y + POND_XF.y
/** Centre of the open water (world). */
export const POND_CENTRE = { x: PLACE.pond.x, z: PLACE.pond.z }
/** The bench on the east bank, and the way it looks out over the water. */
export const POND_BENCH = { x: -73.41, z: -103.88, rotY: -1.976, yaw: 1.165 }
export const POND_BENCH_STAND = { x: -72.49, z: -103.49 }
/** The bench stands on the bank about a metre below the forest floor (planned from the scan). */
export const POND_BENCH_Y = -1.07
/** Seated eye height on the bench (world Y). */
export const POND_BENCH_EYE = POND_BENCH_Y + 1.08
/** Where Meera's pond page is left (beside the bench). */
export const POND_PAGE = { x: -74.0, z: -102.5 }
export const POND_GROUND_URL = '/models/pond/pond_ground.json'

const cosR = Math.cos(POND_XF.rot), sinR = Math.sin(POND_XF.rot)
/** World → the scan's own (x, z). */
export function toPondLocal(x: number, z: number) {
  const dx = x - POND_XF.x, dz = z - POND_XF.z
  return { x: dx * cosR - dz * sinR, z: dx * sinR + dz * cosR }
}
/** The scan's own (x, z) → world. */
function toWorld(lx: number, lz: number) {
  return { x: POND_XF.x + lx * cosR + lz * sinR, z: POND_XF.z - lx * sinR + lz * cosR }
}

interface Grid {
  cell: number; x0: number; z0: number; nx: number; nz: number
  /** Ground height (scan space, m); NaN outside the scan. */
  h: Float32Array
  /** Signed distance (m) to what you can't walk into: below 0 = inside it. */
  sd: Float32Array
  /** Distance (m) to the shore. */
  shore: Float32Array
  /** 1 inside the scan, 2 water, 4 forest floor cut away. */
  flags: Uint8Array
}
let grid: Grid | null = null

/** The forest floor's cut-out (sampled by the ground shader in the scan's space). */
export const pondMask = {
  tex: null as THREE.DataTexture | null,
  /** x0, z0, width, depth of the mask in scan space. */
  rect: new THREE.Vector4(0, 0, 1, 1),
  /** Scan root: x, z, cos(rot), sin(rot). */
  xf: new THREE.Vector4(POND_XF.x, POND_XF.z, cosR, sinR),
  ready: { value: 0 },
}

const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer
let loading: Promise<void> | null = null
/** Loads the pond's ground (small, done once at start-up). */
export function loadPondGround() {
  loading ??= fetch(POND_GROUND_URL).then((r) => r.json()).then((j: {
    cell: number; x0: number; z0: number; nx: number; nz: number; h: string; sd: string; shore: string; flags: string
  }) => {
    const n = j.nx * j.nz
    const h16 = new Int16Array(unb64(j.h)), sd8 = new Int8Array(unb64(j.sd)), sh8 = new Uint8Array(unb64(j.shore))
    const flags = new Uint8Array(unb64(j.flags))
    const h = new Float32Array(n), sd = new Float32Array(n), shore = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      h[i] = h16[i] === -32768 ? NaN : h16[i] / 1000
      sd[i] = sd8[i] / 50
      shore[i] = sh8[i] / 10
    }
    grid = { cell: j.cell, x0: j.x0, z0: j.z0, nx: j.nx, nz: j.nz, h, sd, shore, flags }
    // The ground shader's cut-out
    const data = new Uint8Array(n * 4)
    for (let i = 0; i < n; i++) { data[i * 4] = flags[i] & 4 ? 255 : 0; data[i * 4 + 3] = 255 }
    const tex = new THREE.DataTexture(data, j.nx, j.nz, THREE.RGBAFormat)
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter
    tex.needsUpdate = true
    pondMask.tex = tex
    pondMask.rect.set(j.x0, j.z0, j.nx * j.cell, j.nz * j.cell)
    pondMask.ready.value = 1
  }).catch((e) => { console.warn('Pond ground failed to load', e) })
  return loading
}
loadPondGround()
export const pondReady = () => !!grid

/** Bilinear sample of a grid field at a scan-space point (null outside it). */
function sample(g: Grid, f: Float32Array, lx: number, lz: number, outside: number | null) {
  const fx = (lx - g.x0) / g.cell - 0.5, fz = (lz - g.z0) / g.cell - 0.5
  const i = Math.floor(fx), k = Math.floor(fz)
  if (i < -1 || k < -1 || i >= g.nx || k >= g.nz) return outside
  const tx = fx - i, tz = fz - k
  let s = 0, w = 0
  for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
    const ii = i + a, kk = k + b
    if (ii < 0 || kk < 0 || ii >= g.nx || kk >= g.nz) continue
    const v = f[kk * g.nx + ii]
    if (Number.isNaN(v)) continue
    const ww = (a ? tx : 1 - tx) * (b ? tz : 1 - tz)
    s += v * ww; w += ww
  }
  return w > 1e-4 ? s / w : outside
}

/** Ground height here (world Y), or null away from the pond. */
export function pondHeight(x: number, z: number): number | null {
  const g = grid
  if (!g) return null
  const l = toPondLocal(x, z)
  const v = sample(g, g.h, l.x, l.z, null)
  return v === null ? null : v + POND_XF.y
}
/** Distance (m) to the nearest thing you can't walk into (below 0: you're in it). */
export function pondClearance(x: number, z: number): number {
  const g = grid
  if (!g) return 9
  const l = toPondLocal(x, z)
  return sample(g, g.sd, l.x, l.z, 9) ?? 9
}
/** Can't stand here: the water, or a rock face. */
export const pondBlocked = (x: number, z: number) => pondClearance(x, z) < 0

const _p = { x: 0, z: 0 }
/**
 * Keeps a circle of radius `r` out of the water and the rocks: slides it
 * along their edge (like bumping a wall at an angle) instead of stopping dead.
 * Returns the corrected point (the same object each time).
 */
export function pondPushOut(x: number, z: number, r: number) {
  _p.x = x; _p.z = z
  const g = grid
  if (!g) return _p
  for (let pass = 0; pass < 3; pass++) {
    const d = pondClearance(_p.x, _p.z)
    if (d >= r) break
    // Which way is open: the slope of the distance field
    const e = g.cell * 0.75
    const gx = pondClearance(_p.x + e, _p.z) - pondClearance(_p.x - e, _p.z)
    const gz = pondClearance(_p.x, _p.z + e) - pondClearance(_p.x, _p.z - e)
    const gl = Math.hypot(gx, gz)
    if (gl < 1e-5) break
    const push = r - d + 0.005
    _p.x += (gx / gl) * push
    _p.z += (gz / gl) * push
  }
  return _p
}

/** Spots on the water / on the bank (world), for the animals that live here. */
export function pondSpots(kind: 'water' | 'bank') {
  const g = grid
  if (!g) return []
  const out: { x: number; z: number; shore: number }[] = []
  for (let k = 0; k < g.nz; k += 2) for (let i = 0; i < g.nx; i += 2) {
    const j = k * g.nx + i
    const f = g.flags[j]
    if (!(f & 1)) continue
    const lx = g.x0 + (i + 0.5) * g.cell, lz = g.z0 + (k + 0.5) * g.cell
    if (kind === 'water') {
      if (!(f & 2)) continue
    } else {
      // Open ground near the water, not out on the eased rim
      if (f & 2 || g.sd[j] < 0.5 || g.shore[j] > 3.5 || !(f & 4)) continue
    }
    const w = toWorld(lx, lz)
    out.push({ x: w.x, z: w.z, shore: g.shore[j] })
  }
  return out
}
