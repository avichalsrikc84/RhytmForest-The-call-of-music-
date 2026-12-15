import * as THREE from 'three'
import { useGLTF, useTexture } from '@react-three/drei'
import { ANIMAL_URLS } from './animals'
import { extendLoader } from '../components/three/Animals'
import { preloadRealism, FERN_URL } from './realism'
import { HANDS_URL, CHALLAVA_URL } from './models'
import { loadPondGround } from './pondGround'
/** (Same list as PondLife's POND_URLS + the bench; kept here so this file loads nothing heavy) */
const POND_PRELOAD = ['pond_scan', 'koi', 'swan_white', 'swan_black', 'goose', 'lily', 'pond_weed'].map((f) => `/models/pond/${f}.glb`)
  .concat('/models/painted_wooden_bench/painted_wooden_bench.gltf')
  // The den's and the workshop's props
  .concat(['root_cluster_01', 'dead_tree_trunk', 'boulder_01', 'stone_fire_pit', 'tree_stump_01', 'wooden_axe'].map((id) => `/models/${id}/${id}.gltf`))

/**
 * Downloads every model and texture while the splash screen is showing, so
 * nothing has to load (and stall a frame) once you're in the forest.
 * The scene reads from the same caches, so its loads are then instant.
 */

const GROUND = ['forest_leaves_02', 'forest_ground_04'].flatMap((n) =>
  ['diff', 'nor', 'rough'].map((k) => `/textures/ground/${n}_${k}.jpg`))

const CABIN = ['rough_wood', 'roof_slates_02', 'rustic_stone_wall', 'weathered_planks', 'dirty_carpet'].flatMap((n) =>
  ['diff', 'nor', 'rough'].map((k) => `/textures/cabin/${n}_${k}.jpg`))

const PROPS = [
  'Lantern_01', 'Rockingchair_01', 'wine_barrel_01', 'wooden_crate_02',
  'vintage_day_bed', 'wooden_bookshelf_worn', 'wooden_stool_01', 'wooden_bucket_02',
].map((n) => `/models/${n}/${n}.gltf`)

let started = false
let done = false
let progress = 0
let anyStarted = false
let finishTimer = 0
const listeners = new Set<(p: number, done: boolean) => void>()
const emit = () => { for (const l of listeners) l(progress, done) }
const finish = () => { if (!done) { done = true; progress = 1; emit() } }
/**
 * Parts that mount late, inside their own loading boundary (the cabin and its
 * lights). The warm-up waits for them: every shader depends on how many
 * lights the scene has, so warming up before they exist builds them all twice.
 */
export const warmGate = { cabin: false }
export const markCabinMounted = () => { warmGate.cabin = true }
/** Everything has downloaded (or given up). */
export const preloadDone = () => done

/** Start loading everything. Safe to call more than once. */
export function preloadAll() {
  if (started) return
  started = true
  const m = THREE.DefaultLoadingManager
  m.onStart = () => { anyStarted = true; clearTimeout(finishTimer) }
  m.onProgress = (_url, loaded, total) => {
    anyStarted = true
    clearTimeout(finishTimer)
    progress = Math.max(progress, total ? loaded / total : 0)
    emit()
  }
  // A model's textures only start once its file has arrived, so the queue can
  // look empty for a moment mid-way. Wait briefly to be sure it's really done.
  m.onLoad = () => { clearTimeout(finishTimer); finishTimer = window.setTimeout(finish, 400) }
  // A failed file shouldn't lock you out of the forest
  m.onError = (url) => console.warn('Could not load', url)

  for (const url of [...GROUND, ...CABIN]) useTexture.preload(url)
  for (const url of PROPS) useGLTF.preload(url)
  // Scanned bark, the painted leaf cards and the scanned ferns
  preloadRealism()
  useGLTF.preload(FERN_URL)
  void loadPondGround()
  // Your hands, the Challava and the moon
  if (HANDS_URL) useGLTF.preload(HANDS_URL, false, false, extendLoader)
  if (CHALLAVA_URL) useGLTF.preload(CHALLAVA_URL)
  useTexture.preload('/textures/sky/moon.jpg')
  for (const url of Object.values(ANIMAL_URLS)) useGLTF.preload(url, false, false, extendLoader)
  // Amma's pond and everything in it (warmed up behind the loading screen too)
  for (const url of POND_PRELOAD) useGLTF.preload(url)

  // Everything already cached: nothing to wait for
  setTimeout(() => { if (!anyStarted) finish() }, 1500)
  // Never wait forever on a slow or stuck file
  setTimeout(finish, 90000)
}

/** Loading progress (0–1). Returns an unsubscribe function. */
export function onPreload(fn: (p: number, done: boolean) => void) {
  listeners.add(fn)
  fn(progress, done)
  return () => { listeners.delete(fn) }
}

// ── Scene warm-up (shaders compiled, textures on the GPU) ────────────────────
let sceneReady = false
const readyListeners = new Set<() => void>()
export const sceneIsReady = () => sceneReady
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfReady = () => sceneReady
export function markSceneReady() {
  if (sceneReady) return
  sceneReady = true
  for (const l of readyListeners) l()
}
export function onSceneReady(fn: () => void) {
  if (sceneReady) { fn(); return () => {} }
  readyListeners.add(fn)
  return () => { readyListeners.delete(fn) }
}
