import { create } from 'zustand'
import * as THREE from 'three'
import { cinematic } from './cinematic'
import { speak, stopVoice } from './voice'
import { birdWorldPos } from './shared'
import { terrainHeight, CAMPFIRE_XZ, MYSTIC_TREE_XZ, CABIN_DOOR } from './layout'
/**
 * Story cutscenes: short camera scenes, letterboxed, with a title and a line
 * read by the narrator, at the moments that matter. Each plays once (a new
 * game plays them again). Space, Enter or Esc skips.
 *
 *   opening      the first morning of the story: the forest, the cabin, the cold fire
 *   phoenix      the first time you call the phoenix: the ring of light, the bird coming to you
 *   firstnight   the first night the Challava comes: the silent clearing under the moon
 *   challava     the first time it shows itself, between the trees
 *
 * The camera leaves your eyes and comes back to exactly where you were looking.
 * You stay where you are (the world keeps going; the Challava waits for its scene).
 */
export type CutsceneId = 'opening' | 'phoenix' | 'firstnight' | 'challava'
type V = THREE.Vector3
export interface Shot {
  dur: number
  pos: (k: number) => V
  look: (k: number) => V
  /** Read by the narrator as the shot begins, and shown under the picture. */
  line?: string
  /** The picture fades to black over this shot. */
  fadeOut?: boolean
  /** A slight handheld shake (0..1). */
  shake?: number
}
interface Scene { id: CutsceneId; title: string; sub?: string; shots: Shot[]; startBlack?: boolean }

// ── What the overlay shows ───────────────────────────────────────────────────
interface CutsceneStore {
  playing: CutsceneId | null
  title: string; sub: string
  line: string | null
  black: boolean
}
export const useCutscene = create<CutsceneStore>(() => ({ playing: null, title: '', sub: '', line: null, black: false }))

// ── Which ones you've seen ───────────────────────────────────────────────────
const KEY = 'rf.cutscenes.v1'
let seen: Set<string> = (() => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]') as string[]) } catch { return new Set<string>() } })()
export const hasSeen = (id: CutsceneId) => seen.has(id)
function markSeen(id: CutsceneId) { seen.add(id); try { localStorage.setItem(KEY, JSON.stringify([...seen])) } catch { /* full */ } }
/** A new game: they all play again. */
export function resetCutscenes() { seen = new Set(); try { localStorage.removeItem(KEY) } catch { /* fine */ } }

// ── The one playing now ──────────────────────────────────────────────────────
interface Run { scene: Scene; i: number; t: number; lineSaid: number }
let run: Run | null = null
export const cutscenePlaying = () => !!run
const _v = () => new THREE.Vector3()
const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2)

/** Where your eyes are and what they look at right now (a point 10 m ahead). */
export interface Eye { pos: V; look: V; fwd: V }
let eyeNow: () => Eye = () => ({ pos: new THREE.Vector3(0, 1.65, 8), look: new THREE.Vector3(0, 1.65, -2), fwd: new THREE.Vector3(0, 0, -1) })
/** (Set by the scene component, which knows the camera) */
export function setEyeSource(f: () => Eye) { eyeNow = f }

/** Plays a scene once (unless `again`). Returns whether it started. */
function play(build: (eye: Eye) => Scene, again = false): boolean {
  if (run || cinematic.active) return false
  const scene = build(eyeNow())
  if (!again && hasSeen(scene.id)) return false
  markSeen(scene.id)
  run = { scene, i: 0, t: 0, lineSaid: -1 }
  cinematic.active = true
  cinematic.hold = true
  useCutscene.setState({ playing: scene.id, title: scene.title, sub: scene.sub ?? '', line: null, black: !!scene.startBlack })
  // (A moment of black at the start, then it fades in)
  if (scene.startBlack) window.setTimeout(() => { if (run?.scene === scene) useCutscene.setState({ black: false }) }, 700)
  return true
}
/** Ends the scene now (skipped, or finished): your eyes again, exactly as they were. */
export function endCutscene() {
  if (!run) return
  run = null
  cinematic.active = false
  cinematic.hold = false
  stopVoice('cutscene')
  const wasBlack = useCutscene.getState().black
  useCutscene.setState({ playing: null, line: null })
  // From black, the forest fades back in
  if (wasBlack) window.setTimeout(() => useCutscene.setState({ black: false }), 120)
}

const _shake = new THREE.Vector3()
/** Moves the camera along the scene (called every frame by the scene component). */
export function tickCutscene(dt: number, camera: THREE.Camera) {
  const r = run
  if (!r) return
  r.t += dt
  let shot = r.scene.shots[r.i]
  while (shot && r.t >= shot.dur) {
    r.t -= shot.dur
    r.i++
    shot = r.scene.shots[r.i]
  }
  if (!shot) { endCutscene(); return }
  if (r.lineSaid !== r.i) {
    r.lineSaid = r.i
    if (shot.line) { useCutscene.setState({ line: shot.line }); speak(shot.line, { prio: 3, caption: false, tag: 'cutscene' }) }
    if (shot.fadeOut) useCutscene.setState({ black: true })
  }
  const k = ease(Math.min(1, r.t / shot.dur))
  const p = shot.pos(k), l = shot.look(k)
  if (shot.shake) {
    const t = performance.now() / 1000
    _shake.set(Math.sin(t * 13.1) + Math.sin(t * 7.3), Math.sin(t * 11.7) * 0.8, Math.sin(t * 9.1)).multiplyScalar(0.012 * shot.shake)
    p.add(_shake)
  }
  const dx = l.x - p.x, dy = l.y - p.y, dz = l.z - p.z
  const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz))
  camera.position.copy(p)
  camera.rotation.set(pitch, yaw, 0)
  cinematic.x = p.x; cinematic.y = p.y; cinematic.z = p.z
  cinematic.yaw = yaw; cinematic.pitch = pitch; cinematic.roll = 0
}

// ── Little helpers for building shots ─────────────────────────────────────────
const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const ground = (x: number, z: number, up: number) => at(x, terrainHeight(x, z) + up, z)
const line = (a: V, b: V) => (k: number) => _v().copy(a).lerp(b, k)
const still = (a: V) => () => a.clone()

// ── The scenes ───────────────────────────────────────────────────────────────
/** The first morning: the forest, the cold fire, the cabin you woke up in. */
export function playOpening() {
  return play(() => {
    const tree = ground(MYSTIC_TREE_XZ.x, MYSTIC_TREE_XZ.z, 6)
    const cabin = ground(-6, 2.7, 2.2)
    const fire = ground(CAMPFIRE_XZ.x, CAMPFIRE_XZ.z, 0.6)
    const door = ground(CABIN_DOOR.x, CABIN_DOOR.z, 1.6)
    return {
      id: 'opening', title: 'A cabin with no road', sub: 'Day 1', startBlack: true,
      shots: [
        { dur: 7, pos: line(ground(-30, -34, 16), ground(-22, -24, 12)), look: line(tree, cabin),
          line: 'Deep in a forest with no road, a cabin stands alone.' },
        { dur: 6.5, pos: line(ground(12, 14, 4), ground(4, 7, 2.6)), look: line(fire, door),
          line: 'The fire is cold. Someone lived here before you, and left in a hurry.' },
        { dur: 1.4, pos: still(ground(4, 7, 2.6)), look: still(door), fadeOut: true },
      ],
    }
  })
}

/** The first time you call the phoenix: a ring of light opens, and it comes to you. */
export function playPhoenix(portal: V, landing: V) {
  return play((eye) => {
    const side = new THREE.Vector3(-eye.fwd.z, 0, eye.fwd.x)
    // Over your shoulder, a few steps back, so you see yourself and the sky ahead
    const back = eye.pos.clone().addScaledVector(eye.fwd, -3.4).addScaledVector(side, 0.9)
    back.y += 1.3
    const back2 = back.clone().addScaledVector(eye.fwd, 0.7)
    const bird = () => birdWorldPos.clone()
    const sky = portal.clone()
    return {
      id: 'phoenix', title: 'The phoenix answers',
      shots: [
        { dur: 1.9, pos: line(eye.pos, back), look: line(eye.look, sky),
          line: 'A ring of golden light opens in the sky, and the phoenix comes to you.' },
        { dur: 2.6, pos: line(back, back2), look: (k) => sky.clone().lerp(bird(), Math.min(1, k * 1.6)) },
        { dur: 1.1, pos: line(back2, eye.pos), look: (k) => bird().lerp(eye.look, k).lerp(landing, 0.25 * (1 - k)) },
      ],
    }
  })
}

/** The first night the Challava comes: the clearing goes silent under the moon. */
export function playFirstNight() {
  return play((eye) => {
    const c = CAMPFIRE_XZ, R = 14
    const a0 = Math.atan2(eye.pos.x - c.x, eye.pos.z - c.z) + Math.PI   // from across the clearing
    const orbit = (k: number) => { const a = a0 + k * 0.7; return ground(c.x + Math.sin(a) * R, c.z + Math.cos(a) * R, 7 - k * 2) }
    const edge = (k: number) => { const a = a0 + Math.PI + k * 0.7; return ground(c.x + Math.sin(a) * 26, c.z + Math.cos(a) * 26, 3) }
    return {
      id: 'firstnight', title: 'The first night',
      shots: [
        { dur: 6.5, pos: orbit, look: edge, shake: 0.3,
          line: 'The crickets fall silent. Far off, something is walking between the trees.' },
        { dur: 1.3, pos: (k) => orbit(1).lerp(eye.pos, k), look: (k) => edge(1).lerp(eye.look, k) },
      ],
    }
  })
}

/** The first time it shows itself: between the trees, tall and thin, watching you. */
export function playChallava(x: number, z: number, height: number) {
  return play((eye) => {
    const it = ground(x, z, height * 0.82)
    const near = eye.pos.clone().lerp(it, 0.42)
    near.y = Math.max(eye.pos.y, terrainHeight(near.x, near.z) + 1.5)
    return {
      id: 'challava', title: 'The Challava',
      shots: [
        { dur: 2.7, pos: line(eye.pos, near), look: line(eye.look, it), shake: 0.6,
          line: 'There, between the trees. Tall, and thin, and watching you.' },
        { dur: 1.6, pos: line(near, near.clone().lerp(it, 0.08)), look: still(it), shake: 1 },
        { dur: 0.9, pos: line(near, eye.pos), look: line(it, eye.look) },
      ],
    }
  })
}

// Space, Enter or Esc skips (and nothing else hears the key)
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (!run) return
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation()
      endCutscene()
    }
  }, true)
}
